---
name: council
description: Independent multi-model review of a change. Three Claude reviewers, each with its own angle and a fresh context, review rounds until the change meets a fixed bar; then Codex (OpenAI) gives one final verdict. Scores are computed from verified findings and a pass/fail rubric, not taken from the models. Trigger when the user says "council" or asks for a council review.
---

# Council

Derived from t3dotgg/tstack's council skill, with two changes: reviews are
fully independent, and scoring is computed by you from verified findings and a
rubric rather than asked of the models.

You are the orchestrator. Reviewers find problems. You verify them, score
them, fix what is worth fixing and decide when to stop.

## 0. Prepare

Before the first round, address outstanding PR comments, fix known issues and
run the relevant checks, so the council reviews the current state, not
problems you already know about. If the user wants to discard the
implementation and explore new ideas, skip fixes to code being replaced.

Read the project's CLAUDE.md. Its rules (build locks, where builds may run,
what may not be committed) bind every reviewer, and its conventions feed the
rubric's project check.

If the change produces something runnable (a binary, a CLI, an app, a
server), build it once yourself, following the project's build rules, and put
its path or launch command in the brief's **Target**. Reviewers do not build.
Rebuild after fixes, before each new round.

## 1. Write the brief once

Write one brief to a file in your scratchpad. Every reviewer in every round
gets this same text. Only the **Angle** line differs between reviewers, and
only the **Target** line between rounds. It contains exactly:

- **Target:** the commit range, branch or `git diff` command, the repository
  path, and the built binary or launch command if there is one.
- **Goal:** the user's own words for what the change should do, quoted
  verbatim, and/or paths to the spec or plan. Never your summary.
- **Read first:** paths only (CLAUDE.md, the spec, relevant docs). No excerpts
  chosen by you.
- **Angle:** this reviewer's focus (section 2).
- **Rules:** read-only; do not edit, commit or push; anything you run follows
  the project's CLAUDE.md; do not read the PR discussion, review comments or
  commit messages of fix commits; report findings and rubric checks in the
  format below; do not give an overall score.
- The finding format, severity definitions and rubric checks (sections 3 and
  4), copied in full.

The brief **never** contains:

- your opinion, hypothesis or what you think the weak spots are
- what you already fixed, known issues, or PR comments
- any reviewer's output, from this round or an earlier one
- the decisions log (section 5)

If you catch yourself wanting to add "pay attention to X", don't. That is what
independence protects against.

## 2. The reviewers

Default panel, unless the user names others:

| Reviewer | Model | Angle |
| --- | --- | --- |
| Correctness | Opus | Bugs: wrong results, crashes, races, data loss, broken edge cases, error handling. Trace the code paths the change touches. |
| Hostile user | Sonnet | Use it as an adversarial user with only the binary, the docs and the help text: round trips, destructive verbs, odd inputs, isolation, claims in the help taken literally. With no binary in Target, attack the interface on paper instead: the inputs, docs and help a user would rely on, traced through the code. |
| Design and scope | Fable | Fit with the codebase's patterns and conventions, simplicity, naming, docs and tests that should have changed, and anything beyond the goal (scope creep). |

- Start all three in parallel with the Agent tool, each with its `model` set
  and the brief as its whole prompt. Use a fresh agent for every reviewer in
  every round. Never continue an earlier reviewer with SendMessage.
- Do not use `fork`: a fork inherits your context, which defeats the point.
- If a model is unavailable, tell the user. Do not swap in another model
  silently.

While they run, do not edit files in the checkout they are reading. Do not
wait idle either: verify each result as it arrives (section 5).

## 3. Finding format and severity

Each finding must have:

- `id` (reviewer initial + number, e.g. `C3`)
- `severity`: one of the levels below
- `file:line`
- `claim`: one sentence
- `failure scenario`: concrete input or state, then the wrong outcome
- `evidence`: the code, command or output that shows it

Severity, by definition, not by feel:

| Severity | Definition | Deduction |
| --- | --- | --- |
| Critical | Data loss or corruption, a security hole, or a crash or hang on a normal path. | 4 |
| Major | Wrong behaviour a real user will hit, a broken documented promise, or a missing test for the core of the change. | 2 |
| Minor | An edge case, a misleading message, unclear code that will cause a later bug. | 0.5 |
| Nit | Style or taste. Recorded, never scored. | 0 |

A finding without a failure scenario is a nit, whatever severity it claims.

## 4. Rubric checks

Each reviewer also answers every check with `pass`, `fail` or `n/a`, and gives
evidence for every `fail`:

