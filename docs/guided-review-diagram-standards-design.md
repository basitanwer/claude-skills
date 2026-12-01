# Guided review: diagrams that follow standards, chosen for the change (design)

"Visualize this PR" stops drawing three home-made kinds of boxes and arrows and starts drawing diagrams in notations people already know: a UML sequence diagram, an entity-relationship diagram, a C4 deployment diagram, a UML state machine. Before it draws, it checks which of them the change needs, and the page says which were drawn, which were not, and why. The session still hands over data, the server still checks that data against git, and the page still draws it, so every element keeps its status from git, its line counts and the click that shows its code. This document records the sixteen decisions of the interview of 2026-10-09 and 2026-10-10. The research behind it, with sources, is in `docs/guided-review-diagram-standards-plan.md`. No visual was drawn for this interview; the mock-up of step 0 is at https://claude.ai/artifact/B4GYQ4gs2p6rxifQsXijPU.

## Terms

- **Kind**: one type of diagram in the catalogue, such as `sequence`, `er` or `deployment`. Avoid: view type, template.
- **Standard**: the published notation a kind follows, such as the UML sequence diagram, crow's foot, or the C4 deployment diagram. Avoid: format, style.
- **Signal**: something the server can see in the changed files without understanding the code, which suggests a kind (a migration file suggests `er`). Avoid: trigger, heuristic.
- **Diagram plan**: the list of kinds for one change, each marked drawn or not drawn, with the reason. Avoid: triage, checklist.
- **Change overlay**: how a diagram shows what the change did to each element: new, changed, removed or not changed, and how many lines. Avoid: diff layer, highlighting.
- **Change map**: the one view that is not a standard: what the change touched and how much, drawn first, with the "Not drawn" list under it.
- **Part**: a person, a process, a module, a database, a queue or an outside system. What stands at the top of a lifeline in a sequence diagram. Never a single function.

## Why

The reviewer's words on 2026-10-09, after a test review with Visualize (review #13): "the visualization should be following some standards rather than just pasting who calls who and call it a day", "C4 diagrams, UML diagrams, mermaid diagrams", "the entity relationship diagram for db changes", "sequence diagrams", "architectural diagrams", "AWS architecture diagrams as well … even if the deployment is not on AWS it should still show if the deployment changes … what actually changed", and "when you click on visualize this PR it should first check out what kinds of diagram it should create and then create those diagrams".

The test review showed the same from the other side. Three models (Fable, Opus, Sonnet) were asked independently what would make the diagrams more useful. All three said the `architecture` view only restated the file list and that the two `calls` views, twelve boxes each, were a tangle. One of those `calls` views ("How can an approved request end, and what is refused?") was a state machine drawn in the wrong notation; that reading is the session's, not the three models'.

## Locked decisions

These are hard to reverse, surprising without their reasons, and were real trade-offs.

### Q1. The session hands over data that is checked against git, not Mermaid text

**Decision:** for every kind the session writes data (participants and messages, tables and columns, states and transitions), the server checks it against git, and the page draws it in the standard's notation. The session never writes markup, coordinates, colours or Mermaid source.

- Rejected, "the session writes Mermaid text and the page renders it": it gets every notation for free and loses what makes a review diagram worth trusting. Free text cannot be checked against git, so there would be no status from git, no line counts and no click that shows the code. From Mermaid's documentation: a sequence diagram has no style for a single message, and a click that calls back into the page is documented for flowcharts only, with the security level lowered.
- Rejected, "checked data, turned into Mermaid text and drawn by Mermaid, with status and clicks attached to what Mermaid drew": it keeps the checks but ties the overlay and the clicks to how each Mermaid version names its drawn elements, per kind.

The cost that was accepted: drawing code in the page for each kind. That cost was estimated from reading `app/web/src/graph.ts`, not tried; `sequence` is where it is tested.

The option as answered also said "any view can be exported as Mermaid text". Q13, answered later, takes that out: no Mermaid export is planned for now.

### Q9. What git cannot confirm is marked, and a line can confirm most of it

**Decision:** each message, transition and relationship may name the line it comes from. The server confirms that the line exists and whether the change added it. One without a confirmed line is drawn dashed and marked "not confirmed". The order of messages stays the session's reading in every case; no line confirms it, and the key says so.

