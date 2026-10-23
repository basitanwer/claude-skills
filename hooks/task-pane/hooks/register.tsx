import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Task, TaskGroup, TaskList, TaskState } from '../types'
import { inline, parseTasks } from './parse'

const PANE = 'task-pane'
const DEFAULT_FILE = 'TASKS.md'
const EMPTY: TaskList = { title: 'Tasks', groups: [], isMissing: true }

// Per session: each agent's session follows its own task file.
const list = atom({ plugin: 'task-pane', key: 'list' } as const, EMPTY)
const file = atom({ plugin: 'task-pane', key: 'file' } as const, DEFAULT_FILE)
// True once the file was chosen with /todo <path>; until then the session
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

// Re-reads this session's file; redraws only when its list changed. The
// comparison is against the session's own list: the module is shared by every
// session in the process, so a module variable would flip between their files.
async function refresh($: EngineInterface) {
  const path = await read($, file)
  let text: string | undefined
  try {
    text = await $.fs.read(path)
  } catch {
    text = undefined
  }
  const next = text === undefined ? EMPTY : parseTasks(text)
  if (JSON.stringify(next) === JSON.stringify(await read($, list))) return
  await update($, list, () => next)
}

async function follow($: EngineInterface, path: string, chosen: boolean) {
  await update($, file, () => path)
  if (chosen) await update($, isChosen, () => true)
  await refresh($)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'todo',
      description: 'Show this session’s task file in a side pane (/todo <path> to choose it)',
    })
    await refresh($)
    if (!(await read($, list)).isMissing) void $.ui.open({ id: PANE, title: 'Tasks' })
    // Editors and other sessions change the file too, so look every few seconds.
    $.clock.every(3000, () => void refresh($))
    return next(e)
  })

  on('command.run', { command: 'todo' }, async ($, e) => {
    const path = e.args.trim()
    if (path !== '') await follow($, path, true).catch(() => undefined)
    else await refresh($).catch(() => undefined)
    await $.ui.open({ id: PANE, title: 'Tasks' }).catch(() => undefined)
    return { text: `Tasks pane: ${await read($, file)}` }
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    // A subagent's call reads and writes from its own directory, often a worktree with
    // an older copy of the task file; following or re-reading there would flip the
    // pane between the two. The session's own loop and its clock keep the pane.
    if (e.agentId !== undefined) return ran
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
          <Text dimColor>/todo &lt;path&gt; points this session at one.</Text>
        </Box>
      )

    // A list saved before sections existed has none; it is re-read on the next refresh.
    const sectionsOf = (g: TaskGroup) => g.sections ?? []
    const tasksOf = (g: TaskGroup) => [...g.tasks, ...sectionsOf(g).flatMap(s => s.tasks)]
    const all = groups.flatMap(tasksOf)
    const count = (tasks: Task[]) => `${tasks.filter(t => t.state === 'done').length}/${tasks.length}`
    // The icon in its own column, so a long task wraps under its text, not under the icon.
    const rows = (tasks: Task[]) =>
      tasks.map(task => (
        <Box flexDirection="row">
          <Text color={COLOR[task.state]}>{ICON[task.state]} </Text>
          <Box flexGrow={1} flexShrink={1}>
            <Text dimColor={task.state === 'done'} wrap="wrap">
              {inline(task.text).map(run =>
                run.kind === 'bold' ? <Text bold>{run.text}</Text>
                : run.kind === 'code' ? <Text color="suggestion">{run.text}</Text>
                : run.text,
              )}
            </Text>
          </Box>
        </Box>
      ))

    return (
      <Box flexDirection="column">
        <Text bold>{title}</Text>
        <Text dimColor>
          {all.filter(t => t.state === 'done').length} of {all.length} done · {path.split('/').pop()}
        </Text>
        {groups.map(group => (
          <Box flexDirection="column" marginTop={1}>
            {group.heading !== '' && (
              <Text bold>
                {group.heading} <Text dimColor>{count(tasksOf(group))}</Text>
              </Text>
            )}
            {rows(group.tasks)}
            {sectionsOf(group).map(section => (
              <Box flexDirection="column">
                <Text dimColor bold>
                  {section.heading} <Text dimColor>{count(section.tasks)}</Text>
                </Text>
                <Box flexDirection="column" paddingLeft={2}>
                  {rows(section.tasks)}
                </Box>
              </Box>
            ))}
          </Box>
        ))}
      </Box>
    )
  })
}
