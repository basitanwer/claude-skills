# Handoff: guided-review, what is left to do

## Goal

Finish the agreed roadmap for the `guided-review` skill (a local code-review page driven by a Claude Code session). This file lists only what remains.

## Where things stand

- Repo: `/Users/basit/Work/basitanwer/code/claude-skills`, project in `guided-review/`.
- Branch `guided-review-tree-icons` at `cc0dc90` (pushed up to `30f21f3`), working tree clean apart from this file and `docs/` (both untracked). It is 15 commits ahead of `main` and its name no longer describes it (it holds ownership, guided mode, question follow-ups, fix links and more).
- The "Visualize this PR" feature was built on 2026-10-06, when the user moved it to the front, and is committed and pushed as `c1de55f`. See step 1 for what is still open on it.
- Two more features were built the same day and are committed and pushed at the user's request: resolving a Question thread (`d607d84`) and Markdown files read as formatted documents, with a side-by-side view (`402076f`, which also holds the rebuilt bundle). The review server on port 8791 was restarted afterwards with the user's go-ahead, so it runs this code.
- `~/.claude/skills/guided-review` is a symlink to this checkout, so the installed skill runs whatever is checked out here.
- **Review effort levels** were built on 2026-10-07 and committed on 2026-10-08 as `6ea4175`, with the rebuilt page bundle, at the user's request. Pushed, with the argument hint for `/guided-review` (`30f21f3`).
- Tests: `cd guided-review/app && npm test` → 107 pass, about 240 s. Type-check: `npx tsc --noEmit`. Build the page: `npm run build` (the bundle in `app/web/dist` is committed).

## Next steps, in order

1. **"Visualize this PR": get the user's verdict on its design choices** (built, reviewed, committed and pushed at the user's request). What it is: a Visualize tab with a "Visualize this PR" button; the button makes a `visualize` request; the session answers with `gr visualize --file visual.json --request ID` (boxes and connections as data, schema in `guided-review/references/visual-schema.md`); the server checks every path and line against git and works out each box's status from the diff (`reconcileVisual` in `app/server/review.mjs`); the page lays the boxes out itself (`app/web/src/graph.ts`) and draws them as SVG (`app/web/src/components/visual.tsx`).
   - Done: server, CLI, page, docs (`SKILL.md`, `cli.md`, `feature-matrix.md` row A16), tests, and the two independent reviews with their findings fixed.
   - Choices the user has not confirmed: several diagrams per drawing (up to six, each architecture, flow or calls) instead of one; kept apart from the walkthrough; drawn only on request, never when a review opens; the button's label says "PR" even for a working-tree review.
   - Left as they are, on purpose: "connection added / removed" on an edge is the session's claim, which git cannot check (the legend says so) and which differs from a plain edge by colour and thickness only; many arrows into one small box crowd together; a jump shows at most 400 lines of a box's range.
   - Not done: the walkthrough's small per-section `diagram` strip is unchanged and separate; a real `/guided-review` session has not yet answered a `visualize` request (the session's part was played by hand with `gr`).
2. **Resolve a conversation, and Markdown as a document: nothing owed, kept here for what was left open** (built, reviewed, committed, pushed, live).
   - Resolve: "Resolve conversation" on a Question thread folds it to one line; "Show resolved", "Unresolve conversation"; a follow-up reopens it. Server: `askResolve` in `app/server/main.mjs`, `resolvedAsks` in the review state. Page: `AskThread` in `components/comments.tsx`. Test in `asks.test.mjs`.
   - Markdown: `components/mdfile.tsx`. Every `.md` / `.markdown` file in Files changed, and every document in Spec & plan, has "Rendered | Source", rendered by default. Comments stay comments on source lines (a block knows the lines it was written on). With the diff view split, a changed file is shown before and after, side by side. Page only; no server change.
   - Left as they are: the Conversation tab does not show that a question is resolved; a thread on a list item that has nested items shows under those; in one column a removed line inside a paragraph is shown above the paragraph, not at its place in it; a `.mdx` file and a deleted file in a since-view stay source only; a jump to exact lines (a fix chip, a diagram box with a range) switches the file to Source.
   - Every piece of Markdown on the page (narration, comments) now goes through the same safe link and image handling: an image is never fetched, and only an http(s) or mailto link is a link. Before, narration could load an image.
