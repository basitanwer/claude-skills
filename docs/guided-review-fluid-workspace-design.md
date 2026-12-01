# Guided review: one fluid workspace instead of five tabs

**Written:** 2026-10-08, from a design interview (17 questions, 17 answered, none deferred).
**Build prompt:** [`guided-review-fluid-workspace-build-prompt.md`](guided-review-fluid-workspace-build-prompt.md).
**Scope:** the review page only (`guided-review/app/web`). No change to the server, to `gr`, or to any stored data.

## Summary

The review page stops being five tabs that replace each other and becomes one workspace that fills the window. On the left is a **Guide pane** holding what you reason from (the walkthrough, the diagram, the conversation, or a spec). In the middle is a **Code pane** holding the diff. On the far right is the **tree panel**, which you show or hide. Picking something in the Guide (a diagram box, a section, a comment, a plan row) narrows the Code pane to that thing's code; the Guide does not move. Each pane scrolls by itself, each Guide keeps its place while another is shown, and the browser's Back walks back through your picks. The styling and the components stay; the frame they sit in changes. It is built in four steps, each usable by itself.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Top bar: title… · Open · details ▾ · Claude Code is listening · Review ▾     │
├──────────────────────────────────────────────────────────────────────────────┤
│ Requests strip (only while something is asked of Claude Code)                │
├───────────────────────────────┬──────────────────────────────┬───────────────┤
│ Walkthrough  Visualize 3      │ scripts / … / jev / lib.mjs  │ Filter files… │
│ Conversation 0  Spec & plan 2 │ Showing: lib.mjs, lines      │ ▾ docs/plans  │
│───────────────────────────────│ 40–88 · Show all files       │ ▾ scripts/…   │
│                               │──────────────────────────────│   ▸ jev       │
│   GUIDE PANE                  │   CODE PANE                  │   ● lib.mjs   │
│   (the diagram; the picked    │   (the diff of the pick)     │     probe.mjs │
│    box stays outlined)        │                              │   TREE PANEL  │
│   scrolls by itself           │   scrolls by itself          │   show / hide │
└───────────────────────────────┴──────────────────────────────┴───────────────┘
         drag ◂▸                          drag ◂▸
