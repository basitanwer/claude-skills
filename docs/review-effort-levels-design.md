# Review effort levels for guided-review: design

`/guided-review` gets an `--effort` argument with three levels, `read`, `check` and `bugs`. Each level does everything the one below does, and more: `read` posts the walkthrough, `check` adds a fact check, `bugs` adds a hunt for defects. `read` and `check` run on Sonnet through a subagent; `bugs` runs on the session's model. With no argument a review runs at `check`. The level is stored with the review, shown in the page, and can be raised or lowered later. This document records every decision from the design interview of 2026-10-06 and 2026-10-07 (17 questions, all answered). Nothing in it is built yet.

## Terms

- **Effort level**: how much work the Claude Code session puts into a review, chosen with an argument to `/guided-review`. Avoid: mode, depth, tier.
- **read**: the lowest effort level. The session reads the change and posts the walkthrough, nothing else. Runs on Sonnet. Avoid: low, summary mode.
- **check**: the middle effort level and the default. `read`, plus a fact check of the walkthrough, of what the change says about itself, and of docs anywhere in the repository that describe the changed behaviour. Runs on Sonnet. Avoid: medium, verify.
- **bugs**: the highest effort level. `check`, plus a hunt for defects in the change. Runs on the session's model. Avoid: high, deep, full.
- **Session's model**: the model the Claude Code session that runs `/guided-review` is already on. Avoid: main model, big model.
- **Fact check**: checking a statement (in the walkthrough, a comment, a doc, a spec) against what the code actually does. Avoid: verify, validate.

## Why

The reviewer wants to choose how much a review costs and how far it goes. In their words: "Read and post information / Fact check everything and docs / Find bugs. And lower effort should be pointed to sonnet." Today `/guided-review` has no levels: the session's model writes the walkthrough and posts whatever findings it comes across, at one price, every time.

## Locked decisions

These are hard to reverse, surprising without their reasons, and were real trade-offs.

### Which levels run on Sonnet (Q3)

**Decision:** `read` and `check` run on Sonnet. Only `bugs` stays on the session's model.

A skill cannot change the model of the session it runs in. The session hands the work to a subagent started on Sonnet.

- Rejected, "only the lowest level on Sonnet": this was the recommendation. The argument for it was that a wrong "the docs match the code" costs the reviewer more than the saving, because they stop looking there. The reviewer chose the cheaper arrangement anyway: the fact check is priced like the walkthrough, and the session's model is kept for the bug hunt.
- Rejected, "`check` on Sonnet with the session's model checking each finding before it is posted": it keeps most of the saving but adds a second pass and a second place for things to go wrong.

What follows from it: nothing on the session's model looks at a `check` review before the reviewer does (see Risks).

### The bugs level only reads (Q14)

**Decision:** the `bugs` level never runs anything. A finding is confirmed by reading the code again and naming the input that breaks it.

- Rejected, "it may run the project's existing tests": running the code under review means running code nobody has reviewed, on the reviewer's machine, with their credentials in reach. A test script on somebody else's branch can do anything.
- Rejected, "it may also write and run a throwaway reproduction outside the repository": the same objection, and it adds writing files.

The cost that was accepted: some findings stay "this input should break it" where a run would have said "it does", and a defect that only shows at run time (timing, real data) is missed.

## Routine choices