- Rejected, "as today: drawn normally, and the key says that order, cardinality and conditions are Claude Code's reading": a sequence diagram looks more authoritative than boxes and arrows, so a wrong one misleads more, and nothing would tell the reviewer which parts rest only on the session's reading.
- Rejected, "each of them must name its line, and the server refuses a diagram with one that does not": some true things have no single line (a reply, a relationship that exists only by a naming convention). Refusing those would push the session to point at a wrong line to get stored.

The cost that was accepted: more for the session to write per diagram, and a second line style in the key.

### Q10. In a sequence diagram only parts stand on lifelines

**Decision:** a participant is a part: a person, a process, a module, a database, a queue, an outside system. The function that is called goes on the message, with its line.

- Rejected, "parts by default; a function may be a participant when the session gives a reason": a reason is always available, so it turns into the next option.
- Rejected, "anything: parts, classes or functions": a sequence diagram of functions is "requestEvent calls approvalNow calls …", who calls who drawn sideways, which the reviewer asked to stop.

The cost that was accepted: a change inside one module has no sequence diagram at all. Its trigger did not fire; the change map and, on request, `calls` cover it.

## Routine choices

- **The session decides the diagram plan and draws; the reviewer does not confirm first (Q2).** The page shows which kinds were drawn, which were considered and not drawn, and why, with "Draw it anyway" on each kind not drawn. Rejected: a checklist to confirm before drawing (a step before anything appears, on every review), and a checklist only when signals and picks disagree (the page would behave differently from one review to the next). Accepted cost: a diagram the reviewer did not want is drawn once before they can say so.
- **`calls` is never drawn by default and still drawn on request (Q3).** "Who calls this function?" stays a fair question when one shared function changes, and the drawing code exists. Rejected: removing it, and keeping it as a kind with a strict trigger (it would creep back into most reviews).
- **The first cut is four kinds: `sequence`, `er`, `deployment`, `state` (Q4).** Built one at a time in that order. `activity`, `components`, `class` and `dataflow` wait until these four have been used on real changes. Rejected: `sequence` only, the three the reviewer named without `state`, and all eight. `state` is in because the test review already needed it and it reuses the layout the page has.
- **Deployment diagrams use a small set of generic shapes now, and a provider icon pack the reviewer installs later (Q5).** About seven shapes drawn for this tool (database, queue, storage, function, load balancer, gateway, person), with the service's name in words, nested as the provider nests things (region, network, zone, subnet). Rejected: no shapes at all, generic shapes with no later pack, and shipping the providers' own icons. Accepted cost: the first cut will not look like the diagrams AWS publishes.
- **The mock-up's work is built first, on today's diagrams (Q6).** Lines added and removed on each box, New for code that is wholly added, labels in full, the review's own state on the box, and the "Not drawn" list. Then the check, then the new kinds. Rejected: building it together with `sequence`, and building only the server's half first.
- **The server refuses an incomplete diagram plan and prints notation problems as advice (Q7).** Incomplete means a signal fired and the session neither drew that kind nor gave a reason. Notation problems are the points of C4's review checklist: a view without a title that says its type and scope, a box without a type, an arrow without a label or labelled "uses". The page shows the advice count beside the model's name. Rejected: advice only for both, and refusing both.
- **A change gets the change map and at most three more views (Q8).** Anything beyond is listed as not drawn ("over the limit") with "Draw it anyway". Rejected: one view per kind whose trigger fired, and dropping the change map when a standard kind is drawn.
- **An `er` diagram shows a touched table's keys and changed columns and folds the rest (Q11).** The fold reads "34 more columns" and opens with a click. A neighbouring table shows its name and the key the relationship uses. Rejected: every column of a touched table (buries the change), and only what changed (loses the keys, without which a relationship cannot be read). Accepted cost: the session must still read the whole table to count what it folds.
- **A `deployment` diagram shows the environments the changed files belong to (Q12).** When the change does the same to several, one diagram that names them all; when it differs between them, one each. Which environments a file reaches is the session's reading and is marked as such (Q9). Rejected: production only, and every environment the repository declares.
- **No Mermaid export is planned for now (Q13).** It is decided when the export to a GitHub pull request is designed. This was not the recommendation, which was a "Copy as Mermaid" with each kind as it is built; the reviewer chose to leave it out.
- **The `er` and `deployment` mock-ups are drawn from a real change in another repository (Q14, Q16).** Redwood (`~/Work/sumner/code/redwood`), commit `a52b031cb` of 2026-09-07, "feat(emailMarketing): implement email marketing agent job management", which has files under `prisma/migrations` and under `stacks/`. Only its title and file list were read when it was chosen; if it turns out a poor example, the fallback is two narrower Redwood commits, `b72944a38` (billing Phase 2B, Subscription Schedules) for `er` and `d8564c62b` (removes the unused `/api/revalidate` chain) for `deployment`. The mock-up is a local file, not a published page, because it shows another project's code. Rejected: made-up examples, and putting the choice off.
- **The session's model always draws the diagrams (Q15).** As today, at every effort level. Rejected: following the review's effort level (a Sonnet subagent at `read` and `check`), and the session deciding the plan while a Sonnet subagent draws.

