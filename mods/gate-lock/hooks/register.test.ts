import { describe, expect, mock, test, type Engine } from 'claude-code/testing'
import type { On, SessionAppendInput, ToolCallArgs } from 'claude-code'
import { backgroundTaskOf, endedIdsIn, gateOf } from './gates'

const AUDITOR_LINE = 'You are auditing a diff under the `quality-list` quality rules.'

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

/**
 * A session with the mod loaded. Each launch goes on in the background, its
 * task named after its call: call `c1` becomes task `task-c1`.
 */
const session = ($: Engine, on: On) => {
  const clock = mock.clock(on)
  const status: (string | undefined)[] = []
  on('ui.status', (_, e) => {
    status.push(e.text)

    return { value: undefined }
  })
  on('tool.call', (_, e) =>
    e.tool === 'TaskStop'
      ? e.task_id === 'unknown'
        ? { result: 'no such task', isError: true }
        : { result: {} }
      : { result: launched(e.tool, `task-${e.tool_use_id}`) },
  )

  const start = async (call: ToolCallArgs, id: string, agentId?: string) => {
    const ran = await $.tool.call({ ...call, tool_use_id: id, agentId })

    return ran.deny === undefined ? 'started' : ran.deny
  }
  const append = (text: string, door: SessionAppendInput['door'] = 'delivery') =>
    $.session.append({
      message: { type: 'user', role: 'user', content: [{ type: 'text', text }] },
      door,
      origin: { kind: 'task-notification' },
      uuid: 'row',
    })
  const stop = (task: string) =>
    $.tool.call({ tool: 'TaskStop', task_id: task, tool_use_id: `stop-${task}` })
  const command = async (args = '') =>
    (
      await $.command.run({
        command: 'gate-lock',
        args,
        origin: { kind: 'composer' },
        presentation: { isFullscreen: false, columns: 80 },
      })
    ).text ?? ''

  return { clock, status, start, append, stop, command }
}

const notification = (...ids: string[]) =>
  `<task-notification>\n${ids.join('\n')}\n<status>completed</status>\n</task-notification>`
const byCall = (id: string) => `<tool-use-id>${id}</tool-use-id>`
const byTask = (id: string) => `<task-id>${id}</task-id>`

