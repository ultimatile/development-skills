import type { Register } from 'claude-code'
import { backgroundTaskOf, endedIdsIn, type Gate, gateOf, isRecord, text } from './gates'

type Lock = {
  gate: Gate
  owner: string
  startedAt: number
  taskId?: string
  /** Whether Claude Code stops the task when its agent ends, and reports no end. */
  isStoppedWithOwner?: boolean
}

/** The age past which a lock counts as one whose end was missed. */
const LAPSE_MS = 30 * 60_000

const HISTORY_LENGTH = 20

const MAIN = 'main conversation'

const nameOf = ({ gate, owner }: Pick<Lock, 'gate' | 'owner'>) => `${gate} (${owner})`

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

  // Without the mod's name, which Claude Code puts in front of the text.
  const statusLine = () => {
    const running = new Set([...locks.values()].map(lock => lock.gate))

    return running.size ? `${[...running].join(', ')} running` : undefined
  }

  // Asks `$` for nothing, so that no failed call can leave an ended gate locked.
  const release = (isEnded: (id: string, lock: Lock) => boolean, how: string) => {
    for (const [id, lock] of [...locks]) {
      if (!isEnded(id, lock)) continue
      locks.delete(id)
      record(`${nameOf(lock)}: released by ${how}`)
    }
  }

  const releaseLapsed = (now: number) =>
    release((_, lock) => now - lock.startedAt > LAPSE_MS, 'its age')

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
    const argument = e.args.trim()
    if (argument === 'clear') {
      const count = locks.size
      release(() => true, '/gate-lock clear')
      $.ui.status(statusLine())

      return { text: `Released: ${count}` }
    }
    if (argument !== '')
      return { text: `Unknown argument: ${argument}. Use /gate-lock or /gate-lock clear.` }

    const now = await $.clock.now()
    releaseLapsed(now)
    $.ui.status(statusLine())
    const running = [...locks.values()].map(
      lock => `${nameOf(lock)}: running for ${seconds(now - lock.startedAt)}`,
    )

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
    const other = [...locks.values()].find(lock => lock.owner === owner && lock.gate !== gate)
    if (other) {
      record(`${nameOf({ gate, owner })}: refused while ${other.gate} was running`)

      return {
        deny:
          `gate-lock: ${gate} was not started, because another review is still ` +
          `running: ${other.gate}, started ${seconds(now - other.startedAt)} ago. ` +
          `A fix for its findings changes the diff that ${gate} would review. ` +
          `Wait for its result, take its findings, then make this call again. ` +
          `If ${other.gate} is not running, ask the user to run /gate-lock clear.`,
      }
    }

    const id = e.tool_use_id
    locks.set(id, { gate, owner, startedAt: now })

    let taskId: string | undefined
    try {
      $.ui.status(statusLine())
      const ran = await next(e)
      if (ran.deny === undefined) taskId = backgroundTaskOf(ran.result)
      const lock = locks.get(id)
      if (lock) {
        // In time for any notification: Claude Code appends one only after every
        // call of the message that launched the task has returned.
        lock.taskId = taskId
        lock.isStoppedWithOwner =
          isRecord(ran.result) && ran.result.backgroundEndsWithFinalResponse === true
      }

      return ran
    } finally {
      if (taskId === undefined) release(one => one === id, 'the end of its call')
      $.ui.status(statusLine())
    }
  })

  // A task that TaskStop ended may send no notification. The result names the
  // task by its id, whichever way the call named it.
  on('tool.call', { tool: 'TaskStop' }, async ($, e, next) => {
    const ran = await next(e)
    const stopped = ran.isError !== true && isRecord(ran.result) ? ran.result.task_id : undefined
    if (stopped !== undefined) {
      release((_, lock) => lock.taskId === stopped, 'TaskStop')
      $.ui.status(statusLine())
    }

    return ran
  })

  on('turn.complete', async ($, e, next) => {
    release(
      (_, lock) => lock.isStoppedWithOwner === true && lock.owner === (e.agentId ?? MAIN),
      'the end of its agent',
    )
    $.ui.status(statusLine())

    return next(e)
  })

  on('session.append', async ($, e, next) => {
    // The two rows in which Claude Code reports an end: the notification, and the
    // reminder it puts beside a subagent's report. In any other row the text of a
    // notification is a quotation, or the record that one waits in the queue,
    // when the agent does not have the gate's result yet.
    const isReport =
      e.origin.kind === 'task-notification' ||
      (e.origin.kind === 'engine' && e.message.name === 'critical_system_reminder')
    if (locks.size === 0 || !isReport) return next(e)

    const ended = new Set(
      e.message.content.flatMap(block =>
        block.type === 'text' ? endedIdsIn(text(block.text)) : [],
      ),
    )
    if (ended.size) {
      release(
        (id, lock) => ended.has(id) || (lock.taskId !== undefined && ended.has(lock.taskId)),
        'a notification',
      )
      $.ui.status(statusLine())
    }

    return next(e)
  })
}
