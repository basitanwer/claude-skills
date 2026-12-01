import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mode } from '../types'
import { isMarkdown, parseSpans, stamp } from './spans'

const PANE = 'md-pane'

// Per session: each session shows its own file.
const file = atom({ plugin: 'md-pane', key: 'file' } as const, '')
const mode = atom({ plugin: 'md-pane', key: 'mode' } as const, 'none' as Mode)
const fileStamp = atom({ plugin: 'md-pane', key: 'stamp' } as const, '')

// Re-reads this session's file; the pane redraws only when its text changed.
async function refresh($: EngineInterface) {
  const path = await read($, file)
  if (path === '') return
  let next: string
  try {
    next = stamp(await $.fs.read(path))
  } catch {
    next = 'missing'
  }
  if (next !== (await read($, fileStamp))) await update($, fileStamp, () => next)
}

async function show($: EngineInterface, path: string) {
  await update($, file, () => path)
  await refresh($)
}

const fileName = (path: string) => path.split('/').pop() ?? path

export const register: Register = (on, options) => {
  const binary = typeof options?.binary === 'string' && options.binary !== '' ? options.binary : 'mdp'

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'md',
      description: 'Read a Markdown file in a side pane, rendered by mdp (/md alone follows the files Claude writes)',
      argumentHint: '[path]',
    })
    // Editors and other sessions change the file too, so look every few seconds.
    $.clock.every(2000, () => void refresh($).catch(() => undefined))
    return next(e)
  })

  on('command.run', { command: 'md' }, async ($, e) => {
    const path = e.args.trim()
    if (path !== '') {
      await update($, mode, () => 'pinned')
      await show($, path).catch(() => undefined)
    } else {
      await update($, mode, () => 'follow')
      await refresh($).catch(() => undefined)
    }
    await $.ui.open({ id: PANE, title: 'Markdown' }).catch(() => undefined)
    const shown = await read($, file)
    if (path !== '') return { text: `Markdown pane: ${shown}` }
    return { text: `Markdown pane: following the Markdown files Claude writes${shown === '' ? '' : `, now ${shown}`}` }
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    // Until a file is pinned, the pane moves to the last Markdown file written.
    const path = (e as { file_path?: unknown }).file_path
    const isWrite = e.tool === 'Write' || e.tool === 'Edit'
    if (isWrite && typeof path === 'string' && isMarkdown(path) && (await read($, mode)) !== 'pinned') {
      if (path !== (await read($, file))) await show($, path).catch(() => undefined)
    }
    await refresh($).catch(() => undefined)
    return ran
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const path = await read($, file)
    const current = await read($, fileStamp)
    const note = (...lines: string[]) => (
      <Box flexDirection="column">
        {lines.map(line => (
          <Text dimColor>{line}</Text>
        ))}
      </Box>
    )

    if (path === '') return note('No Markdown file yet.', '/md <path> opens one; /md alone follows the files Claude writes.')
    if (current === 'missing') return note(`No file at ${path}.`)

    const width = Math.max(20, e.props.bodyColumns)
    let run: { exitCode: number; stdout: string; stderr: string }
    try {
      run = await $.process.run([binary, '--spans', '--width', String(width), path], { timeoutMs: 10000 })
    } catch (err) {
      return note(`Could not run ${binary}: ${String(err)}`, 'Set the binary option to an mdp that has --spans.')
    }
    const lines = run.exitCode === 0 ? parseSpans(run.stdout) : undefined
    if (lines === undefined)
      return note(
        `${binary} could not render ${fileName(path)}${run.exitCode === 0 ? '' : ` (exit ${run.exitCode})`}.`,
        run.stderr.trim() || 'Its output was not --spans JSON: it may be an mdp from before --spans.',
      )

    return (
      <Box flexDirection="column">
        <Text dimColor wrap="truncate-end">
          {path}
        </Text>
        <Text> </Text>
        {lines.map(line => (
          // mdp already wrapped each line to the width; an empty one keeps its row.
          <Text wrap="truncate-end">
            {line.length === 0
              ? ' '
              : line.map(span => (
                  <Text
                    color={span.fg}
                    backgroundColor={span.bg}
                    bold={span.bold}
                    dimColor={span.dim}
                    italic={span.italic}
                    underline={span.underline}
                    strikethrough={span.strikethrough}
                    inverse={span.inverse}
                  >
                    {span.text}
                  </Text>
                ))}
          </Text>
        ))}
      </Box>
    )
  })
}