1. **Goal met:** the change does what the Goal says, fully.
2. **Tests:** the new behaviour is covered by tests, and the tests that exist
   pass (or the reviewer says it could not run them).
3. **Scope:** nothing beyond the Goal was added or changed.
4. **Docs:** docs, help text and changelogs match the new behaviour.
5. **Project rules:** the rules in CLAUDE.md that apply to this change are
   followed (e.g. a parity rule, a test rule, naming).

The user may add or replace checks for a given run; use theirs.

## 5. Verify, log and score

For every finding and every `fail`:

1. **Verify** it against the code yourself: read the lines, run the repro if
   it is cheap and allowed. Mark it `confirmed` or `rejected` (with the
   reason). When two reviewers raise the same issue, group them under one
   issue: it is fixed once, but counts against every reviewer that raised it,
   so scores never depend on who reported first.
2. **Check the decisions log.** Keep a log in your scratchpad of findings
   declined, with the reason. A new finding that matches a logged decision is
   marked `already decided` and is not scored. Reviewers never see this log;
   the filtering is yours.
   You may decline Minor findings and nits yourself. Declining a confirmed
   **Critical or Major needs the user's OK**; until they give it, it stays
   open and the bar is not met.
3. **Score** each reviewer from the confirmed issues it raised:
   `score = max(0, 10 − sum of deductions)`, rounded to one decimal.
4. A **rubric check fails** for the round if any reviewer's `fail` on it is
   confirmed.

**The bar:** no confirmed Critical or Major findings left open, and every
rubric check `pass` or `n/a`. Scores show the trend. The bar decides.

Never invent a score. A reviewer that returned nothing usable gets `no result`.

## 6. Fix and repeat

- Fix the confirmed findings you agree with. For the ones you don't, add them
  to the decisions log with the reason (Critical and Major only with the
  user's OK, section 5), and tell the user.
- Run the relevant checks after fixing.
- A fresh round means three fresh agents with the same brief (the target may
  now be a newer commit or diff). One full pass of all three reviewers is one
  round.
- **Round cap: 3 Claude rounds**, unless the user set another. If the bar is
  still not met after the cap, stop and list what remains for the user.
- **Fight scope creep.** A finding asking for something beyond the Goal is
  `out of scope`: record it as a follow-up, do not build it, do not score it.

## 7. Final verdict: Codex

Once the Claude rounds meet the bar, **ask the user** whether to run the Codex
final verdict, unless they already said to run it or skip it. It costs their
Codex subscription, so it runs once, not each round.

Codex gets the same brief, with this Angle: "Final verdict. Review the whole
change for any reason it should not ship: correctness, design, scope, tests
and docs." It gets none of the Claude findings or the decisions log.

Run it in the background, read-only, without saving the session:

```bash
codex exec -s read-only --ephemeral -C "<repo>" -o "<scratchpad>/codex-verdict.md" - < "<scratchpad>/brief-codex.md"
```

Add `-m <model>` only if the user named one. If `codex` is missing or not
logged in, tell the user. Do not substitute another model.

Verify and score its findings exactly as in section 5. If it finds a confirmed
Critical or Major, or a rubric check fails, **ask the user** what to do (fix
and run another Claude round, fix and re-run Codex, or accept), unless they
told you in advance.

## 8. Report

If the work ends in a pull request, put this in the PR description, before the
closing model and harness line. Edit the description; do not post a comment.

```markdown
## Council review

Rounds: 2 Claude + Codex final verdict

| Reviewer | Round 1 | Round 2 | Final |
| --- | --- | --- | --- |
| Correctness (Opus) | 6.0 | 10.0 | |
| Hostile user (Sonnet) | 7.5 | 9.5 | |
| Design and scope (Fable) | 8.0 | 10.0 | |
| Codex | | | 9.5 |

| Rubric check | Round 1 | Round 2 | Final |
| --- | --- | --- | --- |
| Goal met | pass | pass | pass |
| Tests | fail | pass | pass |
| Scope | pass | pass | pass |
| Docs | fail | pass | pass |
| Project rules | pass | pass | pass |

Scores are 10 minus deductions for confirmed findings (Critical 4, Major 2,
Minor 0.5). Rejected: 5. Already decided: 2. Out of scope, as follow-ups: 1.
```

In both cases, also list:

- every **rejected Critical or Major**, with why you rejected it (you judged
  findings against your own code, so the reader must be able to check you)
- every **waived Critical or Major** (declined with the user's OK), with the
  reason

With no PR, give the tables and those lists in your final reply, followed by:

- confirmed findings fixed, by id, one line each
- other findings not fixed and why
- out-of-scope follow-ups
- where reviewers disagreed and how you settled it
