# Final verification of the guided-review workspace

Verifier, no code changed. Branch `guided-review-workspace` at `86cb8bf`, tree clean before and after.
Sandbox `http://127.0.0.1:8842`, serving `dist-dev` rebuilt from HEAD (`assets/index-CdUZuQf9.js`, the
same hash as before the rebuild). One page in its own isolated context, plus two short-lived fresh
contexts for the address checks. Chrome through the devtools tools.

Counts: **50 hold, 4 fail (one of them intermittent), 1 seen once, 14 not checked.**

How to read the numbers: `scrollTop` values are pixels; "y of h" is a line's distance from the top of
its pane over the pane's height; "real click" is a trusted mouse click from the click tool, checked by
`event.isTrusted`; "synthetic" is `el.click()` in the page.

## Fails, worst first

### F1. Phone width, sheet up: the long section's action row is not reachable without scrolling
- Steps, from a fresh load at 390x844: open the Walkthrough, close the sheet if it is up, click the row
  of "The limiter" (the long section). The pick raises the sheet.
- Measured: `.workspace.sheet.up`; the Guide's visible strip is 226px high (y 82 to 308); the row
  `[data-gr="section-actions"]` has `position: static` and sits at y 1213 to 1293, **984px below the
  foot of the strip**. Its scroller is 2259px high.
- Expected: "Reviewed, next" in reach without scrolling. It is in reach with the sheet down (row
  `sticky` at y 764 to 844 of a pane ending at 844), at 900px (y 459 to 503, pane ends 503) and at
  1800px (y 956 to 1000, pane ends 1000).
- The builders' notes call this deliberate (`static` under `.workspace.sheet.up`). It still breaks
  the promise as worded, on the one layout where the Guide strip is smallest.

### F2. The first drag of the divider after a change of window size puts the Guide back where it was before the change (2 of 2 with that sequence)
- Steps: 900x1700, Visualize, pick "How long to wait", set the diagram to scrollTop 339 (box at y 626
  to 680 of 849, in view). Change the window to 900x900 and wait 2s: the Guide moves to scrollTop 609
  and the box is at y 356 to 410 of 418, in view, as it should be. Now drag the divider (real drag)
  from y 503 down to about y 700, with no scroll or click in between.
- Measured, both times: after the drag the diagram's scrollTop is **339** again (the value from before
  the resize) and the picked box is at y 626 to 680 of a 609px pane, **out of view**. `gr-stack-h` 76.
- Expected: a drag keeps what the Guide shows. It does when no resize came first: after a reload the
  same drag left scrollTop at 673 before and after, pick in view (hold 30).
- Not tried: the same after a change of width instead of height. The stale place looks like the one
  `watchPlaces()` noted before the resize, used again by the drag's own hold (`holdPlaces`).

### F3. A copied address of a Conversation link does not outline the link
- Steps: in a new isolated context open
  `#/review?session=1&guide=conversation&pick={"file":"src/server/limiter.ts","line":62}` (encoded).
- Measured: Conversation on show, Code pane narrowed to "limiter.ts, line 62", line 62 at y 432. The
  chip `src/server/limiter.ts:62` has `aria-pressed="false"` and no `.picked`; `history.state` is
  `{picks:{}}`; `gr-left-1` holds `picks: {}`.
- Expected: the chip outlined, as it is on the page the address was copied from. `madeIn`'s own
  comment (store.ts:303) promises it: "An address with no step behind it, pasted or copied: a file or
  a line is taken to be a link of the Guide on show."
- Likely cause, from reading: `arrive` calls `move(..., 'replace')` at store.ts:404, which writes
  `history.state = {picks}`; two lines later `madeIn(..., stepPicks() != null || ...)` reads that
  state, so `stepped` is always true and the copied-address branch never runs.
- Same family, by design rather than by slip: a copied `guide=conversation&pick={"section":"modules"}`
  opens the Conversation with the right code, no outline on its "section modules" link, and records
  the pick as the Walkthrough's (`picks.walkthrough`), so the Walkthrough opens that section.
- A copied box pick is right (hold 13).

