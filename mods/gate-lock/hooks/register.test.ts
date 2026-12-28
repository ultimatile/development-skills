import type { On, SessionAppendInput, ToolCallArgs, ToolCallResult } from 'claude-code'
import { describe, type Engine, expect, test } from 'claude-code/testing'
import { backgroundTaskOf, endedIdsIn, gateOf } from './gates'

const AUDITOR_LINE = 'You are auditing a diff under the `quality-list` quality rules.'
const REVIEWER_LINE =
  'You are reviewing a change adversarially for bugs, contract drift, and quality issues.'

const audit: ToolCallArgs = {
  tool: 'Agent',
  description: 'audit',
  prompt: `${AUDITOR_LINE}\nJudge from the diff.`,
}
const rulesAudit: ToolCallArgs = {
  tool: 'Agent',
  description: 'audit',
  prompt: 'You are auditing a diff under the `authoritative-text-rules` rules.',
}
const review: ToolCallArgs = {
  tool: 'Skill',
  skill: 'code-review',
  args: 'medium origin/main...HEAD',
}
const codex: ToolCallArgs = {
  tool: 'Bash',
  command: '"/s/run-codex/scripts/run-codex.sh" review --base "$mb"',
}

const MINUTE = 60_000

/** What the engine answers for a launch that goes on in the background as `task`. */
const launched = (tool: string, task: string) => {
  if (tool === 'Bash') return { stdout: '', stderr: '', backgroundTaskId: task }
  if (tool === 'Skill') return { status: 'forked', background: true, agentId: task }

  return { status: 'async_launched', agentId: task }
}

/** The engine's answer to a launch that goes on in the background: call `c1` becomes task `task-c1`. */
const goesOn = (tool: string, id: string) => ({ result: launched(tool, `task-${id}`) })

/** A session with the mod loaded, in which the engine answers each launch with `answer`. */
const session = (
  $: Engine,
  on: On,
  answer: (tool: string, id: string) => ToolCallResult | Promise<ToolCallResult> = goesOn,
) => {
  const clock = { now: 0, isBroken: false }
  on('clock.now', () => {
    if (clock.isBroken) throw new Error('no clock')

    return { value: clock.now }
  })
  const status: (string | undefined)[] = []
  on('ui.status', (_, e) => {
    status.push(e.text)

    return { value: undefined }
  })
  let stopAnswer: ToolCallResult = { result: {} }
  on('tool.call', (_, e) => (e.tool === 'TaskStop' ? stopAnswer : answer(e.tool, e.tool_use_id)))

  const start = async (call: ToolCallArgs, id: string, agentId?: string) => {
    const ran = await $.tool.call({ ...call, tool_use_id: id, agentId })

    return ran.deny === undefined ? 'started' : ran.deny
  }
  const append = (
    text: string,
    door: SessionAppendInput['door'] = 'delivery',
    origin: SessionAppendInput['origin'] = { kind: 'task-notification' },
    name = door === 'delivery' ? 'queued_command' : undefined,
  ) =>
    $.session.append({
      message: {
        type: name ? 'attachment' : 'user',
        role: 'user',
        content: [{ type: 'text', text }],
        name,
      },
      door,
      origin,
      uuid: 'row',
    })
  const stop = (
    task: string,
    engineAnswer: ToolCallResult = { result: { message: 'stopped', task_id: task } },
  ) => {
    stopAnswer = engineAnswer

    return $.tool.call({ tool: 'TaskStop', task_id: task, tool_use_id: `stop-${task}` })
  }
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const endTurn = (agentId?: string) =>
    $.turn.complete({
      answer: '',
      durationMs: 1,
      isAborted: false,
      turnId: 'turn',
      reason: 'answer',
      agentId,
    })
  const command = async (args = '') =>
    (
      await $.command.run({
        command: 'gate-lock',
        args,
        origin: { kind: 'composer' },
        presentation: { isFullscreen: false, columns: 80 },
      })
    ).text ?? ''

  return { clock, status, start, append, stop, endTurn, command }
}

/** A session in which done-check is running, launched by call `c1`. */
const withAuditRunning = async ($: Engine, on: On) => {
  const s = session($, on)
  await s.start(audit, 'c1')

  return s
}

