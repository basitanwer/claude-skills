# Facts for the docs, from the code at `86cb8bf` (`guided-review/app/web/src`)

Read from the source; (seen) = also seen working in the browser.

## The address (`util.ts`: `Route`, `parseHash`, `routeHash`)

`#/review?session=<id>` or `#/review?repo=<abs>&base=<ref>&compare=<ref>[&fresh=1][&direct=1]`, then, in this order:

| Parameter | Values | Meaning |
|---|---|---|
| `guide` | `walkthrough`, `visual`, `conversation`, `spec`, `none` | The Guide on show. `none`: the Guide pane closed, said outright. (seen) |
| `pick` | URL-encoded JSON, one of the shapes below | The pick the Code pane follows (the most recent one). (seen) |
| `all` | `1` | Beside a Guide: all the files are on show, not only the pick's. Read only with a `guide`. (seen) |
| `w` | `1` | Hide whitespace-only changes. |
| `commit` | full SHA | Only this commit of the range. (seen) |
| `focus` | URL-encoded JSON target | A jump the session made (`gr focus`, a tour stop). Dropped by the next step. (seen) |

- `pick` shapes (`CodePick`): `{"box":["<diagram id>","<box id>"]}`, `{"section":"<id>"[,"file":"<path>"]}`,
  `{"dir":"<path>"}`, `{"file":"<path>"[,"side":"old"|"new"][,"line":N][,"end":N]}`.
  `focus` targets (`FocusTarget`): `{"kind":"diff","file":…,"side":"new"|"old","line":N}`, or a `file`, `section` or `summary` anchor.
- A plain address (none of `guide`, `pick`, `focus`) reopens the review where this browser left it; a browser that never opened it gets the Walkthrough when there is one, else the Guide pane closed. (seen)
- Old addresses still work: `tab=conversation|spec|visual` becomes that `guide`; `tab=files` becomes `guide=none`; `tab=commits` or `guide=commits` becomes `guide=none` with Details open. (seen)
- The address names only the pick the code follows. Each Guide's own pick is kept in `history.state.picks`
  (per step) and in `gr-left-<id>`, not in the address.
- Stale in the docs today: `references/cli.md:235` still lists `&tab=conversation|commits|spec|visual|files`
  (default `files`); `references/feature-matrix.md` A15 still describes the section panel and its arrows.

## Steps of the trail (`store.ts`: `move`, `How`)

- A step (`history.pushState`): a change of Guide, a new pick, a session jump. Never two equal steps in a row. A replace (no step): "Show all files", "Only <pick>", the same pick again, a later stop of a tour, a tree click, a commit view, opening a review.
- A tour is one step: its id is in `history.state.tour` and later stops rewrite that step. (seen)
- Back restores the Guide, each Guide's outline, the pick and its code; not a scroll made by hand. A
  session jump is the exception: Back returns the Code pane to the scroll position it left. (seen)

## `localStorage` (all best effort; a blocked store is ignored)

| Key | Holds | New since `cc0dc90` |
|---|---|---|
| `gr-left-<session id>` | JSON `{guide, pick, picks, all, wide, code, folded}`: the Guide, the pick the code follows, each Guide's own pick, all-files, Guide had the whole width or height, code had the whole height (stacked), folded tree folders | yes |
| `gr-guide-w` | JSON, percent of the workspace width per Guide, e.g. `{"conversation":51.4}` | yes |
| `gr-stack-h` | Percent of the height the Guide has when the panes are stacked (one number for all Guides) | yes |
| `gr-tree-open` | `1` or `0`: the tree panel shown or hidden, for all reviews | yes |
| `gr-tree-pin` | `1` when the tree is pinned as a column beside a Guide; absent otherwise | yes |
| `gr-tree-w` | Tree width in px (200 to 600, default 300) | no |
| `gr-diff-view`, `gr-files-view`, `gr-by-section`, `gr-hide-ws`, `gr-theme` | `split`/`unified`; `tree`/`list`; `1` = tree grouped by section; `1` = hide whitespace; the chosen theme | no |

`sessionStorage` `gr-token` is unchanged. `gr-panes-settled` and `gr-theme-set` are window events, not storage.

## Layout thresholds (window width unless said)

| Value | Where | What it does |
|---|---|---|
| 1900 | `TREE_BESIDE_GUIDE` (store.ts) | From here the tree keeps its own column beside a Guide; below, it folds unless pinned. (seen: column at 1920, folded at 1800) |
| 1500 | `TREE_RESERVED` (Review.tsx) | From here the Guide's share is reckoned of what the tree would leave, so showing the tree takes room from the code only. |
| 1100 | `STACK_BELOW` (store.ts) | Below: the panes stack (Guide on top), the divider drags up and down, the diff is unified under a Guide, no tree column and the pin is disabled. (seen) |
| 760 | `SHEET_BELOW` (store.ts) | Below: the code is a sheet that rises over the lower part of the Guide after a pick; no tree column at all. (seen) |
| 1000 / 600 | CSS media | The top bar drops its extra crumbs and presence text / becomes one line. |
| 900 / 1100; 700 / 900 (code column) | `FilesTab`, `FILES_STEPS` | Split or unified. Guide pane closed: split possible from a 900px window, the default from 1100. Beside a Guide (side by side only): possible from a 700px code column, the default from 900. |
| 520 / 760 / 1000 / 1200 (pane width) | `GUIDE_STEPS`, `CODE_STEPS` | Classes `lt520` … `lt1200` on the Guide pane, and (without 1000) on `.files-tab`. The Guide row shortens its names to icons at 720 and 480 (container query). |