### F4. Intermittent (seen twice in one page session, not reproduced in 3 later runs): at 390px the picked box is out of view in the Guide after a change of width
- Steps as first seen: 1800x1000, Visualize, pick "May it pass?" with the diagram at scrollTop 302
  (box at y 497 to 548 of 915). Width to 900 (box at y 205 to 259 of 386, held). Width to 390.
- Measured both times: sheet up, Guide strip 226px, diagram scrollTop 1341, picked box at **y -171 to
  -120** (above the strip); readings at 0.3s, 1.7s and 3.2s after the resize were the same. A
  screenshot showed "Take one token" and "Read the bucket", not the pick.
- Expected: the picked box in the strip.
- Later runs, same sequence: after a reload (box at y 168 to 219 of 226, in view), and twice more in
  the same document (y 100 to 151, y 168 to 219). So it is not the rule; I could not find what set
  the first two apart. Before them the page had played a tour, taken an answer and had its requests
  strip come and go; the stacked split was still the default 50.
- A lead for whoever fixes it: in all five runs the box sits at the same place inside the scroller
  (scrollTop + y = 1170: 1341 - 171, 1070 + 100, 1002 + 168). The diagram is laid out the same; only
  the last value written to the scroller's `scrollTop` differs, so it is the put-back after a resize
  (several timers write it), not the drawing.

## Seen once

- **S1. Code pane drifted six lines on a widening.** 900 wide with the Code pane 316px high, top line
  `limiter.ts:93`; to 1800: top line `limiter.ts:87` (line 93 still in view). The other width trips
  kept the top line within one line (54, 53, 53, 53, 53).

## Holds

Mechanical
1. `npx tsc --noEmit`: exit 0, no output.
2. `npm test`: 107 tests, 107 pass, 0 fail (217s). Log: `npm-test-final.log`.
3. Rebuild into `dist-dev`: built, same file names as before (`index-CdUZuQf9.js`, `index-BmNpGhHa.css`),
   and the page's script tag is that file.
4. `git diff --stat cc0dc90 HEAD`: 10 files changed, 2682 insertions, 835 deletions; every path is under
   `guided-review/app/web/src/`. Nothing else.
5. Source search: 0 hits each for `returnTo`, `BackBar`, `SectionPanel`, `SPLIT_BESIDE_SECTION`,
   `pr-body.wide`, `console.` (any), `debugger`, `TODO`, `FIXME`, `XXX`, `HACK`; two passes for
   commented-out code found only prose comments.

The page and the panes
6. The page never scrolls: `document.scrollingElement.scrollTop` was 0 at every reading and a scroll
   listener on the document logged 0 events, at 1800 (dark, light), 1920, 1440, 900 and 390 (dark, light).
7. Visualize at 1800: ten boxes, real clicks 400 to 500ms apart: diagram scrollTop 250 throughout, the
   same `svg` element (stamp kept), viewBox `0 0 817.67 932` unchanged, `history.length` 4 to 14. Each
   narrowed the code to its file and flashed its lines (for example "Run it through the limiter":
   `router.ts` 32 to 65; "Read the bucket": `store.ts` 20 to 39).
8. Visualize at 900 (viewport 900x1700 so ten boxes are in view without the tool scrolling): scrollTop
   339 throughout, same `svg`, viewBox `0 0 830.5 932`, each box flashed its own range.
9. A Guide switch and back: Visualize left at 250 came back at 250 with its box outlined; the
   Conversation left at 150 came back at 150 with its link outlined; the Walkthrough kept its open section.
10. A pick made in the Conversation (`src/a.ts:2`) left the diagram's box outlined (`data-gr-pick="true"`
    on the hidden box, and shown again on return).

