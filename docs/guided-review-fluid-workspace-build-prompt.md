# Build prompt: the guided-review workspace

Paste everything below the line into a fresh Claude Code session started in `/Users/basit/Work/basitanwer/code/claude-skills`.

---

Rebuild the frame of the guided-review review page as one fluid workspace. The design is settled; your job is to build it in four steps, stopping after each.

## Read first

1. `docs/guided-review-fluid-workspace-design.md`: the plan. Its Terms, Locked decisions, Routine choices, Build steps, "Choices made while writing this plan" and Risks are the specification. Use its words (Guide, Guide pane, Code pane, tree panel, path bar, top bar, pick, trail) in code, comments and anything you write to me.
2. `HANDOFF.md`, sections "How to work here" and "What to avoid". They hold the sandbox recipe, the rule about the built bundle, and the rule about my live review.
3. The code you will change, all under `guided-review/app/web/src`: `screens/Review.tsx` (the frame, the tabs, the Files changed tab, the section panel, the Conversation, Spec & plan), `store.ts` (route, `setTab`, `applyRoute`, `reload`), `focus.ts` (every jump and every piece of scroll handling), `components/visual.tsx` and `graph.ts` (the diagram), `components/common.tsx` (`BackBar`, `TopBar`), `util.ts` (`Route`, `parseHash`, `routeHash`), `styles.css`.

## What is being built, in one paragraph

Today the page draws one of five tabs at a time, and every jump to code swaps the tab. Replace that with a workspace that fills the window: a slim top bar; under it a Guide pane on the left (Walkthrough, Visualize, Conversation or Spec & plan, switched by the row that holds the tabs today), a Code pane in the middle (the diff), and the tree panel on the far right (shown or hidden). Each pane scrolls by itself. Picking something in the Guide narrows the Code pane to that thing's code and the Guide does not move. A Guide that is not showing keeps its scroll position, open parts and pick. Picks and Guide changes are steps in the browser's history. The look stays: keep the existing components, class names where they still fit, colours and spacing. This is a change of frame, not a restyle.

## Limits

- Page only. Do not change `app/server`, `scripts/gr.mjs`, `shared/types.ts` data shapes, or anything stored. If you find you need to, stop and tell me why.
- Keep every `data-gr-*` hook that still has something to point at, and keep `ui:action` (`gr focus`, `gr tour`) working: the session and the browser checks find the page through them. List any hook you rename or remove.
- Keep old addresses working (`tab=visual|conversation|spec|files|commits`, `w`, `commit`, `focus`).
- No new dependencies.
- Not in this build: an Ask box in the Guide pane; touch gestures; making the server reachable from a phone; the two known key defects (line "+" by keyboard, `c` while a checkbox has focus); any change to what a walkthrough or a diagram says.

## Step 0: the branch (ask me before doing it)

The plan says to merge `guided-review-tree-icons` into `main` first and build on a new branch `guided-review-workspace` from `main`. The branch's last commit is not pushed. Do not merge or push by yourself: tell me the exact commands you propose (push, then a pull request or a plain merge) and wait for my word. Then create `guided-review-workspace` from `main`.

## The four steps

Stop after each step. Do not start the next one, and do not commit, until I say so.

