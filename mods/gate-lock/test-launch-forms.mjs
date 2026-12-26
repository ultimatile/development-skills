// Checks that gateOf counts the launches listed under `cases`, in the words of
// the skill files, as the gates given there, or as none. The tests under hooks/
// cannot do this: they cannot read files.
//
// Run with: node mods/gate-lock/test-launch-forms.mjs
// Needs a Node.js that runs TypeScript by itself (22.18, 23.6, or later).

import { readFileSync } from 'node:fs'
import { gateOf } from './hooks/gates.ts'

const skill = name =>
  readFileSync(new URL(`../../skills/${name}/SKILL.md`, import.meta.url), 'utf8')

const all = (text, pattern) => [...text.matchAll(pattern)].map(match => match[1])

/** The prompts a skill gives its subagents: indented code blocks that open with "You are". */
const prompts = text =>
  all(text, /^ +```\n( +You are [\s\S]*?)^ +```$/gm).map(prompt => ({
    tool: 'Agent',
    prompt: prompt.replaceAll(/^ +/gm, ''),
  }))

/**
 * The Codex runs a skill directs: every command that has the script's path, and
 * each distinct form that the text names without it.
 */
const codexRuns = text =>
  [
    ...all(text, /("\$\{CLAUDE_SKILL_DIR\}[^"\n]*\/run-codex\.sh" (?:\\\n|[^`\n])+)/g),
    ...new Set(all(text, /`(run-codex\.sh [^`]+)`/g).map(run => `skills/run-codex/scripts/${run}`)),
  ].map(command => ({ tool: 'Bash', command }))

/** A run of the script by the path that a skill gives for its short name. */
const namedScript = text =>
  all(text, /`run-codex\.sh` is `([^`]+)`/g).map(path => ({
    tool: 'Bash',
    command: `${path} review`,
  }))

/** The launches of code-review-gate's lanes, with the review command put in. */
const reviewLanes = text => {
  const [review = ''] = all(text, /The \*\*review command\*\* is `([^`]+)`/g)
  const [, name = '', args = ''] = /^\/(\S+) (.*)$/.exec(review) ?? []

  return {
    direct: /\*\*Direct\.\*\* Invoke the review command through the Skill tool/.test(text)
      ? [{ tool: 'Skill', skill: name, args }]
      : [],
    headless: all(text, /`(claude [^`]*<review command>[^`]*)`/g).map(command => ({
      tool: 'Bash',
      command: command.replace('<review command>', review),
    })),
    subagent: all(text, /Open its prompt with `([^`]+)`/g).map(prompt => ({
      tool: 'Agent',
      prompt,
    })),
  }
}

const lanes = reviewLanes(skill('code-review-gate'))

// Where the launches are written, how many there are at least, the launches, and
// the gate each must count as. The number catches one that a rewording hides
// from the patterns above while others in the same file still match.
const cases = [
  ['done-check, auditor prompts', 2, prompts(skill('done-check')), 'done-check'],
  ['code-review-gate, Direct lane', 1, lanes.direct, 'code-review'],
  ['code-review-gate, Headless lane', 1, lanes.headless, 'code-review'],
  ['code-review-gate, Subagent lane', 1, lanes.subagent, 'code-review'],
  ['codex-review, Codex runs', 8, codexRuns(skill('codex-review')), 'codex-review'],
  ['codex-review, path of the script', 1, namedScript(skill('codex-review')), 'codex-review'],
  ['land-via-integration-branch, Codex runs', 2, codexRuns(skill('land-via-integration-branch')), 'codex-review'],
  ['review-pipeline, Codex runs', 1, codexRuns(skill('review-pipeline')), 'codex-review'],
  ['codex-plan-review, Codex runs', 1, codexRuns(skill('codex-plan-review')), undefined],
  ['codex-contract-test-review, Codex runs', 1, codexRuns(skill('codex-contract-test-review')), undefined],
  ['todo-check, preflight prompt', 1, prompts(skill('todo-check')), undefined],
]

const failures = cases.flatMap(([where, least, launches, gate]) => {
  const misread = launches
    .filter(launch => gateOf(launch) !== gate)
    .map(launch => {
      const form = (launch.prompt ?? launch.command ?? `/${launch.skill}`).split('\n')[0]

      return `${where}: read as ${gateOf(launch) ?? 'no gate'}, not ${gate ?? 'no gate'}: ${form}`
    })

  return launches.length < least
    ? [`${where}: found ${launches.length} of ${least} launches; has the wording changed?`, ...misread]
    : misread
})

for (const failure of failures) console.error(failure)
if (failures.length) process.exit(1)
const count = cases.reduce((sum, [, , launches]) => sum + launches.length, 0)
console.log(`${count} launch forms checked`)