The trail
11. Ten real steps at 1800: Guide change, two section picks, Guide change, two box picks, Guide change,
    a Conversation link, a section link in the Conversation, a comment from the top bar's menu.
    `history.length` 18 to 28. Ten Backs: each changed the address and at least one pane; Guide, its
    outline, the narrowing chip and the files matched what the step had shown. Ten Forwards gave the
    same top lines as the first time through. 20 `popstate`, 0 page scrolls. Not restored, as the plan
    accepts: a scroll made by hand inside a pane (code left at 400 came back at the pick's 8).
12. The section link clicked in the Conversation stayed in the Conversation (tab unchanged, scrollTop
    150, link outlined, code on "New modules", the Walkthrough's own open section untouched).

Addresses
13. A copied box pick in a new isolated context: Visualize, "Take one token" outlined, code narrowed
    to `limiter.ts` lines 43 to 60, line 43 at y 265 of 884.
14. The plain address reopened where it was left: Conversation, pick `retry.ts:22` with all files, its
    own outlined link, Guide pane 758px (dragged from 590), folders `docs` and `src/util` still folded.
15. A context that never opened the review opens on the Walkthrough (`guide=walkthrough`).
16. Old addresses: `tab=commits` gives `guide=none` with Details open (5 commits); `tab=visual` gives
    `guide=visual`; `tab=files` gives `guide=none`.

The Walkthrough
17. "Reviewed, next" through all seven sections, twice, unticked between: 14 of 14 presses landed
    (7 / 7 both times). Trusted clicks at the button's place, 414 to 481ms apart (faster than the 600ms asked).
18. One real double click (second click 39ms after the first): 1 / 7, the second click fell on the
    next section's body and did nothing.
19. The long section's action row without scrolling: 1800 (y 956 to 1000, pane ends 1000), 900 stacked
    (y 459 to 503, pane ends 503), 390 with the sheet down (y 764 to 844). See F1 for the sheet up.

The tree
20. Far right at every width: x 1474 to 1800, 1114 to 1440, 1594 to 1920, 574 to 900, 64 to 390.
21. Beside a Guide: folded at 1800 and 1440, a column at 1920 without a pin, a column at 1440 once pinned
    (`gr-tree-pin=1`). At 900 the pin is shown disabled.
22. The path bar follows the scroll: six positions, six files (`docs/rate-limit.md` to `tests/limiter.test.ts`).
23. A folder in the path bar (real click) opened the tree over the code with that folder on show; the
    code stayed at scrollTop 12000.
24. Tree pinned as a column, 1440: a single real click on a box picked it (step, flash 3 to 16), on a
    section row opened it (step), on a line's "+" opened the composer with the caret in it.
25. Tree a column by itself, 1920: the same three, each at the first click.
26. Tree open over the code, 1440 (and 1800): one real click on a section row (a Conversation link at
    1800) closed the tree and changed nothing else; the second click acted.

The session's side
27. `sgr.sh focus` on `store.ts:45`: arrived (y 422 of 884), flashed, one step (`focus=` in the
    address), Back returned the code to scrollTop 120 exactly. Outside the pick's code
    (`limiter.ts:70`): all files shown, same result, Back returned to the narrowed code at 120.
28. A three-stop tour: each stop arrived at y 349 to 360 and flashed; `history.length` unchanged across
    the stops; one Back returned to scrollTop 120.
29. An answer arriving while typing in a line's composer: textarea y 617 before and after, panes
    unchanged, focus and text kept; the strip said "answered" and stayed while the field had the focus.

Small windows
30. Stacked, 900: a real drag of the divider: Guide 430 to 653px, `gr-stack-h=76`, code on the same line.
31. Each pane took the whole height (859px) and gave it back to exactly 653 / 200.
32. A reload kept the split (653 / 200).
33. Sheet, 390: a real click on a box raised it; the Guide lifted 60px so the box stayed in the strip.
34. Closing the sheet (real click) put the Guide back at scrollTop 600; no step.
35. A line comment typed in the sheet: textarea x 36 to 341, y 710 to 782, inside the sheet, all three
    buttons inside the window.
36. Details at 390: popover x 17 to 383, y 38 to 478, nothing wider than it.
37. Width 1800, 900, 390, 900, 1800 with a pick: the Code pane's top line was 54, 53, 53, 53, 53. Note:
    at 390 the pick's first line (62) is then at y 400 of 417, the last visible line.

Files changed alone (Guide pane closed, 1800, light; synthetic clicks)
38. Tree: a file click moved the code to it and flashed its header, no step.
39. Filter: "limiter" left 2 of 18 files with a "Filtered: 2 of 18 files" note; Clear restored 18.
40. Viewed: 2 / 18 to 3 / 18 and back.
41. A line comment (c39) and a reply to it.
42. Split (old x 77, new x 781, same row) and unified (one column 1307px), `gr-diff-view` stored.
43. `docs/rate-limit.md`: rendered (9 headings) and source (77 lines) and back.
44. One commit from the changes menu: `commit=57227c8...`, 11 files; "Show all changes" restored 18.
45. One commit from Details: `commit=0b98584...`, 1 file, row marked current.
46. Copy SHA: the button turned to "Copied" (the clipboard itself could not be read back).

Keys, console, colour
47. `j` next box, `k` previous (each a pick); `w` to the Guide then to the code (Page Down then scrolled
    the code 437 to 1281); `t` opened the tree with the filter focused; `Esc` closed the tree, then
    cleared the pick; `c` on a hovered line opened its composer without typing a "c".
48. "wjktc wjktc" typed in a composer: text intact, nothing else changed.
49. Console: no messages, as far as it was read. Read three times with the last three documents kept:
    after the Walkthrough runs, at the final load, and after a closing sweep made in one document
    (picks in both diagrams, sections, links in the Conversation and in Spec & plan, every Guide,
    6 Backs and 6 Forwards, tree, comments menu, Details, whole width, close, a resize, a divider drag,
    `gr focus`, a tour) with `error` and `unhandledrejection` listeners that caught nothing. The first
    long document of the session (trail, tree, session side, first width trip) was not read before it
    was left, so for those the sweep stands in.
50. Comments in code still read as quieter than code in both themes: grey italic (`#8591a0` dark,
    `#656d76` light) beside near-white or near-black identifiers and coloured keywords.

## Rough edges seen on the way (not among the promises)

- The answered row of the requests strip leaves about a second after the field loses the focus, and the
  whole workspace moves up 41px (82 to 41).
- After Back from a tour the tour bar stays on "stop 3 of 3" while the code is back where it was.
- A comment picked from the top bar's menu leaves the Conversation's earlier link outlined ("section
  modules" outlined while the code shows `retry.ts:22`).
- `Esc` in a composer discards what was typed without asking.
- Chrome stops counting at `history.length` 50; steps past that still work.
- The page left open carries the test's emulation: an 1800x1000 viewport (colour scheme set back to the system's).

## Not checked

1. Touch input: 390 was emulated without touch, so a finger's tap on the tree, the sheet and "+" was not tried.
2. One click outside the open tree at 900 and 390 (checked at 1440 and 1800 only).
3. The box click with the tree pinned at 1440 ran in the light theme by accident; "+" and the section
   row there ran in dark.
4. "Reviewed, next" at exactly 600ms, and at any width but 1800.
5. The Spec & plan Guide and the second diagram: only in the closing sweep, with synthetic clicks (a
   plan row's section link stayed in Spec & plan, `guide=spec&pick={"section":"limiter"}`, link outlined).
6. The trail under 1100px (Back and Forward with the sheet, with stacked panes).
7. The hover card of a diagram box.
8. What Copy SHA puts on the clipboard (the code passes the full SHA).
9. The tree's own width (`gr-tree-w`) across a reload; only the Guide width and the stacked split were.
10. More than 50 history entries, by count.
11. Light theme at 1440, 1920 and 900.
12. A reload on a jump step, and a Guide left with the whole width and a pick (both flagged fragile in the notes).
13. Any browser but Chrome; a real two-finger swipe.
14. Real clicks for item 38 to 46 and for the tour's Next (synthetic there).

## What I left in the sandbox

Sections 0 / 7 reviewed (checked after a reload and in `sessions/1.json`). One new comment with a reply
(c39 on `src/client/api.ts:7`) and one answered question (r36). One page open on
`http://127.0.0.1:8842/#/review?session=1&guide=visual`; the server is running.