describe('a gate that is running', () => {
  test('refuses a different gate, naming itself', async ($, on) => {
    const s = session($, on)
    await s.start(audit, 'c1')
    expect(await s.start(codex, 'c2')).toMatch(
      /codex-review was not started, because another review is still running: done-check/,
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
    const s = session($, on)
    await s.start(audit, 'c1')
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
    const s = session($, on)
    await s.start(audit, 'c1')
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
      const s = session($, on)
      await s.start(audit, 'c1')
      await s.append(text)
      expect(await s.start(codex, 'c2')).toBe('started')
    })

  test('by TaskStop', async ($, on) => {
    const s = session($, on)
    await s.start(codex, 'c1')
    await s.stop('task-c1')
    expect(await s.start(audit, 'c2')).toBe('started')
  })

  test('by the end of a call that leaves nothing running', async ($, on) => {
    mock.clock(on)
    on('ui.status', () => ({ value: undefined }))
    on('tool.call', () => ({ result: { stdout: 'status: completed', stderr: '' } }))
    await $.tool.call({ ...codex, tool_use_id: 'c1' })
    const next = await $.tool.call({ ...audit, tool_use_id: 'c2' })
    expect(next.deny).toBeUndefined()
  })

  test('by a call that is declined', async ($, on) => {
    mock.clock(on)
    on('ui.status', () => ({ value: undefined }))
    on('tool.call', (_, e) => (e.tool === 'Bash' ? { deny: 'declined' } : { result: {} }))
    await $.tool.call({ ...codex, tool_use_id: 'c1' })
    const next = await $.tool.call({ ...audit, tool_use_id: 'c2' })
    expect(next.deny).toBeUndefined()
  })

  test('after 30 minutes and not before', async ($, on) => {
    const s = session($, on)
    await s.start(audit, 'c1')
    await s.clock.advance(30 * MINUTE)
    expect(await s.start(codex, 'c2')).toMatch(/still running: done-check/)
    await s.clock.advance(1)
    expect(await s.start(codex, 'c3')).toBe('started')
  })
})

describe('a gate is not released', () => {
  test('by a notification that only waits in the queue', async ($, on) => {
    const s = session($, on)
    await s.start(audit, 'c1')
    await s.append(notification(byCall('c1')), 'queue')
    expect(await s.start(codex, 'c2')).toMatch(/still running/)
  })

  test('by the end of something else', async ($, on) => {
    const s = session($, on)
    await s.start(audit, 'c1')
    await s.append(notification(byTask('task-c9'), byCall('c9')))
    await s.stop('task-c9')
    await s.stop('unknown')
    expect(await s.start(codex, 'c2')).toMatch(/still running/)
  })
})

test('a hook that fails lets the gate start', async ($, on) => {
  let isClockBroken = false
  on('clock.now', () => {
    if (isClockBroken) throw new Error('no clock')

    return { value: 0 }
  })
  on('ui.status', () => ({ value: undefined }))
  on('tool.call', (_, e) => ({ result: launched(e.tool, `task-${e.tool_use_id}`) }))
  await $.tool.call({ ...audit, tool_use_id: 'c1' })
  expect((await $.tool.call({ ...codex, tool_use_id: 'c2' })).deny).toBeDefined()
  isClockBroken = true
  expect((await $.tool.call({ ...codex, tool_use_id: 'c3' })).deny).toBeUndefined()
})

describe('/gate-lock', () => {
  test('lists running gates, and what was released or refused', async ($, on) => {
    const s = session($, on)
    await s.start(audit, 'c1')
    await s.start(codex, 'c2')
    await s.clock.advance(5000)
    expect(await s.command()).toBe(
      [
        'Running:',
        'done-check (main conversation): running for 5 s',
        'Released or refused:',
        'codex-review (main conversation): refused while done-check was running',
      ].join('\n'),
    )
  })

  test('does not list a lapsed gate as running', async ($, on) => {
    const s = session($, on)
    await s.start(audit, 'c1')
    await s.clock.advance(31 * MINUTE)
    expect(await s.command()).toMatch(/^Running:\nnone\n/)
  })

  test('releases every gate on clear', async ($, on) => {
    const s = session($, on)
    await s.start(audit, 'c1')
    expect(await s.command('clear')).toBe('Released: 1')
    expect(await s.start(codex, 'c2')).toBe('started')
  })

  test('refuses an argument it does not know, and changes nothing', async ($, on) => {
    const s = session($, on)
    await s.start(audit, 'c1')
    expect(await s.command('claer')).toMatch(/^Unknown argument: claer/)
    expect(await s.start(codex, 'c2')).toMatch(/still running/)
  })
})

test('the status line names the running gate, then only the mod', async ($, on) => {
  const s = session($, on)
  await s.start(audit, 'c1')
  expect(s.status.at(-1)).toBe('gate-lock: done-check running')
  await s.append(notification(byCall('c1')))
  expect(s.status.at(-1)).toBe('gate-lock')
})

describe('gateOf', () => {
  for (const [name, call, gate] of [
    ['a Codex prompt with a schema', { tool: 'Bash', command: '/s/run-codex.sh prompt --schema s.json p.md' }, undefined],
    ['a Codex prompt without one', { tool: 'Bash', command: 'timeout 9 /s/run-codex.sh prompt "$p" | tee out' }, 'codex-review'],
    ['a search for the script', { tool: 'Bash', command: "rg 'run-codex.sh review' skills" }, undefined],
    ['a headless code review', { tool: 'Bash', command: 'claude -p --model opus "/code-review high main...HEAD"' }, 'code-review'],
    ['another headless run', { tool: 'Bash', command: 'claude -p "summarize the diff"' }, undefined],
    ['a prompt that quotes the auditor line', { tool: 'Agent', prompt: `Check this template:\n${AUDITOR_LINE}` }, undefined],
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
  for (const ended of [{ status: 'completed', agentId: 'task' }, { stdout: '' }, 'text', null])
    expect(backgroundTaskOf(ended)).toBeUndefined()
})

test('endedIdsIn reads every notification and nothing else', () => {
  expect(endedIdsIn(notification(byTask('a'), byCall('b')) + notification(byTask('c')))).toEqual([
    'a',
    'b',
    'c',
  ])
  expect(endedIdsIn(byTask('a'))).toEqual([])
})
