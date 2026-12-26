export type Gate = 'done-check' | 'code-review' | 'codex-review'

// AUDITOR, REVIEWER, RUN_CODEX and HEADLESS_CODE_REVIEW match text that lives in
// the skills. test-launch-forms.mjs checks them against the skill files. Beyond
// that text they cover the variations seen in use, and no others on purpose.

// How the prompts of done-check's auditors begin.
const AUDITOR =
  /^\s*You are auditing a diff under the `(?:quality-list|authoritative-text-rules)`/

// How the prompt of code-review-gate's Subagent lane begins.
const REVIEWER =
  /^\s*You are reviewing a change adversarially for bugs, contract drift, and quality issues\./

// The path separator keeps a search for the script's name from matching.
const RUN_CODEX = /\/run-codex\.sh["']?\s+(review|prompt)\b([^\n;|&]*)/

const HEADLESS_CODE_REVIEW =
  /\bclaude\b[^\n;|&]*\s(?:-p|--print)\b[^\n;|&]*\/code-review\b/

export const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** The review gate that a tool call counts as, or undefined when it counts as none. */
export const gateOf = (call: Record<string, unknown>): Gate | undefined => {
  if (call.tool === 'Agent') {
    const prompt = text(call.prompt)
    if (AUDITOR.test(prompt)) return 'done-check'

    return REVIEWER.test(prompt) ? 'code-review' : undefined
  }

  if (call.tool === 'Skill')
    return call.skill === 'code-review' ? 'code-review' : undefined

  if (call.tool === 'Bash') {
    // A command may continue over several lines.
    const command = text(call.command).replaceAll('\\\n', ' ')
    const codex = RUN_CODEX.exec(command)
    // A prompt with a schema reviews a plan or a contract test, not the change.
    // One without reviews the change, or asks about a finding of a review that
    // is being taken. No other gate may start then either, so it counts too.
    if (codex && !(codex[1] === 'prompt' && /^\s+--schema\s/.test(codex[2] ?? '')))
      return 'codex-review'

    return HEADLESS_CODE_REVIEW.test(command) ? 'code-review' : undefined
  }

  return undefined
}

/**
 * The id of the background task that a launch left running in this session, or
 * undefined when its result names none. The result of a remote agent is not
 * read: no skill launches a gate as one.
 */
export const backgroundTaskOf = (result: unknown): string | undefined => {
  if (!isRecord(result)) return undefined
  if (text(result.backgroundTaskId)) return text(result.backgroundTaskId)
  const isRunning = result.status === 'async_launched' || result.background === true

  return isRunning ? text(result.agentId) || undefined : undefined
}

const NOTIFICATION = /<task-notification>([\s\S]*?)<\/task-notification>/g

const ID = /<(?:tool-use-id|task-id)>([^<]+)<\//g

/**
 * The tool call ids and task ids that the task notifications in `body` report
 * as ended. A notification without a status is about a task that goes on. One
 * with a status carries either id or both ahead of it, and what follows can
 * quote other ids. The one beside a subagent's report names its task alone.
 */
export const endedIdsIn = (body: string): string[] =>
  [...body.matchAll(NOTIFICATION)].flatMap(([, notification = '']) => {
    const status = notification.indexOf('<status>')
    if (status === -1) return []

    return [...notification.slice(0, status).matchAll(ID)].map(([, id = '']) => id)
  })
