// A span of one rendered line, as `mdp --spans` prints it. Colors are Ink's
// names (`cyan`, `gray`, `redBright`) or `#rrggbb`.
export type Span = {
  text: string
  fg?: string
  bg?: string
  bold?: boolean
  dim?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  inverse?: boolean
}
export type Line = Span[]

// pinned: /md <path> chose the file. follow: /md alone, so the pane moves to
// each Markdown file the session writes. none: not opened yet.
export type Mode = 'none' | 'pinned' | 'follow'

declare module 'claude-code' {
  interface PluginState {
    // file: the file shown ('' before there is one). stamp: a hash of its
    // text, 'missing' when it cannot be read; a change redraws the pane.
    'md-pane': { file: string; mode: Mode; stamp: string }
  }
}