const notification = (...ids: string[]) =>
  `<task-notification>\n${ids.join('\n')}\n<status>completed</status>\n</task-notification>`
const byCall = (id: string) => `<tool-use-id>${id}</tool-use-id>`
const byTask = (id: string) => `<task-id>${id}</task-id>`

describe('a gate that is running', () => {
  test('refuses a different gate, naming itself', async ($, on) => {
    const s = await withAuditRunning($, on)
    s.clock.now += 40_000
    expect(await s.start(codex, 'c2')).toMatch(
      /codex-review was not started, because another review is still running: done-check, started 40 s ago\. .* If done-check is not running, ask the user to run \/gate-lock clear\.$/,
    )
  })

  test('lets only one of three gates sent together start', async ($, on) => {
    const s = session($, on)
    const all = await Promise.all([
      s.start(audit, 'c1'),
      s.start(review, 'c2'),
      s.start(codex, 'c3'),
    ])
    expect(all.filter(one => one === 'started').length).toBe(1)
  })

  test('lets the second auditor of done-check start, and holds until both end', async ($, on) => {
    const s = await withAuditRunning($, on)
    expect(await s.start(rulesAudit, 'c2')).toBe('started')
    await s.append(notification(byCall('c1')))
    expect(await s.start(codex, 'c3')).toMatch(/still running: done-check/)
    await s.append(notification(byCall('c2')))
    expect(await s.start(codex, 'c4')).toBe('started')
  })

  test('does not refuse a gate of another agent', async ($, on) => {
    const s = session($, on)
    await s.start(audit, 'c1', 'one')
    expect(await s.start(codex, 'c2', 'two')).toBe('started')
    expect(await s.start(codex, 'c3')).toBe('started')
    expect(await s.start(codex, 'c4', 'one')).toMatch(/still running: done-check/)
  })

  test('lets a call that is no gate through', async ($, on) => {
    const s = await withAuditRunning($, on)
    expect(await s.start({ tool: 'Bash', command: 'git status' }, 'c2')).toBe('started')
  })
})

test('codex-review starts alone', async ($, on) => {
  expect(await session($, on).start(codex, 'c1')).toBe('started')
})

describe('a gate is released', () => {
  for (const [name, text] of [
    ['its call', notification(byCall('c1'))],
    ['its task', notification(byTask('task-c1'))],
    ['both', notification(byTask('task-c1'), byCall('c1'))],
  ] as const)
    test(`by a notification that names ${name}`, async ($, on) => {
      const s = await withAuditRunning($, on)
      await s.append(text)
      expect(await s.start(codex, 'c2')).toBe('started')
    })

  test('by a notification that starts a turn', async ($, on) => {
    const s = await withAuditRunning($, on)
    await s.append(notification(byCall('c1')), 'prompt')
    expect(await s.start(codex, 'c2')).toBe('started')
  })

  test('by the notification beside a report, which the engine attaches', async ($, on) => {
    const s = await withAuditRunning($, on)
    await s.append(
      notification(byTask('task-c1')),
      'attachment',
      { kind: 'engine' },
      'critical_system_reminder',
    )
    expect(await s.start(codex, 'c2')).toBe('started')
  })

  test('by TaskStop', async ($, on) => {
    const s = session($, on)
    await s.start(codex, 'c1')
    await s.stop('task-c1')
    expect(s.status.at(-1)).toBe('gate-lock')
    expect(await s.command()).toMatch(/released by TaskStop$/)
    expect(await s.start(audit, 'c2')).toBe('started')
  })

  test('by a TaskStop that names the task in another way', async ($, on) => {
    const s = await withAuditRunning($, on)
    await s.stop('auditor', { result: { message: 'stopped', task_id: 'task-c1' } })
    expect(await s.start(codex, 'c2')).toBe('started')
  })

  for (const [name, answer] of [
    ['ends with its call', () => ({ result: { stdout: 'status: completed', stderr: '' } })],
    ['is declined', () => ({ deny: 'declined' })],
    [
      'fails',
      () => {
        throw new Error('the tool broke')
      },
    ],
  ] as const)
    test(`when it ${name}`, async ($, on) => {
      const s = session($, on, (tool, id) => (id === 'c1' ? answer() : goesOn(tool, id)))
      await s.start(codex, 'c1').catch(() => undefined)
      expect(s.status.at(-1)).toBe('gate-lock')
      expect(await s.command()).toMatch(/released by the end of its call$/)
      expect(await s.start(audit, 'c2')).toBe('started')
    })

  for (const [agent, owner, others] of [
    ['a subagent', 'helper', ['another', undefined]],
    ['the main conversation', undefined, ['another']],
  ] as const)
    test(`at the end of ${agent}, when Claude Code stops it then`, async ($, on) => {
      const s = session($, on, (_, id) => ({
        result: {
          stdout: '',
          backgroundTaskId: `task-${id}`,
          backgroundEndsWithFinalResponse: true,
        },
      }))
      await s.start(codex, 'c1', owner)
      for (const other of others) await s.endTurn(other)
      expect(await s.start(audit, 'c2', owner)).toMatch(/still running/)
      await s.endTurn(owner)
      expect(s.status.at(-1)).toBe('gate-lock')
      expect(await s.command()).toMatch(
        `codex-review (${owner ?? 'main conversation'}): released by the end of its agent`,
      )
    })

  test('after 30 minutes and not before', async ($, on) => {
    const s = await withAuditRunning($, on)
    s.clock.now += 30 * MINUTE
    expect(await s.start(codex, 'c2')).toMatch(/still running: done-check/)
    s.clock.now += 1
    expect(await s.start(codex, 'c3')).toBe('started')
    expect(await s.command()).toMatch(/done-check \(main conversation\): released by its age$/)
  })
})

