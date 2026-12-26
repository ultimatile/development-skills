import type { Register } from 'claude-code'
import { backgroundTaskOf, endedIdsIn, gateOf, type Gate } from './gates'

type Lock = {
  gate: Gate
  owner: string
  startedAt: number
  taskId?: string
}

/** The age past which a lock counts as one whose end was missed. */
const LAPSE_MS = 30 * 60_000

const HISTORY_LENGTH = 20

const MAIN = 'main conversation'

const seconds = (ms: number) => `${Math.round(ms / 1000)} s`

export const register: Register = on => {
  // By tool call id. In memory only: a reload or a restart begins with none,
  // which lets gates through.
  const locks = new Map<string, Lock>()
  const history: string[] = []

  const record = (line: string) => {
    history.push(line)
    history.splice(0, history.length - HISTORY_LENGTH)
  }

  const statusLine = () => {
    const running = new Set([...locks.values()].map(lock => lock.gate))

    return running.size ? `gate-lock: ${[...running].join(', ')} running` : 'gate-lock'
  }

  const release = (id: string, now: number, how: string) => {
    const lock = locks.get(id)
    if (!lock) return
    locks.delete(id)
    record(
      `${lock.gate} (${lock.owner}): released after ${seconds(now - lock.startedAt)} by ${how}`,
    )
  }

  const releaseWhere = (
    isEnded: (id: string, lock: Lock) => boolean,
    now: number,
    how: string,
  ) => {
    for (const [id, lock] of [...locks]) if (isEnded(id, lock)) release(id, now, how)
  }

  const releaseLapsed = (now: number) =>
    releaseWhere((_, lock) => now - lock.startedAt > LAPSE_MS, now, 'age')

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'gate-lock',
      description: 'List the review gates that are running, or release them',
      argumentHint: '[clear]',
      immediate: true,
    })
    $.ui.status(statusLine())

    return next(e)
  })

  on('command.run', { command: 'gate-lock' }, async ($, e) => {
    const now = await $.clock.now()
    const argument = e.args.trim()
    if (argument !== '' && argument !== 'clear')
      return { text: `Unknown argument: ${argument}. Use /gate-lock or /gate-lock clear.` }

    releaseLapsed(now)
    const running = [...locks.values()].map(
      lock => `${lock.gate} (${lock.owner}): running for ${seconds(now - lock.startedAt)}`,
    )
    if (argument === 'clear') releaseWhere(() => true, now, '/gate-lock clear')
    $.ui.status(statusLine())
    if (argument === 'clear') return { text: `Released: ${running.length}` }

    return {
      text: [
        'Running:',
        ...(running.length ? running : ['none']),
        'Released or refused:',
        ...(history.length ? history : ['none']),
      ].join('\n'),
    }
  })

  // No `.catch` on these hooks: the engine skips one that fails and runs the
  // call, so a broken mod does not stop the gates.
  on('tool.call', { tool: ['Agent', 'Bash', 'Skill'] }, async ($, e, next) => {
    const gate = gateOf(e)
    if (!gate) return next(e)

    const now = await $.clock.now()
    // Nothing is awaited from here to `locks.set`, so that of two gates sent in
    // one message the second finds the first one's lock.
    releaseLapsed(now)
    const owner = e.agentId ?? MAIN
    const other = [...locks.values()].find(
      lock => lock.owner === owner && lock.gate !== gate,
    )
    if (other) {
      record(`${gate} (${owner}): refused while ${other.gate} was running`)

      return {
        deny:
          `gate-lock: ${gate} was not started, because another review is still ` +
          `running: ${other.gate}, started ${seconds(now - other.startedAt)} ago. ` +
          `A fix for its findings changes the diff that ${gate} would review. ` +
          `Wait for its result, take its findings, then make this call again.`,
      }
    }

    const id = e.tool_use_id
    locks.set(id, { gate, owner, startedAt: now })
    $.ui.status(statusLine())

    let taskId: string | undefined
    try {
      const ran = await next(e)
      if (ran.deny === undefined) taskId = backgroundTaskOf(ran.result)
      const lock = locks.get(id)
      if (lock) lock.taskId = taskId

      return ran
    } finally {
      if (taskId === undefined) release(id, await $.clock.now(), 'the end of its call')
      $.ui.status(statusLine())
    }
  })

  // No notification follows a task that TaskStop ended.
  on('tool.call', { tool: 'TaskStop' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && ran.isError !== true) {
      const now = await $.clock.now()
      releaseWhere(
        (_, lock) => lock.taskId !== undefined && lock.taskId === e.task_id,
        now,
        'TaskStop',
      )
      $.ui.status(statusLine())
    }

    return ran
  })

  on('session.append', async ($, e, next) => {
    // A `queue` row records that a notification waits. The agent has the gate's
    // result only once the notification itself is appended.
    if (locks.size === 0 || e.door === 'queue') return next(e)

    const ended = new Set(
      e.message.content.flatMap(block =>
        block.type === 'text' && typeof block.text === 'string'
          ? endedIdsIn(block.text)
          : [],
      ),
    )
    if (ended.size) {
      const now = await $.clock.now()
      releaseWhere(
        (id, lock) =>
          ended.has(id) || (lock.taskId !== undefined && ended.has(lock.taskId)),
        now,
        'a notification',
      )
      $.ui.status(statusLine())
    }

    return next(e)
  })
}
