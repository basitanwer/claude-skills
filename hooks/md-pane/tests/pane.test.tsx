import { expect, mock, test } from 'claude-code/testing'

import { parseSpans } from '../hooks/spans'
import { RICH } from './rich'

const SPANS = JSON.stringify({
  lines: [[{ text: 'Release notes', fg: 'cyan', bold: true }], [], [{ text: 'Plain ' }, { text: 'code', fg: 'yellow' }]],
})

const PANE = { plugin: 'md-pane', component: 'Pane', requestId: 'md-pane' } as const
const props = (bodyColumns: number) => ({ title: 'Markdown', isFocused: false, bodyColumns, placement: 'dock' }) as never

test('reads mdp --spans output and drops what is not a span', async () => {
  expect(parseSpans('not json')).toBeUndefined()
  expect(parseSpans('{"other":1}')).toBeUndefined()
  const lines = parseSpans('{"lines":[[{"text":"a","bold":true},{"text":""},7],"x"]}')
  expect(lines).toEqual([[{ text: 'a', bold: true }], []])
})

test('/md <path> draws mdp’s lines at the pane’s width', async ($, on) => {
  const argvs: string[][] = []
  on('fs.read', async () => ({ value: '# Release notes' }) as never)
  on('process.run', async (_$, e) => {
    argvs.push([...e.argv])
    return { value: { exitCode: 0, stdout: SPANS, stderr: '' } } as never
  })
  await $.command.run({ command: 'md', args: 'docs/notes.md' } as never)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface, props: props(48) })
    expect(await ui.find({ type: 'Text', text: /Release notes/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /code/ })).toBeDefined()
    await ui.unmount()
  }
  expect(argvs[0]).toEqual(['mdp', '--spans', '--width', '48', 'docs/notes.md'])
})

test('an mdp that fails is said in the pane', async ($, on) => {
  on('fs.read', async () => ({ value: '# x' }) as never)
  on('process.run', async () => ({ value: { exitCode: 2, stdout: '', stderr: 'mdp: bad flag' } }) as never)
  await $.command.run({ command: 'md', args: 'a.md' } as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: props(40) })
  expect(await ui.find({ type: 'Text', text: /could not render a\.md \(exit 2\)/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /bad flag/ })).toBeDefined()
  await ui.unmount()
})

test('/md alone follows the Markdown file Claude writes; a pinned file stays', async ($, on) => {
  on('fs.read', async () => ({ value: '# x' }) as never)
  on('process.run', async (_$, e) => {
    const name = e.argv[e.argv.length - 1] ?? ''
    return { value: { exitCode: 0, stdout: JSON.stringify({ lines: [[{ text: `doc ${name}` }]] }), stderr: '' } } as never
  })
  on('tool.call', async () => ({ result: { text: 'ok' } }) as never)
  const write = (file_path: string) => $.tool.call({ tool: 'Write', file_path, content: '# y' } as never)

  await $.command.run({ command: 'md', args: '' } as never)
  await write('plans/next.md')
  let ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: props(40) })
  expect(await ui.find({ type: 'Text', text: /doc plans\/next\.md/ })).toBeDefined()
  await ui.unmount()

  await $.command.run({ command: 'md', args: 'README.md' } as never)
  await write('plans/other.md')
  ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: props(40) })
  expect(await ui.find({ type: 'Text', text: /doc README\.md/ })).toBeDefined()
  await ui.unmount()
})

test('the file is not re-rendered while it stands still', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', async (_$, e) => ({ cwd: e.cwd }) as never)
  on('command.register', async () => ({ value: undefined }) as never)
  on('ui.open', async () => ({ value: { isPlaced: true } }) as never)
  on('fs.read', async () => ({ value: '# same' }) as never)
  let writes = 0
  on('state.set', async (_$, e, next) => {
    if (e.key === 'stamp') writes++
    return next(e)
  })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true } as never)
  await $.command.run({ command: 'md', args: 'a.md' } as never)
  const shown = writes
  await clock.advance(10000)
  expect(writes).toBe(shown)
})

test('real mdp output (a table, code, lists) draws on every surface', async ($, on) => {
  on('fs.read', async () => ({ value: '# rich' }) as never)
  on('process.run', async () => ({ value: { exitCode: 0, stdout: RICH, stderr: '' } }) as never)
  await $.command.run({ command: 'md', args: 'rich.md' } as never)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface, props: props(60) })
    expect(await ui.find({ type: 'Text', text: /could not render/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /\u2500/ })).toBeDefined()
    await ui.unmount()
  }
})