describe('a gate is not released', () => {
  test('by a notification that it is still running', async ($, on) => {
    const s = session($, on)
    await s.start(codex, 'c1')
    await s.append(
      `<task-notification>\n${byTask('task-c1')}\n<summary>It seems to wait for input</summary>\n</task-notification>`,
    )
    expect(await s.start(audit, 'c2')).toMatch(/still running/)
  })

  test('by a notification that only waits in the queue', async ($, on) => {
    const s = await withAuditRunning($, on)
    await s.append(notification(byCall('c1')), 'queue', { kind: 'engine' })
    expect(await s.start(codex, 'c2')).toMatch(/still running/)
  })

  const quotes: [string, SessionAppendInput['door'], SessionAppendInput['origin'], string?][] = [
    ['a reply', 'response', { kind: 'model', model: 'claude' }],
    ["a tool's result", 'tool-result', { kind: 'tool', tool: 'Bash' }],
    ['a prompt', 'prompt', { kind: 'composer' }],
    ["an agent's report", 'prompt', { kind: 'peer' }],
    ['an attached file', 'attachment', { kind: 'engine' }, 'file'],
  ]
  for (const [name, door, origin, attachment] of quotes)
    test(`by ${name} that quotes its notification`, async ($, on) => {
      const s = await withAuditRunning($, on)
      await s.append(notification(byCall('c1')), door, origin, attachment)
      expect(await s.start(codex, 'c2')).toMatch(/still running/)
    })

  test('by the end of a turn of its agent, when it goes on after that', async ($, on) => {
    const s = session($, on)
    await s.start(codex, 'c1', 'helper')
    await s.endTurn('helper')
    expect(await s.start(audit, 'c2', 'helper')).toMatch(/still running/)
  })

  test('by the end of something else', async ($, on) => {
    const s = await withAuditRunning($, on)
    await s.append(notification(byTask('task-c9'), byCall('c9')))
    await s.stop('task-c9')
    expect(await s.start(codex, 'c2')).toMatch(/still running/)
  })

  for (const [name, answer] of [
    ['fails', { result: { message: 'failed', task_id: 'task-c1' }, isError: true }],
    ['is declined', { deny: 'declined' }],
  ] as const)
    test(`by a TaskStop that ${name}`, async ($, on) => {
      const s = await withAuditRunning($, on)
      await s.stop('task-c1', answer)
      expect(await s.start(codex, 'c2')).toMatch(/still running/)
    })
})

