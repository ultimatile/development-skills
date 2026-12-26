export type Gate = 'done-check' | 'code-review' | 'codex-review'

// The three patterns below match text that lives in the skills.
// test-launch-forms.mjs checks them against the skill files.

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

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** The review gate that a tool call starts, or undefined when it starts none. */
export const gateOf = (call: Record<string, unknown>): Gate | undefined => {
  if (call.tool === 'Agent') {
    const prompt = text(call.prompt)
    if (AUDITOR.test(prompt)) return 'done-check'

    return REVIEWER.test(prompt) ? 'code-review' : undefined
  }

  if (call.tool === 'Skill')
    return call.skill === 'code-review' ? 'code-review' : undefined

  if (call.tool === 'Bash') {
    const command = text(call.command)
    const codex = RUN_CODEX.exec(command)
    // A prompt with a schema reviews a plan or a contract test, not the change.
    if (codex && !(codex[1] === 'prompt' && /--schema\b/.test(codex[2] ?? '')))
      return 'codex-review'

    return HEADLESS_CODE_REVIEW.test(command) ? 'code-review' : undefined
  }

  return undefined
}

/**
 * The id of the background task that a launch left running, or undefined when
 * its work ended with the call.
 */
export const backgroundTaskOf = (result: unknown): string | undefined => {
  if (!isRecord(result)) return undefined
  if (text(result.backgroundTaskId)) return text(result.backgroundTaskId)
  const isRunning = result.status === 'async_launched' || result.background === true

  return isRunning ? text(result.agentId) || undefined : undefined
}

/**
 * The ids of the tool calls and of the background tasks that the task
 * notifications in `body` report as ended. A notification can carry either id
 * or both: the one beside a subagent's report names its task alone.
 */
export const endedIdsIn = (body: string): string[] =>
  body.includes('<task-notification>')
    ? [...body.matchAll(/<(?:tool-use-id|task-id)>([^<]+)<\//g)].map(
        match => match[1] ?? '',
      )
    : []