3. **Keyboard review** (not started). Next/previous file and comment; comment on a line without the mouse.
   - Known defects to fix as part of it: the line "+" button is `display: none` until hover, so it is unreachable by keyboard (`.add-line` in `app/web/src/styles.css`); the `c` shortcut is swallowed whenever any `INPUT` has focus, checkboxes included (key handler near the end of `app/web/src/screens/Review.tsx`).
   - Page-only work. No server change expected.
4. **Merge the branch to `main`** (ask the user first; consider renaming the branch or opening a PR).
5. **Export to a GitHub PR** (not started). Do not start before the user answers:
   - one-way (post the review out) or two-way (also pull PR comments in)?
   - create the PR, or attach to an existing one?
   - how do threads map to GitHub review comments?
6. **Review effort levels** (built on 2026-10-07 from `docs/review-effort-levels-design.md`, reviewed by two independent reviewers with their findings fixed; committed as `6ea4175`). What it is: `gr review --effort read | check | bugs`, stored with the review (`check` by default), raised or lowered with `--resume --effort` or `gr effort LEVEL`; a walkthrough request carries the level and says who does the pass; `read` and `check` go to a Sonnet subagent that stores its own result (`gr annotate --model … --owner …`), `bugs` is the session's; the fact check is a list of rows checked against git (`reconcileFactCheck` in `app/server/review.mjs`, stored by `storeFacts` in `main.mjs`), and the server writes the note beside the code for each "made false by this change" row; bug findings are `gr comment --finding bug`, the hunt is recorded with `gr effort --done bugs`; the page shows level, parts and models in the header of every tab, the Fact check list in the walkthrough, and "found at …, an earlier state" on findings. The session's instructions are in `SKILL.md` ("Effort levels") and `references/effort-levels.md` (with the brief for the subagent).
   - If a server from before this work is still running somewhere, it needs a restart (`gr stop --force`); against it `gr` opens reviews without a level and says so.
   - Verified once by hand, outside the tests: a subagent started on Sonnet, given only the brief from `references/effort-levels.md`, did a `check` pass on a sandbox review. Its `gr annotate --request … --owner …` was accepted, it passed `--model "Sonnet 5.5"`, found both false statements planted in a README (one in each group), posted no comments of its own and left the repository untouched. Its shell had this session's `CLAUDE_CODE_SESSION_ID`, so a subagent's calls arrive under the session's id even without `--owner`; the brief passes it anyway.
   - Not verified: a real `/guided-review` session deciding by itself, from `SKILL.md`, to start that subagent and to keep its own hands off the diff. Run one `--effort check` review end to end and watch for that.
   - Choices the user has not confirmed (the design left them open or did not cover them): the fact check is stored apart from the walkthrough (`state.factCheck`), so a later walkthrough at a lower level leaves it; the server writes the fact check's notes from its rows, the subagent does not post them; a review from before effort levels gets `check` when it is resumed, so resuming one asks for a fact check on Sonnet; `planMap` and `questions` are allowed from `check` up, not at `read`; the level is advisory for what a walkthrough contains (the server does not strip `questions` from a `read` walkthrough).
   - Left as they are: a "stands in" chip for a spec or plan opens the document, not the line, and sets no Back pill; a statement in a file outside the diff cannot be opened from the page (it is text); the model shown is whatever the session passed as `--model`.
   - Open threads from the design, untouched: several hunters for large changes; a fourth level.

7. **Feedback from the user's first real `--effort` review (2026-10-08): built, committed as `cc0dc90` with the rebuilt bundle, and live** (the server on port 8791 was restarted at the user's request; its tab and its session's listener reconnected). Not pushed.
   - Walkthrough "just too much text": `references/walkthrough-schema.md` "Writing a good one" now asks for a two- or three-sentence summary and three to six plain bullets per section; `reconcile` returns `advice` for a summary over 450 characters, a narration over 700 or a file note over 300, which `gr annotate` prints as "too long: …" (nothing is cut). The brief in `effort-levels.md` and `SKILL.md` say to shorten and store again.
   - Visualize: no sideways scroll bar (`layout` in `graph.ts` takes `maxWidth`: a layer wider than the page is broken into rows and boxes are held within the width; what is still wider is drawn smaller); pointing at a box opens a card beside it (`NodeCard` in `components/visual.tsx`) with the full text, a new `note` per box (`VisualNode.note`, up to 500 characters), its connections and its code from the diff; the strip under the diagram is gone; a box's second line wraps to two lines. The highlight no longer sticks after coming back from the code: the picked box is only outlined, and that goes when the pointer leaves it. `references/visual-schema.md` "Drawing a good one" is rewritten: each view answers a question, lead with what changed, follow one real example, plain words, a note on every box.
   - Still to do: push (ask first). Walkthroughs and diagrams stored before this were written under the old rules: they change only when asked for again. The user has not yet said whether the new diagrams explain the change better: that part is a guess at what "doesn't make me understand" needs.