## The catalogue

Each kind answers one question. A kind is drawn when the change calls for it; otherwise the page says it was not drawn and why. The first cut is the change map and the first four standard kinds.

| Kind | Standard | The reviewer's question | Drawn when the change… | Elements | What carries the overlay |
|---|---|---|---|---|---|
| change map | ours | What did this change touch, and how much? | Always: one, first. | The changed pieces and the unchanged neighbours needed to place them. | Every box. The "Not drawn" list sits under it. |
| `sequence` | UML sequence diagram (C4: dynamic diagram) | What happens at run time, in what order? | touches code on both sides of a boundary between processes or modules, or adds or changes a handler, endpoint, job or event. | Parts on lifelines (Q10); numbered messages (call, reply, asynchronous) naming the function and its line; `alt`, `opt`, `loop`, `par` blocks. | Each message and each part. |
| `er` | Entity-relationship, crow's foot | What did the data model become? | has migration files, schema files, `CREATE`/`ALTER`/`DROP TABLE`, or changed model or entity definitions. | Touched tables with keys and changed columns, the rest folded (Q11); neighbours by name and key; relationships with cardinality. | Each column and each relationship, added, changed or dropped. |
| `deployment` | C4 deployment diagram | Where does it run, and what changes in how it is deployed? | touches a Dockerfile, a compose file, Kubernetes or Helm files, Terraform, CloudFormation, CDK, SST or Pulumi code, serverless config, a platform file (`fly.toml`, `vercel.json`, a Procfile). | Nested nodes (provider, region, network, runtime), what runs in them, infrastructure between them, as generic shapes (Q5). The environments the change reaches (Q12). | Each node and each running instance. |
| `state` | UML state machine diagram | What states can this thing be in, and what moves it between them? | adds or removes a member of a status or state type, or changes a transition, a reducer, a guard on a status. | States, transitions labelled "event [condition]", start and end. | Each state and each transition. |
| `activity` (later) | UML activity diagram | What are the decisions and branches? | is mostly branching logic in one place, or the steps of a CI pipeline. | Actions, decisions, forks and joins, lanes. | Each action and branch. |
| `components` (later) | C4 context, container or component diagram | Which parts exist, which depend on which, and did a boundary move? | adds or removes a part, a dependency between two parts that had none, or an outside system. Not when the change stays inside existing parts along existing connections. | Typed parts with description and technology; labelled dependencies. | Each part and dependency. |
| `class` (later, on request) | UML class diagram | How do the types relate? | adds or reshapes a type hierarchy or an interface with its implementations. | Types, members, inheritance, composition. | Each type and member. |
| `dataflow` (later, on request) | Data flow diagram with trust boundaries | Where does data cross a line of trust? | touches authentication, permission checks, secrets, parsing of outside input, a new exposed endpoint or outside call. | Outside entities, processes, stores, flows, boundaries. | Each flow and boundary crossing. |

What is taken from each standard:

- **C4:** the notation rules. A title that says the diagram's type and scope; every element named, typed, described, with its technology; every arrow one direction, labelled with its intent, with the protocol where two processes talk; a key on every diagram. The deployment diagram (nested deployment nodes, instances, infrastructure nodes, one environment per diagram, provider icons allowed when the key explains them). Its review checklist is the notation check of Q7.
- **UML 2.5:** the sequence, state machine, activity and class diagrams.
- **Entity-relationship, crow's foot:** primary, foreign and unique keys; nullable; identifying and non-identifying relationships; cardinality on each end.
- **Data flow diagrams as used in threat modelling:** the trust boundary.
- **Cloud provider diagrams:** the provider's nesting of groups.

## Checking first