describe('when the clock fails', () => {
  test('a gate starts, whatever is running', async ($, on) => {
    const s = await withAuditRunning($, on)
    s.clock.isBroken = true
    expect(await s.start(codex, 'c2')).toBe('started')
  })

  const ends: [string, (s: ReturnType<typeof session>) => Promise<unknown>][] = [
    ['a notification', s => s.append(notification(byCall('c1')))],
    ['TaskStop', s => s.stop('task-c1')],
    ['/gate-lock clear', s => s.command('clear')],
  ]
  for (const [name, end] of ends)
    test(`a gate is still released by ${name}`, async ($, on) => {
      const s = await withAuditRunning($, on)
      s.clock.isBroken = true
      await end(s)
      s.clock.isBroken = false
      expect(await s.start(codex, 'c2')).toBe('started')
    })
})

describe('/gate-lock', () => {
  test('lists running gates, and what was released or refused', async ($, on) => {
    const s = await withAuditRunning($, on)
    await s.start(codex, 'c2')
    s.clock.now += 5000
    await s.append(notification(byCall('c1')))
    await s.start(review, 'c3')
    s.clock.now += 2000
    expect(await s.command()).toBe(
      [
        'Running:',
        'code-review (main conversation): running for 2 s',
        'Released or refused:',
        'codex-review (main conversation): refused while done-check was running',
        'done-check (main conversation): released by a notification',
      ].join('\n'),
    )
  })

  test('keeps the last 20 releases and refusals', async ($, on) => {
    const s = session($, on)
    await s.start(audit, 'c0')
    await s.start(review, 'c1')
    for (let i = 2; i <= 21; i++) await s.start(codex, `c${i}`)
    const lines = (await s.command()).split('\n').slice(3)
    expect(lines.length).toBe(20)
    expect(lines.filter(line => line.startsWith('code-review'))).toEqual([])
  })

  test('does not list a lapsed gate as running', async ($, on) => {
    const s = await withAuditRunning($, on)
    s.clock.now += 31 * MINUTE
    expect(await s.command()).toMatch(/^Running:\nnone\n/)
    expect(s.status.at(-1)).toBe('gate-lock')
  })

  test('releases every gate on clear', async ($, on) => {
    const s = await withAuditRunning($, on)
    await s.start(codex, 'c2', 'helper')
    expect(await s.command(' clear ')).toBe('Released: 2')
    expect(s.status.at(-1)).toBe('gate-lock')
    expect(await s.command()).toMatch(/released by \/gate-lock clear$/)
    expect(await s.start(codex, 'c3')).toBe('started')
    expect(await s.start(audit, 'c4', 'helper')).toBe('started')
  })

  test('releases on clear a gate whose launch has not returned', async ($, on) => {
    let finish = () => {}
    let signalWaiting = () => {}
    const isWaiting = new Promise<void>(resolve => {
      signalWaiting = resolve
    })
    const s = session($, on, (tool, id) => {
      if (id !== 'c1') return goesOn(tool, id)

      return new Promise(resolve => {
        finish = () => resolve(goesOn(tool, id))
        signalWaiting()
      })
    })
    const launch = s.start(audit, 'c1')
    await isWaiting
    expect(s.status.at(-1)).toBe('gate-lock: done-check running')
    expect(await s.command('clear')).toBe('Released: 1')
    finish()
    expect(await launch).toBe('started')
    expect(await s.start(codex, 'c2')).toBe('started')
  })

  test('refuses an argument it does not know, and changes nothing', async ($, on) => {
    const s = await withAuditRunning($, on)
    expect(await s.command('claer')).toBe(
      'Unknown argument: claer. Use /gate-lock or /gate-lock clear.',
    )
    expect(await s.start(codex, 'c2')).toMatch(/still running/)
  })
})