```

## Terms

| Term | Meaning | Avoid |
|---|---|---|
| **Guide** | One of the things you reason from: the Walkthrough, Visualize (the diagrams), the Conversation, Spec & plan. One Guide is shown at a time and each keeps its place while another is shown. | page, tab, screen |
| **Guide pane** | The left pane of the workspace, holding the current Guide. It never moves when you pick something in it. It can be closed. | page, sidebar, reload |
| **Code pane** | The middle pane, holding the diff. A pick or a jump moves this pane and nothing else. | Files changed tab, page |
| **Tree panel** | The file tree: the bird's eye view of the change. The reviewer shows or hides it, and it always marks the file under their eyes. | sidebar |
| **Path bar** | The line on top of the Code pane that always shows the folder path of the file under your eyes. Clicking a folder in it opens the tree there. | breadcrumb, address bar |
| **Top bar** | The one slim bar that is always in view: title, state, presence, Review. The comparison, commits and effort details open from it. | header, page header |
| **Pick** | The item chosen in a Guide (a diagram box, a section, a comment, a plan row). The Code pane is narrowed to the pick's code until another pick or "Show all files". | selection, focus |
| **Jump** | Any click that takes you to code from somewhere else. In the workspace every jump from a Guide is a pick. | navigate, redirect |
| **Origin** | What you were reading when you made a jump. Today it is replaced by the code; in the workspace it stays on screen. | previous page |
| **Trail** | The order of your picks and Guide changes. The browser's Back and Forward walk it. | Back pill, breadcrumbs |
| **Section panel** | Today's walkthrough section beside the code. It is replaced by the Walkthrough Guide and removed. | drawer |

## Why

In the reviewer's words: "Everything is a different page, the visualize should show the file changes as a sidebar. Every click reloads everything. Not a good ux." "It needs to feel fluid and without breaking context and chain of thought." "UI feels really polished but the UX is bad." "Some hybrid would be better."

What the reviewer confirmed they feel as "reloads everything" (Q2):

- Switching tabs loses their place: scroll position, open folders, the box they were on.
- Clicking a diagram box, a comment link or a plan row takes them away from what they were reading.
- The page changes width and layout from tab to tab.

They did not tick "the page redraws while I am reading when Claude Code answers" or "a loading screen on every open", so live updates and first load are not part of this work.

## Locked decisions

These are hard to reverse and were real trade-offs.

### Q1. The workspace is two panes side by side: a Guide pane and a Code pane

A click in the Guide moves the Code pane and the Guide stays put. A divider between them is dragged; either pane can take the full width.

Rejected:

- **Code always the main canvas, everything else in one docked panel about 400px wide.** The diagram is the surface that needs width (the one in review #10 is about 1200px wide and already wraps); 400px cannot hold it.
- **Keep the five tabs, all kept alive in the background.** It keeps your place but leaves the swap on every jump, which is what breaks a chain of thought.
- **Keep the tabs and give Visualize its own file-changes sidebar.** It fixes one tab by building a second code viewer in it, and the tabs still swap.

Accepted cost: two panes do not both fit a split diff on most windows (see Q8), and small windows need their own layout (see Q11).

### Q9. The panes scroll, the page does not

The workspace fills the window. A slim top bar is always there: the title (cut short, full title on hover), the Open / Approved state, the Claude Code presence chip and the Review button. The comparison (base and compare refs, copy button), the commits, the effort line and the diff totals open from the top bar on click. Under it the panes fill the rest of the window and each scrolls by itself.

Rejected:

- **Keep today's header; it scrolls away, then the panes stick.** Two scrolling modes with a seam between them, which is where sticky layouts go wrong.
- **Keep one page scroll with the Guide stuck beside it** (what the section panel does today). It cannot hold two long things: a conversation beside code needs both to scroll.

Accepted cost: the large title and the comparison line are no longer always in view, which is a visible change to a look the reviewer likes. Browser find and Page Down act on the pane the pointer or focus is in, not on the whole page.

### Q10. The browser's Back walks the trail

Each pick and each change of Guide is a step in the browser's history. Back and Forward (and the two-finger swipe) bring back both panes as they were. A copied address reopens the same Guide, pick and file. The Back pill is removed.

Rejected:

- **The page keeps its own back and forward arrows on the Code pane.** One more control to learn, and it does nothing for a stray swipe, which today throws the reviewer out of the review.
- **As today: the address only records where you are now, and the Back pill remembers one jump.**

Accepted cost: leaving a review by pressing Back takes as many presses as picks were made; the way out is the link to the repository's reviews in the top bar. Going back restores the pick and its code, not the exact line a pane had been scrolled to.

## Routine choices

- **Q2. What must be fixed first:** losing place on a Guide switch, being taken away on a jump, and the width changing between Guides. All three are fixed by the frame (Q1, Q9).
- **Q3. Which surfaces become Guides:** Visualize, the Walkthrough, the Conversation, and Spec & plan. Commits does not: the list of commits opens from the top bar's details and from the changes menu in the Code pane, which lists every commit already. Picking a commit there shows only that commit's changes in the Code pane, as today.
- **Q4. What the Code pane shows beside a Guide:** only the code of the pick: a diagram box's file and lines, a section's files, a comment's file. A chip at the top of the pane says what is shown, with "Show all files" one click away. With a Guide open and nothing picked yet, the pane lists the changed files (name, added and removed counts, viewed tick). Rejected: always the whole list of diffs scrolled to the spot (in a narrow pane a long list is where places get lost); a list of files that needs a second click per pick.
- **Q5 and Q7. The tree panel:** it is not a Guide. It is its own pane on the far right (Guide | Code | Tree), shown or hidden by the reviewer. It marks the file under their eyes (as today) and the files of the current pick. A path bar on top of the Code pane always shows the folder path of the file being read, in its section's colour; clicking a folder in it opens the tree at that folder, so "where am I, and where does this file live" holds even when the tree is hidden. With the Guide pane closed, tree plus code is today's Files changed. Rejected: the tree as a Guide (the reviewer wants it available at all times, "the bird's eye view"); the tree between Guide and code (it sits on the eye's path from a box to its code); the tree on the far left (habit, but there it is beside the Guide, not the code it maps). Accepted cost: a file tree on the right is unusual, and on a window under about 1500px the tree folds itself while a Guide is open (the path bar stays) unless it is pinned.
- **Q6. Switching Guide:** the row that holds the tabs today stays where it is and looks the same, but it sits on top of the Guide pane only and switches the Guide. It carries the counts the tabs carry now. The Code pane gets its own header (the path bar, the narrowing chip and the Files changed toolbar). In a narrow Guide pane the row shrinks to icons with counts. A Guide you switch away from keeps its scroll position, its open parts and its pick.
- **Q8. Widths:** each Guide has its own starting width: Visualize a bit over half the room, the Walkthrough, Conversation and Spec & plan about two fifths. Dragging the divider is remembered for that Guide. The Code pane shows a split diff when it is 900px or wider and unified when narrower (unless the reviewer chose unified). Accepted cost: the divider moves when the Guide changes, so the code re-wraps.
- **Q11. Small windows and phones (refines Q8):** under about 1100px the panes stack: the Guide on top, the Code pane below, the same divider dragging up and down; either can take the whole height. The diff is unified. The tree opens over everything from the path bar and closes on a pick. On a phone-width window the Code pane is a sheet that rises over the lower two thirds after a pick and is pulled down to give the Guide back where it was. Phones get this layout and nothing made for touch (no pinch-zoom, no swipes). Rejected: one pane at a time with a switch (the tab swap under another name); real touch work and a server reachable from a phone (a project of its own, starting with a security decision).
- **Q12. What a review opens on:** a review opened before reopens as it was left: same Guide, same pick, same pane widths. A new one opens on the Walkthrough when there is one, with the code beside it; with no walkthrough yet, the Guide pane is closed and the reviewer gets code plus tree. Where-you-left-off is kept in this browser only. If the remembered pick no longer exists (the walkthrough or the diagram was redrawn), the Guide opens with nothing picked.
- **Q13. The Walkthrough as a Guide:** one list. The summary on top (with the effort line and the fact check where they are today), then every section as a row with its colour, file count and reviewed tick. Picking a section opens it in place under its row (narration, bullets, small diagram, files, Comment, "Reviewed, next") and closes the one that was open; the other rows stay in view. "Reviewed, next" opens the next unreviewed row. The Code pane narrows to the section's files. The separate section panel is removed, and the walkthrough's box leaves the Conversation. Rejected: two levels, list then section (hides the list while reading); keeping the section panel beside a list-only Guide (two panel systems).
- **Q14. Asking Claude Code:** as today. Ask from a line of code or from the Conversation's "Ask or comment" box. No Ask box in the Guide pane. The Conversation keeps its place when the reviewer switches to it and back. When Claude Code answers, nothing on screen moves: the requests strip says it is answered and the Conversation's count goes up (this is today's rule, kept).
- **Q15. Build order:** four steps, each usable by itself and checked in a real browser before the next. See "Build steps".
- **Q16. Riding along:** (a) keys for the workspace: one key to move between the Guide and the Code pane, next and previous pick, `t` for the tree, `Esc` to clear the pick; (b) the diagram's hover card drops its code excerpt while the Code pane is showing, and keeps it when the Code pane is folded away on a stacked window. Not taken: fixing the two known key defects (the line "+" unreachable by keyboard, `c` swallowed while a checkbox has focus); they stay with keyboard review on the roadmap.
- **Q17. Where the work starts:** merge `guided-review-tree-icons` into `main` first, then start a new branch `guided-review-workspace` from `main`. The merge and the push wait for the reviewer's word in the building session; nothing was merged or pushed by the interview.

## Build steps

1. **The frame, with Visualize beside its code.** The workspace fills the window; top bar; panes that scroll alone; the Guides kept alive when not shown; the tabs row switching the Guide; the divider. A diagram box is a pick: the Code pane shows its file and flashes its lines, the diagram does not move and the box stays outlined. The other Guides work as they do today inside the Guide pane (their jumps still land in the Code pane, un-narrowed). For this step the Code pane is today's Files changed as a whole, its tree column on its left included (Guide | Tree | Code); step 2 moves the tree out.
2. **Tree, path bar, narrowing, trail.** The tree panel moves to the far right with show / hide / pin. The path bar. Narrowing to the pick with the chip and "Show all files", and the list of changed files before any pick. Picks and Guide changes as browser history steps; the address carries Guide and pick; old addresses keep working. The hover card rule from Q16.
3. **The other Guides.** The Walkthrough as one list (Q13); the Conversation and Spec & plan with their jumps as picks; reopening where the reviewer left off (Q12); per-Guide widths (Q8); the workspace keys (Q16).
4. **Small windows, then removal.** Stacking under 1100px and the sheet at phone width (Q11). Remove what is replaced: the Back pill, the Commits tab, the section panel and the code that juggled it against the tree. Update `SKILL.md`, `references/cli.md` (routes) and `references/feature-matrix.md`.

## Verified facts

Established by reading the code and the live page on 2026-10-08, not by asking.

- The page is already one application with hash routes (`web/src/main.tsx`, `store.ts` `applyRoute`). A tab click fetches nothing: `applyRoute` has a fast path when the review is loaded (`store.ts:359`).
- `Review()` draws exactly one tab at a time (`screens/Review.tsx:1347-1351`), so the tab left behind is unmounted with its scroll position, open folders, hover card and composer.
- `setTab` replaces the address instead of adding a history step, and scrolls the window to the top (`store.ts:660-670`).
- The page width differs by tab: `.pr-body` is 1280px, `.pr-body.wide` (Files changed only) has no limit (`styles.css:214`).
- Every jump goes through `focusAnchor` → `jump` in `web/src/focus.ts`, which calls `setTab('files')` or `setTab('conversation')` and stores the origin as `returnTo` for the Back pill (`BackBar` in `components/common.tsx`). A diagram box uses `goTo` → `focusLines` (`components/visual.tsx:24-31`).
- The section panel (`SectionPanel`, `Review.tsx:420-500`; `.sec-panel`, `.files-layout.with-sec` in `styles.css:440-449`) is the one surface that already sits beside the code. It is a third column from 1600px, takes the tree's place from 760 to 1600px (`forTree`, `canSplit`, `SPLIT_BESIDE_SECTION = 1200`), and is a drawer below 1100px.
- The walkthrough's summary and section list are the `Description` component, drawn as the first box of the Conversation tab.
- The tree already marks the file under the top of the window (`followFiles` in `focus.ts`, `currentFile` in the store, `useHere` in `Review.tsx`).
- The diagram lays itself out to a given width (`layout` in `web/src/graph.ts` takes `maxWidth`), so it can redraw to the Guide pane's width.
- Scrolling is tied to the window in about 32 places (`window.scrollTo`, `scrollY`, `scrollIntoView`, scroll listeners, `getBoundingClientRect` against the viewport) across `focus.ts`, `Review.tsx` and the components, plus 6 `position: sticky` rules and the `--strip-h` variable. All of them assume the page scrolls.
- The session can move the page: `gr focus` and `gr tour` arrive as `ui:action` (`store.ts` `onUiAction`, `applyAction`), with the rule that an answer never moves the page by itself and a jump waits behind a toast while the reviewer is typing.
- Addresses the page understands today: `#/review?session=<id>` with `&tab=conversation|commits|spec|visual|files`, `&w=1`, `&commit=<sha>`, `&focus=<json>` (`references/cli.md:235`, `web/src/util.ts`).
- The review server listens on `127.0.0.1` unless `GUIDED_REVIEW_HOST` is set (`server/main.mjs:25`), so a phone cannot open a review today.
- The integration tests (107, about 240 s) cover the server and `gr` only. Nothing tests the page.
- The Files changed toolbar's changes menu already lists every commit and switches the diff to one commit (`Review.tsx:612-627`).

