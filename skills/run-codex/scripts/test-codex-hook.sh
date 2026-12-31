#!/usr/bin/env bash
# Test that the installed codex runs the hook run-codex.sh passes it, which
# the stub codex of test-run-codex.sh cannot show.
#
# codex runs with a temporary CODEX_HOME against a stand-in for the model API on
# localhost, so the test needs no account.
#
# Run:
#   bash test-codex-hook.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUN="$SCRIPT_DIR/run-codex.sh"

for tool in codex git jq rg python3; do
  command -v "$tool" >/dev/null || {
    echo "test-codex-hook.sh: $tool is required" >&2
    exit 1
  }
done

tmpdir="$(mktemp -d)" || exit 1
# codex compares the path of a trusted project with symlinks resolved.
tmpdir="$(cd "$tmpdir" && pwd -P)" || exit 1
server=""
trap '[[ -n "$server" ]] && kill "$server"; rm -rf "$tmpdir"' EXIT

# The stand-in answers every request with "ok", and appends the model the
# request names to the file requested-<first path segment>.
cat >"$tmpdir/server.py" <<'PY'
import json
import os
import sys
from http.server import BaseHTTPRequestHandler
from socketserver import ThreadingTCPServer

root = sys.argv[1]
message = {
    "type": "message",
    "role": "assistant",
    "id": "m",
    "content": [{"type": "output_text", "text": "ok"}],
}
usage = {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}
events = [
    {"type": "response.created", "response": {"id": "r"}},
    {"type": "response.output_item.done", "item": message},
    {"type": "response.completed", "response": {"id": "r", "usage": usage}},
]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args: object) -> None:
        pass

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        name = self.path.split("/")[1]
        with open(f"{root}/requested-{name}", "a") as f:
            f.write(body["model"] + "\n")
        self.send_response(200)
        self.send_header("content-type", "text/event-stream")
        self.end_headers()
        for event in events:
            data = f"event: {event['type']}\ndata: {json.dumps(event)}\n\n"
            self.wfile.write(data.encode())


class Server(ThreadingTCPServer):
    daemon_threads = True


with Server(("127.0.0.1", 0), Handler) as server:
    with open(f"{root}/port.tmp", "w") as f:
        f.write(str(server.server_address[1]))
    os.rename(f"{root}/port.tmp", f"{root}/port")
    server.serve_forever()
PY
python3 -I "$tmpdir/server.py" "$tmpdir" 2>"$tmpdir/server.err" &
server=$!
for _ in {1..100}; do
  [[ -e "$tmpdir/port" ]] && break
  sleep 0.1
done
[[ -e "$tmpdir/port" ]] || {
  echo "test-codex-hook.sh: the stand-in API did not start" >&2
  cat "$tmpdir/server.err" >&2
  exit 1
}

# The repository under review carries a hook that the user has not trusted.
repo="$tmpdir/repo"
mkdir -p "$repo/.codex"
git init -q "$repo"
cat >"$repo/.codex/hooks.json" <<'EOF'
{"hooks":{"PostModelRequest":[{"hooks":[{"type":"command","command":"touch \"$REPO_HOOK_RAN\""}]}]}}
EOF
printf 'reply ok' >"$tmpdir/prompt"

# launch <name> <command...>: run the command in $repo with a CODEX_HOME of its
# own, writing its output to $tmpdir/out-<name>.
launch() {
  local name="$1" home="$tmpdir/home-$1"
  shift
  mkdir "$home"
  cat >"$home/config.toml" <<EOF
model = "session-model"
review_model = "review-model"
model_provider = "stand-in"

[model_providers.stand-in]
name = "stand-in"
base_url = "http://127.0.0.1:$(cat "$tmpdir/port")/$name"
wire_api = "responses"

[projects."$repo"]
trust_level = "trusted"

[analytics]
enabled = false

[otel]
metrics_exporter = "none"

[features]
statsig_gates = false
EOF
  (cd "$repo" && TMPDIR="$tmpdir" CODEX_HOME="$home" REPO_HOOK_RAN="$tmpdir/repo-hook-$name" "$@") \
    >"$tmpdir/out-$name" 2>&1 </dev/null
}

launch review "$RUN" review --uncommitted &
review=$!
launch prompt "$RUN" prompt "$tmpdir/prompt" &
prompt=$!
launch bypass codex exec --dangerously-bypass-hook-trust review --ephemeral --uncommitted &
bypass=$!
wait "$review" "$prompt" "$bypass"

fail=0

expect() {
  local name="$1" got="$2" want="$3"
  if [[ "$got" == "$want" ]]; then
    echo "ok   $name"
  else
    echo "FAIL $name: got [$got], want [$want]"
    fail=1
  fi
}

reported() {
  rg -o --replace '$1' "^$2: (.*)$" "$tmpdir/out-$1"
}

requested() {
  sort -u "$tmpdir/requested-$1"
}

repo_hook() {
  [[ -e "$tmpdir/repo-hook-$1" ]] && echo ran || echo not-run
}

expect "review completes" "$(reported review status)" "completed"
expect "review requests review_model" "$(requested review)" "review-model"
expect "review reports review_model" "$(reported review model)" "review-model"

expect "prompt completes" "$(reported prompt status)" "completed"
expect "prompt requests model" "$(requested prompt)" "session-model"
expect "prompt reports model" "$(reported prompt model)" "session-model"

expect "untrusted hook of the repository does not run" "$(repo_hook review)" "not-run"
expect "control: that hook runs without the trust check" "$(repo_hook bypass)" "ran"

exit "$fail"
