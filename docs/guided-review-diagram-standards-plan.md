# Guided review: diagrams that follow standards, chosen for the change

Status: the research and first plan, written on 2026-10-09. Its open decisions were settled in an interview the same night; what was decided is in `docs/guided-review-diagram-standards-design.md`, which wins where the two differ (for example, no Mermaid export is planned). Nothing is built.

## Summary

Today "Visualize this PR" draws three kinds of diagram that the tool made up: `architecture`, `flow` and `calls`. All three are boxes joined by arrows. The reviewer asked for something else: diagrams in the notations people already know (C4, UML, entity-relationship, deployment), and a first step that looks at the change and decides which of them it needs.

The plan in four sentences:

1. Visualize gets a catalogue of diagram kinds, each one a recognised standard that answers one question a reviewer has.
2. Before drawing, it checks the change against the catalogue: the server reports what it can see from the files, the session decides, and the page shows which kinds were drawn, which were considered and not drawn, and why.
3. Every kind keeps what makes a review diagram different from a documentation diagram: each element says what this change did to it, read from git, and a click shows its code.
4. What the mock-up showed (how much each box changed, New for new code, full labels, the "Not drawn" list) applies to every kind and is built first.

## Terms

- **Kind**: one type of diagram in the catalogue (`sequence`, `er`, `deployment`, …). Avoid: view type, template.
- **Standard**: the published notation a kind follows (UML sequence diagram, crow's foot, C4 deployment diagram).
- **Signal**: something the server can see in the changed files without understanding the code, which suggests a kind (a migration file suggests `er`).
- **Diagram plan**: the list of kinds for one change, each marked drawn or not drawn, with the reason. The session writes it; the page shows it.
- **Change overlay**: how a diagram shows what the change did to each element: new, changed, removed or not changed, and how many lines. No standard has one, so this part is ours.

## Why

The reviewer's words, shortened: "the visualization should be following some standards rather than just pasting who calls who and call it a day", "entity relationship diagram for db changes", "sequence diagrams", "architectural diagrams", "AWS architecture diagrams … even if the deployment is not on AWS it should still show what actually changed", and "when you click on visualize this PR it should first check out what kinds of diagram it should create and then create those diagrams".

The test review of 2026-10-09 (review #13) showed the same from the other side. Three models were asked independently what would make the diagrams more useful. All three said the `architecture` view only restated the file list and that the two `calls` views were a tangle. My own reading, not theirs: one of the `calls` views ("How can an approved request end, and what is refused?") was really a state machine drawn with the wrong notation.

## The rule every kind follows

A documentation diagram shows how a system is. A review diagram shows what a change did to it. So for every kind:

- **The session writes data, not a drawing.** Participants and messages, tables and columns, states and transitions, as JSON. No markup, no coordinates, no colours, no Mermaid source.
- **The server checks it against git**, as it does today: paths and lines must exist, and each element's status (new, changed, removed, not changed) and its line counts come from the diff, never from the session.
- **The page draws it** in the standard's notation, with the change overlay on top, the hover card, and the click that shows the element's code in the Code pane.

This matters because the obvious shortcut, letting the session write Mermaid text and having the page render it, loses exactly these things. Free text cannot be checked against git. And from Mermaid's own documentation: a sequence diagram has no style for a single message (a `rect` can shade a region), and a click that calls back into the page is documented for flowcharts only, with the security level lowered. Sequence diagrams document menus of links on a participant, which open a URL and cannot show code in the Code pane. Mermaid stays useful as an output format; see [How it is drawn](#how-it-is-drawn).

## The standards, and what is taken from each

| Standard | What it is | What is taken |
|---|---|---|
| **C4 model** (Simon Brown) | Four levels of structure (system context, container, component, code) and three supporting diagrams (system landscape, dynamic, deployment). It does not prescribe shapes or a tool. | The levels as the way to pick how far to zoom. Its notation rules: a title that says the diagram's type and scope; every element named, typed, described, with its technology; every arrow one direction, labelled with its intent (never "uses"), with the protocol where two processes talk; a key on every diagram. Its deployment diagram. Its review checklist becomes a check the server runs on each view. |
| **UML 2.5** | Fourteen diagram types, seven of structure and seven of behaviour. | Four of them: sequence, state machine, activity, class. C4's dynamic diagram is, in its own words, based on a UML communication diagram, and its sequence style is the same thing as a UML sequence diagram. |
| **Entity-relationship, crow's foot notation** | Tables, columns, keys, and relationships with how many on each end. | All of it: primary, foreign and unique keys; nullable; identifying and non-identifying relationships. |
| **Data flow diagram with trust boundaries** | The four classic elements (external entity, process, data store, data flow) plus a dashed line where the level of trust changes. Used for threat modelling, for example in OWASP Threat Dragon. | The trust boundary, as the thing to look at when a change touches authentication, permissions or input from outside. |
| **Cloud provider diagrams** (AWS and others) | The provider's icons and its nesting of groups: cloud, region, network, availability zone, subnet. | The nesting. It is the same idea as C4's nested deployment nodes, and C4 says provider icons are fine when the key explains them. The icons themselves are an open question (below). |
| **Mermaid** | Not a notation: a text format and renderer that covers most of the above (sequence, class, state, ER, flowchart, C4, architecture, and many others). GitHub and GitLab render it in comments. | An export format: any view can be copied out as Mermaid text. Two cautions from its documentation: its C4 diagrams are marked experimental, and its architecture diagrams are cloud-shape diagrams with icons, not C4. |

Looked at and not taken: UML's other ten types (use case, object, package, composite structure, profile, component as a separate kind, deployment as a separate kind, communication, timing, interaction overview) because each is either about requirements, not about a change, or says the same as a kind already in the list. BPMN and ArchiMate, which are for business processes and enterprise architecture. Mermaid's charts and planning diagrams (Gantt, pie, journey, mindmap and so on).

## The catalogue

Each kind answers one question. The trigger is what in a change calls for it. A kind whose trigger does not fire is not drawn, and the page says so.

| Kind | Standard | The reviewer's question | Drawn when the change… | Elements | What carries the overlay |
|---|---|---|---|---|---|
| `change-map` | ours (no standard has this) | What did this change touch, and how much? | Always: one, first. | The changed pieces and the unchanged neighbours needed to place them. | Every box: status and lines changed. The "Not drawn" list sits under it. |
| `sequence` | UML sequence diagram (C4: dynamic diagram) | What happens at run time, in what order? | touches code on both sides of a boundary between processes or modules (page and server, service and queue, service and an outside API), or adds or changes a handler, endpoint, job or event. | Participants with a type (person, process, database, queue, outside system); numbered messages (call, reply, asynchronous); `alt`, `opt`, `loop`, `par` blocks. | Each message and each participant. |
| `er` | Entity-relationship, crow's foot | What did the data model become? | has migration files, schema files, `CREATE`/`ALTER`/`DROP TABLE`, or changed model or entity definitions. | The touched tables and their direct neighbours; columns with type and keys; relationships with cardinality. | Each column and each relationship, added, changed or dropped. |
| `deployment` | C4 deployment diagram | Where does it run, and what changes in how it is deployed? | touches a Dockerfile, a compose file, Kubernetes or Helm files, Terraform, CloudFormation, CDK or Pulumi code, serverless config, a platform file (`fly.toml`, `vercel.json`, a Procfile). | Nested nodes (provider, region, network, runtime), the things running in them, and infrastructure between them (load balancer, DNS, queue). One environment per diagram. Any provider, or none. | Each node and each running instance. |
| `state` | UML state machine diagram | What states can this thing be in, and what moves it between them? | adds or removes a member of a status or state type, or changes a transition, a reducer, a guard on a status. | States, transitions labelled "event [condition]", start and end. | Each state and each transition. |
| `activity` | UML activity diagram (the flowchart) | What are the decisions and branches? | is mostly branching logic in one place: a new decision, a validation ladder, retry and fallback, or the steps of a CI pipeline. | Actions, decisions with their conditions, forks and joins, lanes for who acts. | Each action and each branch. |
| `components` | C4 container or component diagram | Which parts exist, which depend on which, and did a boundary move? | adds or removes a part (a service, a package, a module), a dependency between two parts that had none, or an outside system. **Not** when the change stays inside existing parts along existing connections. | Typed parts with a description and technology; labelled dependencies. Zoom level chosen by what moved: context, container or component. | Each part and each dependency. |
| `class` | UML class diagram (C4: code level) | How do the types relate? | adds or reshapes a type hierarchy or an interface with its implementations. Rare; C4 itself says this level is often not worth drawing. | Types with their members, inheritance, implementation, composition. | Each type and member. |
| `dataflow` | Data flow diagram with trust boundaries | Where does data cross a line of trust? | touches authentication, permission checks, secrets, parsing of outside input, a new exposed endpoint or a new outside call. | Outside entities, processes, stores, flows, and the boundaries. | Each flow and each boundary crossing. |

What happens to today's three kinds: `flow` becomes `sequence` (or `activity` when it is one actor's logic). `architecture` becomes `components`, with the strict trigger, so it stops restating the file list. `calls` is no longer drawn by default; it stays available when the reviewer asks "who calls this?". Diagrams already stored keep showing as they are.

Not a diagram, and left out: a changed API contract (OpenAPI, protobuf, GraphQL) reads better as a before-and-after table of endpoints than as a picture.

## Checking first: which kinds does this change need?

This is the "first check, then create" step. It fits onto what exists: a `visualize` request already reaches the session.

1. **The server looks at the files.** A cheap, fixed pass over the changed paths and the text of the hunks produces signals, each with the files that fired it: "schema: 2 files", "deployment: 1 file". It goes on the `visualize` request, and the page can show it before anything is drawn.
2. **The session decides.** Files can show `er` and `deployment` reliably. Whether a change crosses a boundary (`sequence`), moves a state (`state`) or moves a boundary (`components`) can only be seen by reading the code, so those come from the session. It writes the diagram plan: every kind in the catalogue, drawn or not drawn, with a reason of one line.
3. **The server holds the plan to the signals.** A signal that fired with no diagram and no reason is reported, the same way a wrong path is today.
4. **The page shows the plan** on top of Visualize: "Drawn: sequence (the approval now crosses page, server and session), state (a request can now end as withdrawn). Not drawn: er (no schema files changed), deployment (no deployment files changed)…". Each view names the trigger that fired. A kind that was not drawn has "Draw it anyway", and the steer box stays.

## The change overlay, and what the mock-up showed

No standard says how to show a change, so the tool has one convention for every kind:

- Four states from git: new, changed, removed, not changed. Shown by colour and by a mark or line style, never by colour alone. Removed things are drawn (a dropped column, a deleted message), struck through.
- Lines added and removed inside the element, counted by the server, on the element.
- A key on every diagram, as C4 requires.
- The review's own state: a comment or finding on those lines, and whether the file is viewed.
- "Not drawn": changed lines no element covers, as a list of links into the code.
- What git cannot confirm (the order of messages, a cardinality, a condition) is marked as the session's reading, as connection kinds are today. A message, transition or relationship can name the line it comes from; the server then confirms the line and whether the change added it.

Line counts, New for new code, full labels, the review's own state and "Not drawn" came out of the mock-up of 2026-10-09. They do not depend on which kinds exist, so they are step 0.

## How it is drawn

The standard is the notation, not the library. Two ways to put the notation on the page:

- **The page's own drawing code, as today.** The page has no diagram library; `graph.ts` lays out boxes in layers. A sequence diagram is a grid and needs no graph layout. State, activity and components fit the existing layout with new shapes. An ER diagram is the existing layout with tables for boxes and crow's-foot line ends. Deployment is the hard one: boxes inside boxes need a layout the page does not have.
- **Mermaid as the renderer of the checked data.** The page would turn the JSON into Mermaid text, let Mermaid draw it, then find the drawn elements again to put the overlay, the hover card and the click on them. That last part is per kind and depends on how each Mermaid version names its elements.

Recommendation: the page's own drawing for `sequence`, `er`, `state`, `activity` and `components`, and a short trial for `deployment` (own nested layout against Mermaid for that one kind). Separately, every view can be exported as Mermaid text. That gives the reviewer Mermaid where it is strongest, in a GitHub pull request, which fits the planned export to GitHub. This recommendation rests on an estimate of the drawing work, not on a trial; step 2 is where it is tested.

## Verified facts

Read on 2026-10-09, from the sources at the end.

- C4: the seven diagram types; the notation rules above; the review checklist (title, type, scope, key; every element named, typed, understood; every arrow labelled, direction matching); the deployment diagram's elements (nested deployment nodes, software system and container instances, infrastructure nodes), one environment per diagram, provider icons allowed with a key; the dynamic diagram is "based upon a UML communication diagram" and should be used sparingly.
- UML 2.5 has fourteen diagram types, seven structural and seven behavioural.
- Mermaid: C4 diagrams are marked experimental. Architecture diagrams exist since v11.1.0, with five built-in icons (`cloud`, `database`, `disk`, `internet`, `server`) and icon packs through Iconify. ER diagrams use crow's foot, with `PK`, `FK`, `UK`, and entities can be styled. Sequence diagrams support `loop`, `alt`, `opt`, `par`, `critical`, `break`, numbering and participant types; the documentation shows no styling of a single message, only `rect` to shade a region, and menus of links on a participant. A click that calls a function in the page is documented for flowcharts and needs `securityLevel: 'loose'`; the default, `strict`, turns clicks off.
- Other review tools draw one kind. CodeRabbit posts a Mermaid sequence diagram, on by default, for pull requests "that affect component interactions". Liam ERD draws ER diagrams from schema files (Rails `schema.rb`, Prisma, SQL). Pluralith draws a diagram from a Terraform plan and marks what is added, changed and destroyed.
- One study (ReviewVis, University of Zurich) drew the classes and methods of a change as a graph; nine developers in a company and two surveys (37 and 31 people) found it helped them navigate and understand a change.
- In this repository: the page has no diagram library (`app/package.json`), its layout is `app/web/src/graph.ts`, and the kinds are `'architecture' | 'flow' | 'calls'` in `app/shared/types.ts`.

## Not verified

- **AWS icon licence.** AWS's page says customers and partners may use the icons to create architecture diagrams. Whether a tool may ship them is not on that page; one secondhand source names a no-derivatives licence. Treat as unknown.
- **Mermaid's size in the page.** About half a megabyte when loaded on demand, from secondhand sources. Not measured here.
- **Click callbacks in Mermaid outside flowcharts.** The pages read for sequence and ER diagrams do not mention them; that is not proof there are none. The class and state pages were not read.
- **How much drawing code each kind needs.** Estimated from reading `graph.ts`, not tried.
- **How well the signals work.** The file patterns are a first list. They have not been run against real changes.
- **Reading deployment from files.** A review pass never runs the code under review, so no `terraform plan`. The diagram shows what the files declare, which can differ from what is deployed.

## Risks

- **Too many diagrams.** Nine kinds invite nine views. The triggers and the "not drawn, because" line are the guard; a cap on views per change (four?) may be needed.
- **A wrong diagram in a trusted notation.** A sequence diagram looks authoritative. The order of messages is the session's reading and has to be marked as such.
- **The overlay fights the notation.** Colour already means something in some notations. The key has to carry it.
- **More to write for the session.** Each kind needs its own drawing instructions; a long reference file gets skimmed.

## Decisions for you

1. **Data checked against git, or Mermaid text from the session?** Recommended: data, with Mermaid as an export. The cost is drawing code per kind; the gain is that every kind keeps status from git, line counts and click-to-code.
2. **Which kinds first?** Recommended: `sequence`, `er`, `deployment`, then `state`. `activity` and `components` after; `class` and `dataflow` only on request.
3. **Does the reviewer confirm the plan before drawing?** Recommended: no. The session decides, draws, and shows what it left out and why, with "Draw it anyway". The alternative is a checklist first, which adds a click before anything appears.
4. **Provider icons.** Recommended: none in the first cut; names in words on standard shapes, with the provider's nesting. Later, an icon pack the reviewer installs, once the licence is read.
5. **`calls`:** keep it on request only, or remove it?
6. **Is step 0 (the mock-up's changes) built first on today's kinds,** or folded into the first new kind?

## Steps, once decided

0. The overlay on today's kinds: line counts, New for a wholly added range, wrapped labels, "Not drawn", review state.
1. The check: signals from the server, the diagram plan from the session, the plan on top of Visualize. Works with today's kinds already.
2. `sequence`, replacing `flow`, with Mermaid export. This is also the trial of the page's own drawing.
3. `er`.
4. `deployment`, after the short layout trial.
5. `state`, then `activity`.
6. `components` with the strict trigger, replacing `architecture`. `class` and `dataflow` on request.

Before each new kind is built, a mock-up of it for a real change, as was done for step 0. Review #13 has a real sequence and a real state machine. This repository has no schema or deployment files, so `er` and `deployment` need an example from another repository, or one made up and marked as such.

## Sources

- C4 model: https://c4model.com/ , https://c4model.com/diagrams/notation , https://c4model.com/diagrams/checklist , https://c4model.com/diagrams/deployment , https://c4model.com/diagrams/dynamic
- UML 2.5 diagram types: https://uml-diagrams.org/uml-25-diagrams.html
- Mermaid: https://mermaid.js.org/config/usage.html , https://mermaid.js.org/syntax/sequenceDiagram.html , https://mermaid.js.org/syntax/entityRelationshipDiagram.html , https://mermaid.js.org/syntax/architecture.html , https://mermaid.js.org/syntax/flowchart.html , https://mermaid.js.org/syntax/c4.html
- AWS Architecture Icons: https://aws.amazon.com/architecture/icons/
- OWASP Threat Dragon, threat model diagrams: https://owasp.org/www-project-threat-dragon/docs-1/diagrams
- CodeRabbit walkthroughs: https://docs.coderabbit.ai/pr-reviews/walkthroughs
- Liam ERD: https://dev.co/databases/open-source/liam
- Pluralith: https://www.pluralith.com/
- ReviewVis, "Graph-based visualization of merge requests for code review": https://www.zora.uzh.ch/entities/publication/7e55e778-46a1-4a5c-8aca-b776ce1523dd/full