**Step 1. The frame, with Visualize beside its code.**
- The workspace fills the window (no page scroll). Top bar: title cut short with the full title on hover, Open / Approved state, presence chip, the Review menu, the comments menu, theme. The comparison refs with their copy button, the commits, the effort line and the diff totals open from the top bar on click. The requests strip stays under the top bar.
- Guide pane and Code pane with a draggable divider; either can take the full width; the Guide pane can be closed. The tabs row sits on top of the Guide pane and switches the Guide (for this step it may still list the Guides in today's order and keep Commits).
- Guides are kept alive when not shown. Check in the browser that scroll position, open folders and the picked box survive a switch away and back; if hiding loses the scroll position, save it and put it back.
- Move scrolling from the window to the Code pane's own scroller everywhere `focus.ts`, `Review.tsx` and the components assume the page scrolls (about 32 call sites, 6 sticky rules, `--strip-h`). Arriving at a line, flashing a range, following the file at the top, sticky file heads and the tree's "here" mark must all still work.
- A diagram box is a pick: the Code pane shows its file and flashes its lines; the diagram does not move; the box stays outlined. The diagram lays itself out to the Guide pane's width and waits for a divider drag to settle before redrawing.
- The other Guides work inside the Guide pane as they do today; their jumps land in the Code pane without switching Guide.
- For this step the Code pane is today's Files changed tab as a whole, its tree column on its left included (Guide | Tree | Code). Step 2 moves the tree out to the far right.
- Done when: on a review with a diagram, I can click five boxes in a row and the diagram never moves or redraws; switching to the Conversation and back leaves the diagram where it was; nothing scrolls the whole page; `gr focus` on a line still arrives and flashes.

**Step 2. Tree, path bar, narrowing, trail.**
- The tree panel on the far right with show, hide and pin; it marks the file being read and the files of the pick. Under about 1500px it folds while a Guide is open unless pinned.
- The path bar on top of the Code pane: the folder path of the file under your eyes, in its section's colour; a click on a folder opens the tree there.
- Narrowing: a pick shows only its code, with a chip saying what is shown and "Show all files". With a Guide open and nothing picked, the Code pane lists the changed files (name, counts, viewed tick). A click in the tree clears the narrowing and scrolls to that file. The narrowing rules per kind of pick are in the plan.
- The trail: each pick and Guide change is a history step (never the same pick twice in a row, never a scroll or a drag). Back and Forward restore both panes. The address carries `guide` and `pick`. Remove nothing yet.
- The hover card drops its code excerpt while the Code pane is showing.
- Done when: Back after three picks returns through them in order; a copied address opens the same Guide, pick and file in a new window; with the tree hidden I can still read where the file lives and open the tree at its folder; a file already drawn is not highlighted again when a pick returns to it.

**Step 3. The other Guides.**
- The Walkthrough as its own Guide and first in the row: summary, effort line and fact check on top; sections as rows; picking a section opens it in place and closes the previous one; "Reviewed, next" opens the next unreviewed row; the Code pane narrows to the section's files. The walkthrough's box leaves the Conversation.
- Conversation and Spec & plan: every jump (comment link, question, plan row, fact-check chip) is a pick.
- Reopen a review where it was left (Guide, pick, widths) from local storage, with the fallbacks in the plan. A new review opens on the Walkthrough when there is one, else with the Guide pane closed.
- A starting width per Guide, remembered per Guide once dragged. Split diff when the Code pane is 900px or wider, unified below.
- Keys: move between panes, next and previous pick, `t` for the tree, `Esc` to clear the pick. The letters in the plan are proposals; change one if it clashes and tell me.
- Done when: I can go through a whole walkthrough with "Reviewed, next" without the list leaving view; closing the browser and reopening the review puts me back on the same pick.

**Step 4. Small windows, then removal.**
- Under about 1100px: stack (Guide on top, Code pane below, divider up and down, either can take the whole height), diff unified, tree over everything from the path bar. Under about 760px: the Code pane is a sheet that rises after a pick. The hover card keeps its code excerpt when the Code pane is folded away.
- Remove what is replaced: the Back pill and `returnTo`, the Commits tab, the section panel with `forTree` / `canSplit` / `SPLIT_BESIDE_SECTION` and its CSS, `.pr-body.wide`.
- Update `guided-review/SKILL.md`, `guided-review/references/cli.md` (the routes paragraph) and `guided-review/references/feature-matrix.md` to describe the workspace. Update `HANDOFF.md`.
- Done when: at 900px wide (the browser on half my screen) a pick shows its code under the diagram and both keep their place; at 390px the page is usable; no dead code from the old frame is left.

## How to work

- **Sandbox, never my live review.** Use the recipe in `HANDOFF.md`: `demo.sh` with its own `GUIDED_REVIEW_DEMO_HOME` and `GUIDED_REVIEW_PORT`, and a build of the page into a scratch folder served with `GUIDED_REVIEW_STATIC`. Do not write to the server on port 8791 (no comments, ticks, Ask, Review menu); looking is fine. Do not run `gr stop --force` on it without telling me.
- **Do not rebuild `app/web/dist`** until the end of a step, and ask first: my live server serves it.
- **Check in a real browser** after every step: 1800, 1440, 1100, 900 and 390px wide, dark and light, with the chrome-devtools tools (`emulate` for widths). The integration tests do not cover the page; `npm test` passing says nothing about this work. Still run `npx tsc --noEmit` and `npm test` (from `guided-review/app`) to show nothing else broke.
- **Independent review after every step.** When you think a step is done, start one read-only reviewer who did not write it, give it the plan and the sandbox address (not your summary), and have it try to lose its place: switch Guides, pick, go Back, resize, let a request finish while reading. Fix what it finds before you report to me.
- **Report after each step:** what changed (files, rough size), what the reviewer found and what you fixed, what you did not do, any hook you renamed, anything in the plan you could not build as written and what you did instead. Then wait.
- If something in the plan turns out wrong once you are in the code, say so and propose the change; do not quietly build something else.
