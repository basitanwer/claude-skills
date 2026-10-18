import type { TaskGroup, TaskList, TaskState } from '../types'

// TASKS.md: "# Title", "## Heading", then "- [ ] task" lines.
// [ ] to do, [~] in progress, [x] done, [!] waiting on something.
const MARKS: Record<string, TaskState> = { ' ': 'todo', '~': 'doing', x: 'done', X: 'done', '!': 'waiting' }

export function parseTasks(text: string): TaskList {
  let title = 'Tasks'
  const groups: TaskGroup[] = []
  for (const line of text.split('\n')) {
    const h1 = line.match(/^#\s+(.+)/)
    const h2 = line.match(/^##\s+(.+)/)
    const item = line.match(/^\s*[-*]\s+\[([ xX~!])\]\s+(.+)/)
    if (h1?.[1]) title = h1[1].trim()
    else if (h2?.[1]) groups.push({ heading: h2[1].trim(), tasks: [] })
    else if (item?.[1] && item[2]) {
      if (groups.length === 0) groups.push({ heading: '', tasks: [] })
      groups[groups.length - 1]?.tasks.push({ text: item[2].trim(), state: MARKS[item[1]] ?? 'todo' })
    }
  }
  return { title, groups, isMissing: false }
}