1. **The server looks at the files.** A fixed pass over the changed paths and the text of the hunks produces signals, each with the files that fired it ("schema: 2 files", "deployment: 1 file"). They go on the `visualize` request, and the page can show them before anything is drawn.
2. **The session decides.** Files show `er` and `deployment` reliably. Whether a change crosses a boundary (`sequence`) or moves a state (`state`) can only be seen by reading the code, so those come from the session. It writes the diagram plan: every kind of the catalogue that is built, drawn or not drawn, with a reason of one line.
3. **The server holds the plan to the signals** and refuses a plan that leaves a fired signal without a diagram or a reason (Q7).
4. **The page shows the plan** on top of Visualize. Each view names the trigger that fired. A kind that was not drawn, including one over the limit of Q8, has "Draw it anyway". The steer box stays.

## The change overlay

One convention for every kind, since no standard has one:

- Four states from git: new, changed, removed, not changed. Shown by colour and by a mark or line style, never by colour alone.
- Lines added and removed inside the element, counted by the server, on the element. A range that is wholly added is New (today New only means the file was added).
- A key on every diagram.
- The review's own state: a comment or finding on those lines, and whether the file is viewed.
- "Not drawn": changed lines no element covers, as a list of links into the code.
- "Not confirmed": a message, transition or relationship whose line the server could not confirm, drawn dashed (Q9).

## Build steps

Before each step that changes what the reviewer sees, a mock-up, as the reviewer asked ("draw me a sample first before making any change in the code"). The mock-up for step 0 exists.

0. The overlay on today's diagrams: line counts, New for a wholly added range, wrapped labels, the review's state, "Not drawn" (Q6).
1. The check: signals from the server, the diagram plan from the session, refusal of an incomplete plan, the plan on top of Visualize, the limit of four views, "Draw it anyway", `calls` on request only (Q2, Q3, Q7, Q8).
2. `sequence`, replacing `flow`. Mock-up from review #13 (one approval through page, server, `gr` and the session). This is also the trial of the page's own drawing (Q1).
3. `er`. Mock-up from Redwood `a52b031cb`.
4. `deployment`, with the generic shapes, after a short trial of a layout for boxes inside boxes. Mock-up from the same Redwood change.
5. `state`. Mock-up from review #13 (how a request ends).

## Verified facts

Read on 2026-10-09; sources are listed in the plan document.

- C4 has four core diagrams (system context, container, component, code) and three supporting ones (system landscape, dynamic, deployment). Its notation page requires a title with type and scope, typed and described elements with technology, one-directional labelled relationships, and a key. Its deployment diagram is scoped to one environment and allows provider icons when the key explains them. Its dynamic diagram is "based upon a UML communication diagram" and is to be used sparingly.
- UML 2.5 has fourteen diagram types, seven structural and seven behavioural.
- Mermaid: its C4 diagrams are marked experimental. Its sequence diagrams support `loop`, `alt`, `opt`, `par`, `critical`, `break`, numbering and participant types; the documentation shows no style for a single message, only `rect` to shade a region, and menus of links on a participant. A click that calls a function in the page is documented for flowcharts and needs `securityLevel: 'loose'`; the default, `strict`, turns clicks off. Its ER diagrams use crow's foot with `PK`, `FK`, `UK`.
- Other review tools draw one kind: CodeRabbit a Mermaid sequence diagram for pull requests that affect component interactions, Liam ERD an ER diagram from schema files, Pluralith a diagram of a Terraform plan with what is added, changed and destroyed.
- In this repository: the page has no diagram library (`guided-review/app/package.json` has no runtime dependencies and no diagram package among the build ones); the layout is `guided-review/app/web/src/graph.ts`, layered, top to bottom, with no nesting; the kinds are `'architecture' | 'flow' | 'calls'` in `guided-review/app/shared/types.ts`; `touched()` in `guided-review/app/server/review.mjs` already walks the hunks of a box's range, which is where line counts can be taken; a box's label is fitted to one line by `drawn()` in `guided-review/app/web/src/components/visual.tsx` while its second line already wraps.
- For review #13 (`HEAD~8` to `fb2fd7e`): 288 of 716 added lines sit inside a box with a line range; 143 of the uncovered ones are outside the new test file.
- Redwood has `prisma/schema.prisma` (4,314 lines), `prisma/migrations`, SST stacks in `stacks/`, `sst.config.ts`, a Dockerfile and compose files. Commit `a52b031cb` touches files under `prisma/migrations` and under `stacks/`.
- Code Diagram (codediagram.io), which the reviewer pointed at during the interview, is a VS Code extension for drawing a diagram by hand from selected code snippets. It generates nothing and has no standard notation and nothing about diffs. Its boxes hold the code itself with a title and a note. Read from its Marketplace listing, its Show HN thread and a screenshot the reviewer sent; the site itself did not answer.

