import type { Task, TaskGroup, TaskList, TaskState } from '../types'

// TASKS.md: "# Title", "## Heading", optional "### Section", then "- [ ] task" lines.
// [ ] to do, [~] in progress, [x] done, [!] waiting on something.
// An unindented "1. task" with no box is to do, for lists that delete a line once it is done.
// Indented lines under a task carry on its text; a blank or unindented line ends it.
const MARKS: Record<string, TaskState> = { ' ': 'todo', '~': 'doing', x: 'done', X: 'done', '!': 'waiting' }

export function parseTasks(text: string): TaskList {
  let title = 'Tasks'
  const groups: TaskGroup[] = []
  let open: Task | undefined
  const lastGroup = () => {
    if (groups.length === 0) groups.push({ heading: '', tasks: [], sections: [] })
    return groups[groups.length - 1]!
  }
  for (const line of text.split('\n')) {
    const h1 = line.match(/^#\s+(.+)/)
    const h2 = line.match(/^##\s+(.+)/)
    const h3 = line.match(/^###\s+(.+)/)
    const item = line.match(/^\s*[-*]\s+\[([ xX~!])\]\s+(.+)/) ?? line.match(/^()\d+[.)]\s+(.+)/)
    if (h1?.[1]) title = h1[1].trim()
    else if (h2?.[1]) groups.push({ heading: h2[1].trim(), tasks: [], sections: [] })
    else if (h3?.[1]) lastGroup().sections.push({ heading: h3[1].trim(), tasks: [] })
    else if (item?.[2]) {
      const group = lastGroup()
      const task: Task = { text: item[2].trim(), state: MARKS[item[1]!] ?? 'todo' }
      // Tasks after a "###" belong to that section.
      ;(group.sections[group.sections.length - 1] ?? group).tasks.push(task)
      open = task
      continue
    } else if (open && /^\s+\S/.test(line)) {
      open.text += ' ' + line.trim()
      continue
    }
    open = undefined
  }
  return { title, groups, isMissing: false }
}

export type Run = { text: string; kind: 'plain' | 'bold' | 'code' }

// A task's inline Markdown as runs: **bold**, `code`, and [text](url) as its text.
export function inline(text: string): Run[] {
  const runs: Run[] = []
  const add = (kind: Run['kind'], value: string) => {
    if (value === '') return
    const last = runs[runs.length - 1]
    if (last?.kind === kind) last.text += value
    else runs.push({ text: value, kind })
  }
  let at = 0
  for (const m of text.matchAll(/`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\([^)]*\)/g)) {
    add('plain', text.slice(at, m.index))
    if (m[1] !== undefined) add('code', m[1])
    else if (m[2] !== undefined) add('bold', m[2])
    else add('plain', m[3] ?? '')
    at = m.index + m[0].length
  }
  add('plain', text.slice(at))
  return runs
}
