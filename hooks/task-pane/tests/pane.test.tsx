import { expect, test } from 'claude-code/testing'

import { parseTasks } from '../hooks/parse'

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

test('the pane draws grouped tasks with a count', async ($, on) => {
  on('fs.read', async () => ({ value: SAMPLE }) as never)
  await $.command.run({ command: 'tasks', args: '' } as never)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'task-pane', surface, component: 'Pane', requestId: 'task-pane', props: { title: 'Tasks', isFocused: false, bodyColumns: 40, placement: 'dock' } as never })
    expect(await ui.find({ type: 'Text', text: /1 of 4 done/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Features/ })).toBeDefined()
    await ui.unmount()
  }
})

test('/tasks <path> points this session at its own file', async ($, on) => {
  on('fs.read', async (_$, e) => ({ value: e.path.endsWith('b.tasks.md') ? '# Agent B\n## Steps\n- [x] One\n' : SAMPLE }) as never)
  await $.command.run({ command: 'tasks', args: 'docs/deep/b.tasks.md' } as never)
  const ui = await $.ui.mount({ plugin: 'task-pane', surface: 'terminal', component: 'Pane', requestId: 'task-pane', props: { title: 'Tasks', isFocused: false, bodyColumns: 40, placement: 'dock' } as never })
  expect(await ui.find({ type: 'Text', text: /Agent B/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /1 of 1 done/ })).toBeDefined()
  await ui.unmount()
})