- **The levels add up (Q1).** Each level does everything the level below does. Rejected: picking exactly one kind of work, and picking any mix. Fact checking needs the reading anyway, and one dial is easier to explain than a set of switches. Accepted cost: a bug hunt cannot be had without the fact check.
- **`read` posts the walkthrough only (Q2).** What changed and why, grouped by purpose: title, summary, sections with narration and small diagrams, notes per file. No comments, no open questions for the author, no spec check. Rejected: adding neutral "look here" notes, and adding open questions; both read like findings from a level that has not earned that trust. Accepted cost: nothing points at the risky parts.
- **The argument is `--effort read | check | bugs` (Q4).** Each name says what that level adds. Rejected: `low | medium | high` (the recommendation, for being the words Claude Code's `/code-review` uses), and accepting both vocabularies. Because the names do not say that the levels add up, the terminal and the page say what a level covers each time (for example "check: walkthrough and fact check, on Sonnet").
- **The fact check reaches the whole repository's docs (Q5).** It checks three rings of statements against the code: what the review itself says (every statement in the walkthrough, before it is posted); what the change says about itself (comments, docstrings and docs inside the diff, the commit messages, the spec or plan); and docs anywhere in the repository that describe the changed behaviour, even ones the change did not touch. Accepted cost: a search of the repository's docs on every `check` run.
- **The default is `check` (Q6).** A plain `/guided-review` gives a fact-checked walkthrough on Sonnet. Rejected: `read` as default, `bugs` as default (which would keep today's behaviour on the session's model), and asking each time. Accepted cost: a plain `/guided-review` no longer hunts for bugs and no longer runs on the session's model; that needs `--effort bugs`.
- **Fact check findings go in two places (Q7).** A "Fact check" list in the walkthrough is the complete record: one row per statement that does not hold, saying where the statement stands and which changed line contradicts it, each row a jump to that line. In addition, every finding that has a line in the diff gets a note beside that line. Accepted cost: a finding inside the diff appears twice, and the two have to stay in step when the walkthrough is updated.
- **`bugs` hunts, then checks (Q8).** The session reads the change, its callers and its tests, then goes back over each finding, reads the code again, names the input that breaks it, and posts only the findings that hold. Rejected: one pass, and several independent hunters (which could become what `bugs` does above a size threshold later). Accepted cost: about one more read of the code per finding.
- **The level is remembered (Q9).** It is stored with the review. Resuming a review and updating its walkthrough use the stored level. Naming a higher level later adds the missing work (a review at `read` gets its fact check); nothing is redone.
- **A lower level named later applies from then on (Q10).** Later updates run at the lower level. Nothing already posted is removed. Accepted cost: bug findings from an earlier run can be older than the walkthrough beside them, which the page has to show.
- **Questions and applying comments stay with the session's model (Q11).** The level covers the review pass only: the walkthrough, the fact check, the bug hunt. A question on a line, a follow-up, and comments sent to be addressed (which can edit code) are always handled by the session, at every level. By the same rule, a "Visualize this PR" request is drawn by the session. Accepted cost: a `read` review is not Sonnet-priced end to end.
- **The level names the model (Q12).** `read` and `check` always run on Sonnet and `bugs` always on the session's model, whatever that model is, including a session that is itself on Sonnet or on Haiku. If a Sonnet subagent cannot be started, the session does the work itself and says so. The terminal says which model each level ran on.
- **The page shows the level, read only (Q13).** The walkthrough says its level and model (for example "check · Sonnet"), the review list shows the level, and bug findings from an earlier state say so. The page gets no control for choosing the level; that stays an argument.
- **Docs that were already wrong are reported apart (Q15).** The Fact check list has two groups: "made false by this change" and "was already false". Only the first group gets notes beside the code. Telling them apart means checking each statement against the code before the change as well as after.
- **An update covers only what changed (Q16).** After new commits, the walkthrough is updated for the delta, the fact check is run again for statements about changed code, and the bug hunt covers the delta and its callers. Earlier findings stay, marked with the state they were found at.
- **The subagent posts its own result (Q17).** At `read` and `check` the Sonnet subagent runs `gr annotate` and `gr comment` itself and reports one line to the session. The session reads the walkthrough from the review when the reviewer asks their first question. Rejected: handing the result back for the session to post, which would spend the saving on the session's model reading everything Sonnet wrote.

## Verified facts

Established by reading the code, not by asking.

- **A comment can only be anchored in the diff or in an attached spec or plan.** The server refuses a comment on a line of a file that did not change (`makeAnchor` in `guided-review/app/server/review.mjs`). So a fact check finding about a README outside the diff cannot be a comment on that README's line. This is why the Fact check list exists (Q7).
- **The walkthrough already has a list of this kind.** `planMap` (acceptance, steps, deviations) is stored with the walkthrough, reconciled by the server and shown in the Spec & plan tab with jumps to sections. The Fact check list can follow its shape.
- **A review has nowhere to keep a level today.** `SessionMeta` in `guided-review/app/shared/types.ts` holds `repo`, `pair`, `direct`, timestamps and `archived`. The level needs a new field, and the review state needs to record what was done at which level and at which commit.
- **`gr review` parses its own options** (`--base`, `--freeze`, `--direct`, `--new`, `--resume`, `--list`, `--force`) in `guided-review/scripts/gr.mjs`. `--effort` is one more, and `SKILL.md` tells the session to pass the user's arguments through unchanged.
- **The delta since the last walkthrough already exists.** `gr drift` prints the commits and the exact diff since the reviewed or approved state, and a walkthrough request from the page carries an `update` flag.
- **Whatever is posted is checked against git, whoever posts it.** Walkthroughs are reconciled and anchors validated on the server, so a subagent posting directly (Q17) passes the same checks as the session.
- **A subagent can be started on a named model.** The session's Agent tool takes a model (Sonnet among them). That is the only way a skill can point work at Sonnet.
- **The skill's rule today is "read-only by default":** reviewing never edits repository files. It says nothing about running them; Q14 settles that for the `bugs` level.

## Risks

- **A `check` review is Sonnet's work, unseen by the session's model.** The fact check's verdicts are only as good as Sonnet's reading, and the default level is `check`. The page naming the level and model on every walkthrough (Q13) is what keeps this honest; it must not be dropped as polish.
- **The names hide that the levels add up.** `--effort bugs` reads as "bugs only". Help text, the terminal line on open, and the page have to say what each level includes.
- **The fact check can be noisy on a repository with neglected docs.** The "was already false" group (Q15) may be long. It needs a cap or folding in the page, or reviewers will stop opening the list.
- **Telling "made false by this change" from "was already false" doubles part of the work.** Each suspect statement is checked against the code before and after the change.
- **Findings in two places can drift apart.** The Fact check list and the notes beside the code (Q7) are written separately. An update that rewrites the list must also retire or refresh the notes.
- **A narrow bug hunt on an update can miss a defect where old and new code meet.** Q16 includes the delta's callers for this reason; how far "callers" reaches is not specified.
- **Old bug findings next to a newer walkthrough (Q10, Q16).** They must carry the commit they were found at, or they read as current.
- **The first question in a `read` or `check` review is slower.** The session has not seen the walkthrough (Q17) and reads it from the review first.
- **On a Haiku session, `read` and `check` cost more than the session's own model, and `bugs` runs on a model that is weak for it (Q12).** The terminal line naming the model per level is the only warning.
- **Reading only (Q14) limits what `bugs` can confirm.** Run-time defects are out of reach by design.

## Deferred

Nothing was deferred.

## Open threads

- **Several hunters for large changes.** Q8 rejected independent reviewers for now and noted they could become what `bugs` does above a size threshold. No threshold was discussed.
- **A fourth level.** In the Q3 thread the reviewer asked what the levels should be; the answer was three, mapped onto the three things they named, and no fourth. Nothing was decided about ever adding one.
- **How the page presents a finding from an earlier state.** Q13 says such findings "say so"; the wording and placement were not designed.
- **What `--effort` does on `--resume` with the same level.** Raising (Q9) and lowering (Q10) are settled; naming the level the review already has is presumably a no-op, but it was not asked.

## Build notes

Where the decisions land, for whoever builds this:

- `guided-review/SKILL.md`: the `--effort` argument and its default; what each level does; that `read` and `check` are handed to a Sonnet subagent that posts its own result and reports one line; that `bugs` is done by the session, hunt then check, reading only; that questions, apply requests and diagrams are always the session's; the fallback when a Sonnet subagent cannot be started; the one terminal line naming level and model.
- `guided-review/scripts/gr.mjs`: `gr review --effort read|check|bugs` (stored on create, raised or lowered on resume, printed on open and in `gr state`); the level in walkthrough request events so an update from the page runs at the stored level; a way to store the Fact check list (in the walkthrough JSON, next to `planMap`).
- `guided-review/app/shared/types.ts` and `app/server`: the level on the review; per level, the commit it was last done at; the Fact check list (statement, where it stands, the contradicting line, group "made false by this change" or "was already false"), reconciled against git like the rest of the walkthrough; the commit a bug finding was found at.
- `guided-review/app/web`: level and model on the walkthrough, level in the review list, the Fact check list with jumps, the earlier-state mark on findings.
- `guided-review/references`: `cli.md`, `walkthrough-schema.md`, `feature-matrix.md`.