Other numbers: a Guide starts at 40% of the width (Visualize 56%); neither pane goes under 320px (Guide) or 420px (code) side by side, 140px or 200px stacked; the stacked split starts at 50%.

## Keys (`Review()` in Review.tsx; `t` in `FilesTab`). None fires while typing in a field.

| Key | Does |
|---|---|
| `j` / `k` | Pick the next / previous thing in the Guide on show: a box in reading order, a section, a link to code. |
| `w` | Move the keys to the other pane (its scroller takes the focus); from nowhere, to the Guide. On a phone-width window it raises or lowers the sheet. |
| `t` | Show or hide the tree panel, with the filter focused. |
| `c` | Comment on the line under the pointer. |
| `Esc` | Closes what is open first: a composer, the tree over the code, a menu or card, the sheet. With nothing open it clears the Guide's pick; if this Guide has none but the code is narrowed to another's, it shows all files. |

## `data-gr` hooks against `cc0dc90`

Removed (their controls are gone): `back`, `section-prev`, `section-next`, `section-panel-close`; and the
value `commits` of `data-gr-tab`. None renamed. No file outside `web/src` refers to them.

Kept but changed: `data-gr-tab` is now on the Guide row's tabs (`walkthrough`, `visual`, `conversation`,
`spec`) and as `files` on the close button; `section-panel` / `data-gr-section-panel` is the open
section's body inside the Walkthrough; `sections-progress` exists only with the Guide pane closed;
`chat-focus` is unchanged.

Added, `data-gr="…"`: `workspace`, `top-bar`, `guide-row`, `guide-wide`, `guide-close`, `guide-back`,
`guide-to-code`, `code-wide`, `pane-divider`, `sheet-bar`, `sheet-handle`, `sheet-close`, `walkthrough`,
`sections-count`, `section-actions`, `section-aside`, `plan-section`, `path-bar`, `code-where`,
`narrowing`, `show-all`, `show-pick`, `show-list`, `file-list`, `tree-toggle`, `tree-pin`, `tree-close`,
`filter-note`, `filter-clear`, `details`, `details-pop`, `diff-totals`, `copy-sha`.

Added attributes: `data-gr-pane` (`guide`, `code`); `data-gr-scroll` and `data-gr-guide` (`code`, or a
Guide's name: each pane's own scroller); `data-gr-layout` (`side`, `stack`, `sheet`, on the workspace
while a Guide is open); `data-gr-tree` (`column`, `over`); `data-gr-pickable`; `data-gr-pick` (the
outlined box); `data-gr-picked` (the pick's row in the tree); `data-gr-open` and `data-gr-showing` (a
section open, and whether the code follows it); `data-gr-narrowing` and `data-gr-show` (`pick`, `all`,
`list`); `data-gr-path`, `data-gr-path-dir`, `data-gr-path-file`; `data-gr-list-file`;
`data-gr-details-commit`; `data-gr-copy-sha`.

## What replaced what

- **The five tabs** (Files changed, Conversation, Commits, Spec & plan, Visualize; one on show at a
  time): one workspace. Top bar, requests strip, then Guide pane, divider, Code pane, tree panel on the
  far right. The Guide row holds four Guides (Walkthrough, Visualize, Conversation, Spec & plan), a
  whole-width button and a close button; clicking the Guide on show again closes the pane. Guides stay
  mounted, so each keeps its scroll position and its pick. "Files changed" is the Code pane with the
  Guide pane closed (`guide=none`).
- **The Back pill**: the browser's Back and Forward (the trail). Beside it, the narrowing chip's "Show
  all files" and "Only <pick>" links. Nothing else was added in its place.
- **The Commits tab**: the Details popover in the top bar (comparison, commits, effort, size; each
  commit row shows only that commit, with a Copy SHA button) and the changes menu of the Code pane's
  toolbar ("All changes", "Since viewed", one commit).
- **The section panel**: the Walkthrough Guide. Sections are rows; a row is a pick that narrows the code
  to its files; the open section's body carries the narration, its files and an action row
  ("Reviewed, next", the Reviewed tick, Comment) pinned at the foot of the Guide pane. The panel's
  previous / next arrows and its close button are gone. A section linked from another Guide is a pick in
  that Guide and does not switch to the Walkthrough.

## Limits a doc should not promise away (measured, see `final-verification.md`)

Phone width with the sheet up: the Walkthrough's action row is not pinned. A copied address of a Conversation link opens the right Guide and code but does not outline the link. Chrome counts at most 50 history entries.
