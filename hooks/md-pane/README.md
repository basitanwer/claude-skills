# md-pane

A Claude Code mod: a side pane that reads a Markdown file rendered by
[mdp](https://github.com/basitanwer/mdp), and draws it again whenever the file changes.

A pane cannot run mdp's Reader pane (it has no terminal of its own), so the mod asks mdp
for its rendered lines, `mdp --spans --width <pane width> <file>`, and draws those, with
mdp's colours, bold, italics and underlines. Headings, lists, tables, code blocks and
Mermaid diagrams look as they do in mdp. Search, the outline, link-following and
selection are mdp's own keys and are not in the pane; the pane scrolls with the wheel,
and with the arrow and page keys when it has the focus.

## Use

- `/md <path>` opens that file in the pane and stays on it.
- `/md` opens the pane following the Markdown files Claude writes or edits: each `.md` or
  `.markdown` file written moves the pane to it.

The file is read again after every tool call and every 2 seconds, so edits from an editor
or another session show up too. A resized pane is drawn again at its new width. Each
session has its own file.

## Needs

An mdp with `--spans` (from its `main` branch after that mode landed). Build it with
`cargo build --release` in the mdp checkout. The mod runs `mdp` from `PATH`; to run another
one, set the `binary` option in `~/.claude/settings.json`:

```json
{ "pluginConfigs": { "md-pane": { "options": { "binary": "/path/to/mdp/target/release/mdp" } } } }
```

Images show as mdp's one-line placeholders. The pane draws the first 100,000 characters of
a document and says how much it left out.

## Install

For one session:

```bash
claude --plugin-dir ~/claude-skills/hooks/md-pane
```

or for every session, in the `env` block of `~/.claude/settings.json` (folders are
separated by `:`):

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "~/claude-skills/hooks/task-pane:~/claude-skills/hooks/md-pane" } }
```

## Developing

```bash
claude plugin validate hooks/md-pane
claude plugin test hooks/md-pane
```