test('a session starts with the command and the status line', async ($, on) => {
  const s = session($, on)
  const commands: unknown[] = []
  on('command.register', (_, e) => {
    commands.push([e.name, e.argumentHint, e.immediate])

    return { value: { command: e.name } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(commands).toEqual([['gate-lock', '[clear]', true]])
  expect(s.status).toEqual(['gate-lock'])
})

test('the status line names each running gate once, then only the mod', async ($, on) => {
  const s = await withAuditRunning($, on)
  await s.start(rulesAudit, 'c2')
  expect(s.status.at(-1)).toBe('gate-lock: done-check running')
  await s.start(codex, 'c3', 'helper')
  expect(s.status.at(-1)).toBe('gate-lock: done-check, codex-review running')
  expect(await s.command()).toMatch(/\ncodex-review \(helper\): running for 0 s\n/)
  await s.append(notification(byCall('c2')) + notification(byCall('c3')))
  await s.append(notification(byCall('c1')))
  expect(s.status.at(-1)).toBe('gate-lock')
})

describe('gateOf', () => {
  for (const [name, call, gate] of [
    [
      'a Codex prompt with a schema',
      { tool: 'Bash', command: '/s/run-codex.sh prompt --schema s.json p.md' },
      undefined,
    ],
    [
      'a Codex prompt without one',
      { tool: 'Bash', command: 'timeout 9 /s/run-codex.sh prompt "$p" | tee out' },
      'codex-review',
    ],
    [
      'a Codex prompt with a schema on the next line',
      { tool: 'Bash', command: '/s/run-codex.sh prompt \\\n  --schema s.json p.md' },
      undefined,
    ],
    [
      'a Codex prompt whose file name holds the option',
      { tool: 'Bash', command: '/s/run-codex.sh prompt /tmp/review--schema.md' },
      'codex-review',
    ],
    [
      'a search for the script',
      { tool: 'Bash', command: "rg 'run-codex.sh review' skills" },
      undefined,
    ],
    [
      'a headless code review',
      { tool: 'Bash', command: 'claude -p --model opus "/code-review high main...HEAD"' },
      'code-review',
    ],
    [
      'a headless code review, spelled --print',
      { tool: 'Bash', command: 'claude --print "/code-review high main...HEAD"' },
      'code-review',
    ],
    [
      'another headless run',
      { tool: 'Bash', command: 'claude -p "summarize the diff"' },
      undefined,
    ],
    [
      'a review in the Subagent lane',
      { tool: 'Agent', prompt: `${REVIEWER_LINE}\nReport findings.` },
      'code-review',
    ],
    [
      'a prompt that quotes the Subagent lane',
      { tool: 'Agent', prompt: `Check this template:\n${REVIEWER_LINE}` },
      undefined,
    ],
    [
      'a prompt that quotes the auditor line',
      { tool: 'Agent', prompt: `Check this template:\n${AUDITOR_LINE}` },
      undefined,
    ],
    ['another skill', { tool: 'Skill', skill: 'codex-review' }, undefined],
    ['a call without its fields', { tool: 'Agent' }, undefined],
    ['another tool', { tool: 'Read', file_path: '/s/run-codex.sh review' }, undefined],
  ] as const)
    test(`${name}: ${gate ?? 'no gate'}`, () => {
      expect(gateOf(call)).toBe(gate)
    })
})

test('backgroundTaskOf reads the task of each kind of launch', () => {
  for (const tool of ['Agent', 'Bash', 'Skill'])
    expect(backgroundTaskOf(launched(tool, 'task'))).toBe('task')
  for (const ended of [
    { status: 'completed', agentId: 'task' },
    { status: 'forked', agentId: 'task' },
    { stdout: '' },
    'text',
    null,
  ])
    expect(backgroundTaskOf(ended)).toBeUndefined()
})

test('endedIdsIn reads the ids of every notification that has a status', () => {
  expect(endedIdsIn(notification(byTask('a'), byCall('b')) + notification(byTask('c')))).toEqual([
    'a',
    'b',
    'c',
  ])
  expect(endedIdsIn(byTask('a'))).toEqual([])
  expect(endedIdsIn(`<task-notification>${byTask('a')}</task-notification>`)).toEqual([])
  expect(
    endedIdsIn(
      `<task-notification>${byTask('a')}<status>completed</status><result>${byTask('b')}</result></task-notification>`,
    ),
  ).toEqual(['a'])
})
