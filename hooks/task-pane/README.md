# task-pane

A Claude Code mod: a side pane that shows one session's task list, grouped by heading, and
keeps it current as the file changes.

## The task file

Plain Markdown. A `# Title`, `##` groups, and one line per task:

```markdown
# Feature 1

## Build
- [x] Plan the work
- [~] Lay out the section
- [ ] Check it on a phone
- [!] Waiting on the copy
```

`[ ]` to do, `[~]` in progress, `[x]` done, `[!]` waiting. An unindented `1.` line with no box
is to do too, for lists that delete a line once it is done. Indented lines under a task carry on
its text, so a task can wrap over several lines. `**bold**`, `` `code` `` and links are drawn,
not shown raw. Everything else in the file is ignored, so notes and comments can sit beside
the tasks.

## Which file a session shows

Each session shows its own file, so several agents can each keep their own list.

- `/todo <path>` points this session at a file, anywhere in the project, and opens the pane.
- `/todo` opens the pane on the session's current file.
- Until a file is chosen, a session follows the first file it writes that is named `TASKS.md`
  or ends in `.tasks.md`.
- With neither, it shows `TASKS.md` in the working directory.

The pane re-reads the file after every tool call and every 3 seconds, so edits from an editor
or another session show up too. Subagents have no pane of their own; point a session at their
file with `/todo <path>`.

## Install

Load it from this folder, for one session:

```bash
claude --plugin-dir ~/claude-skills/hooks/task-pane
```

or for every session, in the `env` block of `~/.claude/settings.json`:

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "~/claude-skills/hooks/task-pane" } }
```

## Developing

```bash
claude plugin validate hooks/task-pane
claude plugin test hooks/task-pane
```

The engine writes the API's types to `.claude-plugin/types/` when it loads the mod; that
folder is not committed.