## Choices made while writing this document (not asked; say if any is wrong)

- **Today's `architecture` kind stays until `components` is built.** `components` is not in the first cut, so `architecture` remains drawable, with the stricter trigger written into the drawing instructions (only when a part, a dependency or an outside system is added or removed).
- **Removed things are drawn**, struck through: a dropped column, a deleted message, a removed transition.
- **A redraw decides the plan again.** When the code changes after drawing, "Ask Claude Code to redraw them" produces a fresh diagram plan, not the old kinds redrawn.
- **Diagrams already stored keep showing as they are**, including stored `flow` and `calls` views.
- **A kind that is not built yet is not offered** in the plan or under "Draw it anyway".
- **Work stops after each build step** for the reviewer to look, as in the workspace rewrite.

## Risks

- **The drawing work is an estimate.** If the page's own drawing of `sequence` turns out much larger than expected, Q1's rejected third option (Mermaid as the renderer of checked data) is the fallback to look at again.
- **Boxes inside boxes.** `deployment` needs a layout the page does not have. The short trial in step 4 decides how it is done.
- **A wrong diagram in a trusted notation.** The dashed "not confirmed" style and the key are the guard (Q9); order is never confirmed.
- **Signals miss or misfire.** The file patterns are a first list and have not been run against real changes. A missed signal means the session alone decides that kind; a false one costs the session a line of reason.
- **Reading deployment from files.** A review pass never runs the code under review, so nothing like a Terraform plan is run. The diagram shows what the files declare, which can differ from what is deployed.
- **The example may not serve.** Redwood `a52b031cb` was chosen from its title and file list.
- **More for the session to read and write.** Up to four views with a line per element, on the session's model on each press (Q15).
- **The overlay fights the notation.** Colour already means something in some notations; the key has to carry it.

## Deferred

- **Mermaid export (Q13).** Reopened when the export to a GitHub pull request is designed.
- **Provider icon pack (Q5).** Reopened once the providers' licences are read. AWS's page says customers and partners may use the icons to create architecture diagrams; whether a tool may ship them was not confirmed.
- **`activity`, `components`, `class`, `dataflow` (Q4).** Reopened after the first four kinds have been used on real changes.

## Open threads

- **Code inside the boxes: answered no.** After the last question the reviewer sent a screenshot of Code Diagram, whose boxes hold the code itself, as "just an idea to throw in". When asking for the mock-ups on 2026-10-10 they settled it: "Do not include code but some that helps in understanding the code". So an element carries plain words: what it does and what this change did to it, on the element where it fits and in a panel under the drawing when it is clicked. The code stays in the Code pane.
- **Three things the mock-ups of 2026-10-10 showed, each needing the reviewer's word.** (1) Q9 draws what git cannot confirm dashed, but in a UML sequence diagram a dashed arrow is a reply; the mock-up uses dotted with a "not confirmed" tag. (2) Q11 shows a neighbouring table by name and key, but Redwood's `Company` relates to 33 tables; the mock-up draws only neighbours that are themselves touched. (3) Q12 draws one deployment diagram per environment when they differ, but production differed from staging and demo only by a private network; the mock-up draws one diagram and says the difference in a sentence.
- **The `er` mock-up uses the fallback commit.** Redwood `a52b031cb` adds one table with no relationships, too thin to show folding or relationships, so the database mock-up is drawn from `b72944a38` and the deployment mock-up from `a52b031cb`. The mock-ups are `docs/guided-review-diagram-standards-mockups.html` (review #13: the check, sequence, state) and `docs/guided-review-diagram-standards-mockups-redwood.local.html` (database, deployment; kept out of git by `.git/info/exclude`).
- **A reviewer's own scratch diagram.** The same tool is drawn by hand: the developer picks snippets and connects them as notes. A map the reviewer builds while reading would be a different feature from Visualize. Not part of this design; no decision was taken.
- **Whether a comment block directly above a drawn function counts as part of its box** for the "Not drawn" list. Raised with the mock-up; the session's suggestion was yes. Not answered.
