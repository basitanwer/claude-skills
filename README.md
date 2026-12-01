# Claude Code skills

Skills and mods for [Claude Code](https://claude.com/claude-code). Each top-level folder is one skill; `hooks/` holds mods (function hooks).

| Mod | What it does |
|---|---|
| [hooks/task-pane](hooks/task-pane/) | A side pane showing the session's own task list (a Markdown file), grouped by heading, kept current as it changes. `/todo <path>` picks the file. |
| [hooks/md-pane](hooks/md-pane/) | A side pane that reads a Markdown file rendered by [mdp](https://github.com/basitanwer/mdp), redrawn as it changes. `/md <path>` opens one; `/md` follows the files Claude writes. |

| Skill | What it does |
|---|---|
| [guided-review](guided-review/) | Opens a local review page for any commit, range, branch or working tree. The Claude Code session writes the walkthrough, comments beside the code, answers questions asked in the page, and applies feedback on request. |

## Install

Link a skill into your skills folder, then start a new Claude Code session:

```bash
git clone https://github.com/basitanwer/claude-skills ~/claude-skills
ln -s ~/claude-skills/guided-review ~/.claude/skills/guided-review
~/.claude/skills/guided-review/scripts/gr doctor
```

`guided-review` needs Node 20 or newer and git. Its web UI ships built (`app/web/dist`), so there is nothing to install; `scripts/install.sh --rebuild` rebuilds it after changing `app/web`.

## License

[MIT](LICENSE). `guided-review` includes two small files and a data model derived from [Limn](https://github.com/glebmish/limn) (MIT); see `guided-review/app/NOTICE.md`.