## Choices made while writing this plan (not asked; say if any is wrong)

- **Order of the Guide row:** Walkthrough, Visualize, Conversation, Spec & plan. A control at the end of the row closes the Guide pane; clicking the current Guide's name does the same.
- **A click in the tree** clears the narrowing: the Code pane shows all files, scrolled to that file (today's behaviour). The pick stays outlined in the Guide, and the chip reads "All files".
- **Picks without code** (a diagram box marked "Not code" or "Outside") leave the Code pane as it is; the hover card is all there is to show.
- **A pick's narrowing by kind:** a box with a file and lines → that file, scrolled to and flashing the lines; a box that is a folder → the changed files under it; a section → its files in the walkthrough's order; a comment or question → its file, scrolled to the line with the thread open; a plan row or a fact-check chip → its file and lines. A fact about a document opens the document inside Spec & plan (no pick).
- **`gr focus` and `gr tour` from the session** behave as jumps into the Code pane: the Guide does not change, unless the target lives in a Guide (a question in the Conversation, a line of a spec), in which case that Guide is shown. Today's rules stay: an answer never moves the page by itself, and nothing moves while the reviewer is typing.
- **Sizes:** Visualize starts at 56% of the room left of the tree, the other Guides at 40%. The Guide pane is never narrower than 320px and the Code pane never narrower than 420px. The tree keeps its resizable width (300px by default).
- **Keys (proposals):** `w` moves between the Guide and the Code pane, `j` / `k` next and previous pick in the current Guide, `t` shows the tree and puts the caret in its filter (as today), `Esc` closes a composer or card first and otherwise clears the pick. None fires while typing.
- **Where things from the Files changed toolbar go:** the changes menu, viewed progress, view settings and the tree toggle sit in the Code pane's header. The sections progress button moves into the Walkthrough Guide. Review and the comments menu move to the top bar.
- **The address:** `#/review?session=<id>&guide=walkthrough|visual|conversation|spec&pick=<json>`, keeping `w`, `commit` and `focus`. An old `tab=` still works: `visual`, `conversation` and `spec` open that Guide; `files` and `commits` open with the Guide pane closed.
- **Where-you-left-off** is kept in the browser's local storage per review id; pane widths per Guide and the tree's shown / hidden / pinned state are kept once for all reviews.

## Risks

- **Moving the scroll from the window to a pane is the largest risk.** About 32 call sites and 6 sticky rules assume the page scrolls: arriving at a line under the pinned bars (`arriveAt`, `pinnedHeight`), following the file at the top (`followFiles`, `fileAtTop`), remembering a reading spot (`readingSpot`, `whereAmI`), the sticky file heads. Each must act on the Code pane's own scroller. This is why step 1 is checked on a real review before anything is built on it.
- **Keeping a hidden Guide's place.** A pane hidden with `display: none` can lose its scroll position in some browsers. If it does, the position must be saved on leaving and put back on return. To be checked in the browser, not assumed.
- **Large diffs in a narrowed pane.** Narrowing mounts and unmounts file diffs on every pick; review #10 has 32 files and 8,000 added lines. Highlighting must not run again for a file already drawn, or picks will stutter.
- **The diagram redrawing while the divider is dragged.** Layout runs on width; it needs to wait for the drag to settle.
- **History growing long.** Many picks make many steps. The same pick twice in a row must not add a step, and scrolling or dragging must never add one.
- **The session's hooks.** `data-gr-*` attributes and `ui:action` are how `gr focus`, tours and the browser checks find things. Renaming or removing them silently breaks the session's side.
- **No tests for the page.** Every step needs a check in a real browser by someone who did not write it; earlier features here had 8, 9 and 14 defects found that way after the tests passed.
- **A live review may be open while this is built.** The committed bundle in `app/web/dist` is what the live server serves; it must not be rebuilt until the end of a step, with the reviewer's go-ahead.

## Deferred

Nothing was deferred in the interview.

## Open threads

- **Phones.** Asked in Q8's discussion ("what would the mobile version look like?") and settled as Q11: a stacked layout that works, nothing made for touch. What would reopen it: wanting to review from a phone, which first needs a decision on letting the server answer beyond this machine.
- **An Ask box in the Guide pane** was recommended and turned down (Q14). If asking about a diagram box turns out to break the thought in practice, it is the first thing to revisit; attaching an answer to a box itself would need a new kind of anchor on the server.
- **The two key defects** (line "+" unreachable by keyboard, `c` swallowed by checkboxes) and the rest of keyboard review remain on the roadmap after this.
- **Whether the new diagrams explain a change better** is still unanswered from the last round of feedback (`HANDOFF.md`, step 7); this plan changes where the diagram sits, not what it says.
