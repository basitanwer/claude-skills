import type { Line, Span } from '../types'

// The output of `mdp --spans`: {"lines": [[span, ...], ...]}. Anything else
// is undefined, so the pane says mdp gave it nothing it can draw.
export function parseSpans(stdout: string): Line[] | undefined {
  let data: unknown
  try {
    data = JSON.parse(stdout)
  } catch {
    return undefined
  }
  const lines = (data as { lines?: unknown })?.lines
  if (!Array.isArray(lines)) return undefined
  return lines.map(line => (Array.isArray(line) ? line.filter(isSpan) : []))
}

const isSpan = (span: unknown): span is Span =>
  typeof span === 'object' && span !== null && typeof (span as Span).text === 'string' && (span as Span).text !== ''

// FNV-1a: enough to tell that a file's text changed.
export function stamp(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${text.length}:${(hash >>> 0).toString(16)}`
}

export const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path)
