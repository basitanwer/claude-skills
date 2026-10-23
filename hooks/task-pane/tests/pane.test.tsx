import { expect, mock, test } from 'claude-code/testing'

import { inline, parseTasks } from '../hooks/parse'

const SAMPLE = `# Site
## Getting ready
- [x] Plan the work
- [~] Set up colours
## Features
- [ ] Billing
- [!] Light and dark
`

test('parses headings and the four marks', async () => {
  const list = parseTasks(SAMPLE)
  expect(list.title).toBe('Site')
  expect(list.groups.map(g => g.heading)).toEqual(['Getting ready', 'Features'])
  expect(list.groups[0]?.tasks.map(t => t.state)).toEqual(['done', 'doing'])
  expect(list.groups[1]?.tasks.map(t => t.state)).toEqual(['todo', 'waiting'])
})

test('"###" headings become sections of their "##" group', async () => {
  const list = parseTasks('# Site\n## Marketing\n- [ ] Loose\n### 1. Unblock\n- [!] Approve\n### 2. Go live\n- [ ] Deploy\n- [x] Plan\n## Waiting\n- [!] Safari\n')
  expect(list.groups.map(g => g.heading)).toEqual(['Marketing', 'Waiting'])
  expect(list.groups[0]?.tasks.map(t => t.text)).toEqual(['Loose'])
  expect(list.groups[0]?.sections.map(s => [s.heading, s.tasks.length])).toEqual([['1. Unblock', 1], ['2. Go live', 2]])
  expect(list.groups[1]?.sections).toEqual([])
})

test('the pane draws grouped tasks with a count', async ($, on) => {
  on('fs.read', async () => ({ value: SAMPLE }) as never)
  await $.command.run({ command: 'todo', args: '' } as never)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'task-pane', surface, component: 'Pane', requestId: 'task-pane', props: { title: 'Tasks', isFocused: false, bodyColumns: 40, placement: 'dock' } as never })
    expect(await ui.find({ type: 'Text', text: /1 of 4 done/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Features/ })).toBeDefined()
    await ui.unmount()
  }
})

test('/todo <path> points this session at its own file', async ($, on) => {
  on('fs.read', async (_$, e) => ({ value: e.path.endsWith('b.tasks.md') ? '# Agent B\n## Steps\n- [x] One\n' : SAMPLE }) as never)
  await $.command.run({ command: 'todo', args: 'docs/deep/b.tasks.md' } as never)
  const ui = await $.ui.mount({ plugin: 'task-pane', surface: 'terminal', component: 'Pane', requestId: 'task-pane', props: { title: 'Tasks', isFocused: false, bodyColumns: 40, placement: 'dock' } as never })
  expect(await ui.find({ type: 'Text', text: /Agent B/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /1 of 1 done/ })).toBeDefined()
  await ui.unmount()
})

test('the pane is not redrawn while the chosen file stands still', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', async (_$, e) => ({ cwd: e.cwd }) as never)
  on('command.register', async () => ({ value: undefined }) as never)
  on('ui.open', async () => ({ value: { isPlaced: true } }) as never)
  on('fs.read', async (_$, e) => ({ value: e.path === 'b.tasks.md' ? SAMPLE : undefined }) as never)
  let writes = 0
  on('state.set', async (_$, e, next) => {
    if (e.key === 'list') writes++
    return next(e)
  })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true } as never)
  await $.command.run({ command: 'todo', args: 'b.tasks.md' } as never)
  const chosen = writes
  await clock.advance(15000)
  expect(writes).toBe(chosen)
})

test('a subagent\'s tool call does not re-read the task file from its own directory', async ($, on) => {
  let reads = 0
  on('fs.read', async () => {
    reads++
    return { value: SAMPLE } as never
  })
  on('tool.call', async () => ({ result: 'ok' }) as never)
  await $.command.run({ command: 'todo', args: '' } as never)
  const before = reads
  await $.tool.call({ tool: 'Bash', command: 'true', agentId: 'agent-1' } as never).catch(() => undefined)
  expect(reads).toBe(before)
  await $.tool.call({ tool: 'Bash', command: 'true' } as never).catch(() => undefined)
  expect(reads).toBeGreaterThan(before)
})

test('indented lines carry on a task; blank or unindented lines end it', async () => {
  const list = parseTasks('# T\n## A\n- [ ] First line\n      second line\n      third line\n\nProse paragraph.\n- [ ] Next\n\n  indented after blank\n')
  const tasks = list.groups[0]?.tasks ?? []
  expect(tasks.map(t => t.text)).toEqual(['First line second line third line', 'Next'])
})

test('a numbered item with an indented sub bullet is one todo task', async () => {
  const list = parseTasks('## Build, next\n\nIn this order.\n\n1. **Licence leftovers** (note).\n   - A sub bullet\n     carried on.\n')
  const tasks = list.groups[0]?.tasks ?? []
  expect(tasks).toHaveLength(1)
  expect(tasks[0]?.state).toBe('todo')
  expect(tasks[0]?.text).toContain('A sub bullet')
  expect(tasks[0]?.text).toContain('carried on.')
  expect(tasks.some(t => t.text.includes('In this order.'))).toBe(false)
})

test('a nested checkbox under a task is its own done task', async () => {
  const list = parseTasks('## A\n- [ ] Parent\n  - [x] sub\n')
  expect(list.groups[0]?.tasks.map(t => [t.text, t.state])).toEqual([['Parent', 'todo'], ['sub', 'done']])
})

test('inline splits bold, code and links into runs', async () => {
  expect(inline('**You.** Run `make` then [the docs](https://x.test) now')).toEqual([
    { text: 'You.', kind: 'bold' },
    { text: ' Run ', kind: 'plain' },
    { text: 'make', kind: 'code' },
    { text: ' then the docs now', kind: 'plain' },
  ])
  expect(inline('no markup here')).toEqual([{ text: 'no markup here', kind: 'plain' }])
})

test('the pane shows bold and code without their markers', async ($, on) => {
  on('fs.read', async () => ({ value: '# T\n## A\n- [ ] **You.** Run `make`\n' }) as never)
  await $.command.run({ command: 'todo', args: '' } as never)
  const ui = await $.ui.mount({ plugin: 'task-pane', surface: 'terminal', component: 'Pane', requestId: 'task-pane', props: { title: 'Tasks', isFocused: false, bodyColumns: 40, placement: 'dock' } as never })
  expect(await ui.find({ type: 'Text', text: /You\./ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /make/ })).toBeDefined()
  expect(await ui.findAll({ type: 'Text', text: /\*\*|`/ })).toHaveLength(0)
  await ui.unmount()
})