## Decisions waiting on the user

- Should a second press of "Send again" go to any listener? Today it returns the request to the session that had it if that session is listening, so it cannot rescue the reviewer from a session that is connected but hung.
- Should the diff go unified at 1280px when the section panel is open (constant `SPLIT_BESIDE_SECTION` in `Review.tsx`, currently 1200)?
- Any local program can still create a request on the review server (no token on loopback). Close it, or accept it for a local tool?
- Two things the Visualize review found that are older than that feature: the server accepts a request body of any size, and `gr artifact add` hands a path to the file system without checking that git has it (a link out of the repository would be read). Fix them, or accept them for a local tool?

## Known minor issues, left on purpose

- A second "Reviewed, next" within 500 ms of arriving at a section is ignored (double-click guard).
- On the last section, keyboard focus drops to the page when the "Reviewed, next" button is replaced by text.
- A fix chip's long changed range outside the diff's visible hunks flashes only partly. (A jump from a diagram's box now fetches and flashes its whole range: `revealLine` takes an `end`, used by `focusLines` in `focus.ts`. `focusChanged` could use the same.)
- Two tabs ticking sections at the same moment can overwrite each other's list.
- Back from a single-commit view lands in "all changes".
- A failed or cancelled question asked from the Conversation box (no anchor) has no "Ask again".
- The 30-minute Monitor limit is Claude Code's; the listener must be re-armed when it expires.

## How to work here (what worked)

- **Parallel features:** one agent per feature with `isolation: "worktree"`, strict file lanes, tests in new files, the built bundle left out of their commits; then cherry-pick the commits onto the branch, rebuild once, run the suite. Worktrees start at `main`, so tell agents to fast-forward to the branch tip first.
- **Always get an independent review after building.** Every review so far found real defects that passing tests had missed (8, then 9, then 14). Use two read-only reviewers: one for server/CLI/tests, one for the page in a real browser.
- **Sandboxes:** `GUIDED_REVIEW_DEMO_HOME="${TMPDIR:-/tmp}/gr-sandbox-<name>" GUIDED_REVIEW_PORT=<88xx> GUIDED_REVIEW_NO_OPEN=1 GUIDED_REVIEW_DEMO_FAST=1 ./guided-review/scripts/demo.sh` gives a throwaway review. Every later `gr` call for it needs `GUIDED_REVIEW_HOME` and `GUIDED_REVIEW_PORT` set and must run inside the printed fixture repository.
- **Do not rebuild `app/web/dist` while a real review is open**: the live server serves it. Build the page elsewhere and point a sandbox server at it: `npx vite build --config web/vite.config.ts --outDir <scratch>/dist-dev --emptyOutDir` (from `guided-review/app`), then start the sandbox's `gr` with `GUIDED_REVIEW_STATIC=<scratch>/dist-dev` besides its own `GUIDED_REVIEW_HOME` and `GUIDED_REVIEW_PORT`. Rebuild the committed bundle once, at the end, with the user's go-ahead.
- **Browser checks:** chrome-devtools MCP tools; set widths with `emulate` (the window does not resize); screenshots inline only.

## What to avoid

- Do not test against the user's live review (port 8791, review #5) with anything that writes: no comments, ticks, Ask or Review menu. Looking is fine.
- Do not run `gr stop --force` on the live server without telling the user first; one server serves every review on the machine. A server-code change does need a restart to take effect, and the listener (`gr listen` in a Monitor) must be restarted after `scripts/gr.mjs` changes.
- Do not commit or push unless the user asks.
- Do not trust "all tests pass" for page code: the integration tests cover the server and the CLI only.
