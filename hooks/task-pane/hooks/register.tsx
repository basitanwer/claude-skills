import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { TaskList, TaskState } from '../types'
import { parseTasks } from './parse'

const PANE = 'task-pane'
const DEFAULT_FILE = 'TASKS.md'
const EMPTY: TaskList = { title: 'Tasks', groups: [], isMissing: true }

// Per session: each agent's session follows its own task file.
const list = atom({ plugin: 'task-pane', key: 'list' } as const, EMPTY)
const file = atom({ plugin: 'task-pane', key: 'file' } as const, DEFAULT_FILE)
// True once the file was chosen with /tasks <path>; until then the session
// follows the first task file it writes.
const isChosen = atom({ plugin: 'task-pane', key: 'isChosen' } as const, false)

const ICON: Record<TaskState, string> = { todo: '○', doing: '◐', done: '✓', waiting: '‖' }
const COLOR: Record<TaskState, 'text' | 'claude' | 'success' | 'warning'> = {
  todo: 'text',
  doing: 'claude',
  done: 'success',
  waiting: 'warning',
}

const isTaskFile = (path: string) => /(^|\/)TASKS\.md$|\.tasks\.md$/i.test(path)

let last = ''

// Re-reads this session's file; redraws only when its text changed.
async function refresh($: EngineInterface) {
  const path = await read($, file)
  let text: string | undefined
  try {
    text = await $.fs.read(path)
  } catch {
    text = undefined
  }
  const key = `${path}\u0000${text ?? '\u0000missing'}`
  if (key === last) return
  last = key
  await update($, list, () => (text === undefined ? EMPTY : parseTasks(text)))
}

async function follow($: EngineInterface, path: string, chosen: boolean) {
  await update($, file, () => path)
  if (chosen) await update($, isChosen, () => true)
  await refresh($)
}

export const register: Register = on => {
  last = ''

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'tasks',
      description: 'Show this session’s task file in a side pane (/tasks <path> to choose it)',
    })
    await refresh($)
    if (!(await read($, list)).isMissing) void $.ui.open({ id: PANE, title: 'Tasks' })
    // Editors and other sessions change the file too, so look every few seconds.
    $.clock.every(3000, () => void refresh($))
    return next(e)
  })

  on('command.run', { command: 'tasks' }, async ($, e) => {
    const path = e.args.trim()
    if (path !== '') await follow($, path, true).catch(() => undefined)
    else await refresh($).catch(() => undefined)
    await $.ui.open({ id: PANE, title: 'Tasks' }).catch(() => undefined)
    return { text: `Tasks pane: ${await read($, file)}` }
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    // A session that writes a task file of its own, and hasn't chosen one, follows it.
    const path = (e as { file_path?: unknown }).file_path
    if ((e.tool === 'Write' || e.tool === 'Edit') && typeof path === 'string' && isTaskFile(path)) {
      if (!(await read($, isChosen)) && path !== (await read($, file))) {
        await follow($, path, false).catch(() => undefined)
        void $.ui.open({ id: PANE, title: 'Tasks' })
      }
    }
    await refresh($).catch(() => undefined)
    return ran
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const path = await read($, file)
    const { title, groups, isMissing } = await read($, list)
    if (isMissing)
      return (
        <Box flexDirection="column">
          <Text dimColor>No task file at {path}.</Text>
          <Text dimColor>/tasks &lt;path&gt; points this session at one.</Text>
        </Box>
      )

    const all = groups.flatMap(g => g.tasks)
    const done = all.filter(t => t.state === 'done').length

    return (
      <Box flexDirection="column">
        <Text bold>{title}</Text>
        <Text dimColor>
          {done} of {all.length} done · {path.split('/').pop()}
        </Text>
        {groups.map(group => (
          <Box flexDirection="column" marginTop={1}>
            {group.heading !== '' && (
              <Text bold>
                {group.heading}{' '}
                <Text dimColor>
                  {group.tasks.filter(t => t.state === 'done').length}/{group.tasks.length}
                </Text>
              </Text>
            )}
            {group.tasks.map(task => (
              <Text dimColor={task.state === 'done'}>
                <Text color={COLOR[task.state]}>{ICON[task.state]}</Text> {task.text}
              </Text>
            ))}
          </Box>
        ))}
      </Box>
    )
  })
}
