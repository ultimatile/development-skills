// Checks that gateOf counts the launches listed under `cases`, in the words of
// the skill files, as the gates given there, or as none. The tests under hooks/
// cannot do this: they cannot read files.
//
// Run with: node mods/gate-lock/test-launch-forms.mjs
// Needs a Node.js that runs TypeScript by itself (22.18, 23.6, or later).

import { readdirSync, readFileSync } from 'node:fs'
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

/** Every Codex run that a skill names, with the script's path or by its short name. */
const codexRuns = text =>
  [
    ...all(text, /("\$\{CLAUDE_SKILL_DIR\}[^"\n]*\/run-codex\.sh" (?:\\\n|[^`\n])+)/g),
    ...all(text, /`(run-codex\.sh [^`]+)`/g).map(run => `skills/run-codex/scripts/${run}`),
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

// The skills that name a Codex run: how many runs at least, and what each must
// count as. The usage line of run-codex has --schema in brackets, as left out.
const codexSkills = {
  'codex-review': [10, 'codex-review'],
  'land-via-integration-branch': [2, 'codex-review'],
  'review-pipeline': [1, 'codex-review'],
  'run-codex': [2, 'codex-review'],
  'codex-plan-review': [1, undefined],
  'codex-contract-test-review': [1, undefined],
}

// Where the launches are written, how many there are at least, the launches, and
// the gate each must count as. The number catches one that a rewording hides
// from the patterns above while others in the same file still match.
const cases = [
  ['done-check, auditor prompts', 2, prompts(skill('done-check')), 'done-check'],
  ['code-review-gate, Direct lane', 1, lanes.direct, 'code-review'],
  ['code-review-gate, Headless lane', 1, lanes.headless, 'code-review'],
  ['code-review-gate, Subagent lane', 1, lanes.subagent, 'code-review'],
  ['codex-review, path of the script', 1, namedScript(skill('codex-review')), 'codex-review'],
  ...Object.entries(codexSkills).map(([name, [least, gate]]) => [
    `${name}, Codex runs`,
    least,
    codexRuns(skill(name)),
    gate,
  ]),
  ['todo-check, preflight prompt', 1, prompts(skill('todo-check')), undefined],
]

const unlisted = readdirSync(new URL('../../skills/', import.meta.url), { recursive: true })
  .filter(path => path.endsWith('SKILL.md'))
  .map(path => path.slice(0, -'/SKILL.md'.length))
  .filter(name => !(name in codexSkills) && codexRuns(skill(name)).length > 0)
  .map(name => `${name}: names a Codex run, but codexSkills does not list the skill`)

const misses = cases.flatMap(([where, least, launches, gate]) => {
  const misread = launches
    .filter(launch => gateOf(launch) !== gate)
    .map(launch => {
      const form = (launch.prompt ?? launch.command ?? `/${launch.skill}`).split('\n')[0]

      return `${where}: read as ${gateOf(launch) ?? 'no gate'}, not ${gate ?? 'no gate'}: ${form}`
    })

  return launches.length < least
    ? [
        `${where}: found ${launches.length} of ${least} launches; has the wording changed?`,
        ...misread,
      ]
    : misread
})

const failures = [...unlisted, ...misses]
for (const failure of failures) console.error(failure)
if (failures.length) process.exit(1)
const count = cases.reduce((sum, [, , launches]) => sum + launches.length, 0)
console.log(`${count} launch forms checked`)
