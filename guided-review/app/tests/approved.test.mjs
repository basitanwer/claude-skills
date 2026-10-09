// Approving in the page tells the session: the approval is recorded and an `approved`
// request is made, which the session answers with a summary of the review. The summary
// is an answer like a question's, so the reviewer can reply to it and the reply reaches
// the session as a follow-up. A session that approves with `gr approve` makes no request.
// A reply may be the reviewer's yes for the pull request, so its event says what the
// approval is worth by then (withdrawn, or the code changed), and an approval is finished
// by its answer only.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { git, makeBridge, makeFixture, write } from './helpers.mjs'

let b; let fx; let sid; let l; let r1; let r2; let f1
const S = () => ['--session', String(sid)]
const state = async () => (await b.rpc('loadSession', sid)).state
const approvedRequests = async () => (await state()).requests.filter((r) => r.kind === 'approved')
const fromPage = (note, id = sid) => b.rpc('approve', id, { notify: true, ...(note == null ? {} : { note }) })
const delivered = (id, session = sid) => l.next((e) => e.type === 'request' && e.id === id && e.session === session)
const short = (sha) => sha.slice(0, 7)

before(async () => {
  b = await makeBridge(); fx = makeFixture()
  sid = b.json(fx.dir, 'review', 'main..feature').sessionId
})
after(async () => { await l?.kill(); b.stop(); fs.rmSync(fx.root, { recursive: true, force: true }); fs.rmSync(b.home, { recursive: true, force: true }) })

test('gr approve, run by the session on the user\'s word, records the approval and makes no request', async () => {
  const said = b.gr(fx.dir, 'approve', '--confirmed-by-user', ...S())
  // ...and says what the session then owes, since no request will
  assert.match(said, new RegExp(`makes no request: post the summary of the review yourself \\(gr note "…" --session ${sid}\\).+SKILL\\.md, "When the reviewer approves"`))
  const st = await state()
  assert.deepEqual([st.approvals.length, st.approvals[0].sha, st.requests.length], [1, fx.head, 0])
  assert.deepEqual(b.json(fx.dir, 'state', ...S()).approvals, [], 'an approval given in the terminal has no request to list')
  // approving that state from the page now records nothing new, so there is nothing to tell:
  // the answer names no request, which is how the page knows the note went nowhere and keeps it
  const again = await fromPage('again')
  assert.equal('request' in again, false)
  assert.deepEqual([again.approvals.length, (await state()).requests], [1, []])
  b.gr(fx.dir, 'unapprove', ...S())
  assert.deepEqual((await state()).approvals, [])
})

test('an approved request cannot be made without an approval', async () => {
  await assert.rejects(b.rpc('requestCreate', sid, { kind: 'approved', text: 'please summarize' }), /unknown request kind approved/)
  assert.deepEqual((await state()).requests, [])
})

test('approving in the page makes one pending approved request with the commit and the note; withdrawing cancels it', async () => {
  const st = await fromPage('  Looks good.\nIs J used anywhere?  ')
  assert.equal(st.requests.length, 1)
  const r = st.requests[0]
  assert.equal(st.request, r.id, 'the answer names the request the approval made')
  assert.deepEqual(Object.keys(r).sort(), ['approval', 'createdAt', 'id', 'kind', 'progress', 'status', 'text'])
  assert.deepEqual([r.kind, r.status, r.text], ['approved', 'pending', 'Looks good.\nIs J used anywhere?'])
  assert.deepEqual(r.approval, { sha: fx.head, hash: st.approvals[0].hash, uncommitted: false })
  assert.equal(r.createdAt, st.approvals[0].at, 'the approval and its request are one moment')
  // the same state approved again: still one approval, still one request
  assert.equal('request' in await fromPage('a second click'), false, 'no request for the second click: its note is not sent')
  const again = await state()
  assert.deepEqual([again.approvals.length, again.requests.length, again.requests[0].text], [1, 1, 'Looks good.\nIs J used anywhere?'])
  // nobody has picked it up; with the approval gone, no summary is owed
  const off = await b.rpc('unapprove', sid)
  assert.deepEqual([off.approvals.length, off.requests[0].status, off.requests[0].error], [0, 'cancelled', 'approval withdrawn'])
  assert.ok(off.requests[0].finishedAt)
  r1 = off.requests[0]
})

test('the listener is handed the approval with what the summary needs: what was approved and the review counted', async () => {
  b.gr(fx.dir, 'viewed', '--file', 'src/a.ts', ...S())
  b.gr(fx.dir, 'comment', '--file', 'src/a.ts', '--line', '2', '--expect', 'return 2', '--finding', 'bug', '--text', 'Callers compare against 1.', ...S())
  const mine = await b.rpc('commentAdd', sid, { anchor: { kind: 'diff', file: 'src/b.ts', line: 2 }, text: 'Why 43?', author: 'user', status: 'queued' })
  // a reply of the reviewer's that is not sent yet: pending in the page, like the comment
  const note = (await state()).comments.find((c) => c.finding === 'bug')
  await b.rpc('commentUpdate', sid, note.id, { reply: { text: 'They do not: see b.ts.', author: 'user' } })
  // an untracked file the reviewer left out of the review: not one of its files
  write(fx.dir, 'scratch.txt', 'not part of the change\n')
  await b.rpc('saveUiState', sid, { fileExcluded: { 'scratch.txt': true } })
  l = b.listener(fx.dir)
  await l.next((e) => e.type === 'ready')
  const st = await fromPage('Ship it.')
  r2 = st.requests.at(-1)
  assert.deepEqual([st.requests.length, r2.kind, r2.status, r2.text, r2.id === r1.id], [2, 'approved', 'pending', 'Ship it.', false], 'a new approval after a withdrawn one is told again')
  const ev = await delivered(r2.id)
  const files = (await b.rpc('loadSession', sid)).files
  const inReview = files.filter((f) => !f.excluded).length
  assert.deepEqual(files.filter((f) => f.excluded).map((f) => f.path), ['scratch.txt'])
  assert.deepEqual(Object.keys(ev), ['type', 'session', 'id', 'kind', 'resumed', 'text', 'approved', 'compare', 'base', 'review', 'do'])
  assert.deepEqual([ev.kind, ev.resumed, ev.text], ['approved', false, 'Ship it.'])
  assert.deepEqual(ev.approved, { sha: fx.head, uncommitted: false, at: r2.createdAt, current: true, withdrawn: false })
  assert.deepEqual([ev.compare, ev.base], [{ ref: 'feature', kind: 'branch' }, { ref: 'main', kind: 'branch' }])
  assert.deepEqual(Object.keys(ev.review), ['countedAt', 'files', 'sections', 'comments', 'outcomes', 'openQuestions', 'bugFindings', 'factCheck', 'effort'])
  assert.ok(ev.review.countedAt >= ev.approved.at && !Number.isNaN(Date.parse(ev.review.countedAt)), 'the counts say when they were taken')
  // the page's "Files viewed 1 / n": the excluded file is not one of the n
  assert.deepEqual(ev.review.files, { inReview, viewed: 1, changedSinceViewed: 0, excludedUntracked: 1 })
  assert.equal(ev.review.sections, null, 'no walkthrough, so no sections to count')
  // the page's "Pending 2" (the comment and the thread with the unsent reply) and "Notes from Claude 1"
  assert.deepEqual(ev.review.comments, { threads: 2, pending: [mine.id, note.id], unsentReplies: [note.id], awaitingOutcome: [], byStatus: { note: 1 } })
  assert.deepEqual([ev.review.outcomes, ev.review.openQuestions, ev.review.bugFindings, ev.review.factCheck], [{}, 0, { total: 1, byStatus: { note: 1 } }, null])
  assert.equal(ev.review.effort.level, 'check')
  assert.deepEqual(ev.review.effort.parts.map((p) => [p.part, p.included, p.done]), [['walkthrough', true, false], ['fact check', true, false], ['bug hunt', false, false]])
  // how to complete it, and the pull-request step for a branch
  assert.match(ev.do, new RegExp(`gr answer ${r2.id} --session ${sid} --text "…"`))
  assert.match(ev.do, /only the answer completes this request/)
  assert.match(ev.do, /answer the note they left, which is never a yes for GitHub/)
  // the pull request is listed by its head branch (a name is never read as a number), with what tells whether it is the code that was approved
  assert.match(ev.do, /the pull request question of .+SKILL\.md \("When the reviewer approves", part 2\)\. Before answering, in the repository, read-only: gh pr list --head feature --state all --json number,title,url,state,isDraft,author,reviewDecision,headRefOid,headRefName,baseRefName,isCrossRepository\./)
  assert.match(ev.do, new RegExp(`Approving it on GitHub is offered only when its headRefOid is ${fx.head} and it is not their own; otherwise the comment only`))
  assert.match(ev.do, /NEVER post to GitHub without that explicit yes, and never without "Before anything goes to GitHub"/)
  assert.equal((await approvedRequests()).at(-1).status, 'running')
  // gr wait's lines for the same request say the same numbers
  const block = b.gr(fx.dir, 'wait', '--timeout', '5', ...S()).split('\n')
  assert.ok(block.includes(`  files viewed: 1/${inReview} (1 untracked, left out of the review, not counted) · sections reviewed: no walkthrough`), block.join('\n'))
  assert.ok(block.includes(`  comments: 2 (2 pending, 1 note) · pending, not sent to Claude Code yet: ${mine.id}, ${note.id} (an unsent reply: ${note.id}) · outcomes recorded: none`), block.join('\n'))
  assert.ok(block.some((x) => new RegExp(`^  approved at ${r2.createdAt}; the counts below are of the review as it is now, \\S+Z$`).test(x)), block.join('\n'))
})

test('an approval is completed by its answer only: gr done and gr annotate --request are refused, by the server', async () => {
  const how = new RegExp(`request ${r2.id} is an approval: it is completed by its answer, the summary of the review — gr answer ${r2.id} --text "…"`)
  const done = b.try(fx.dir, 'done', r2.id, '--text', 'summarized in the terminal', ...S())
  assert.deepEqual([done.code, done.out], [1, ''])
  assert.match(done.err, how)
  const wt = `${b.home}/wt.json`
  fs.writeFileSync(wt, JSON.stringify({ title: 'T', summary: 's', sections: [{ id: 'all', name: 'All', files: ['src/a.ts'] }] }))
  const annotated = b.try(fx.dir, 'annotate', '--file', wt, '--request', r2.id, ...S())
  assert.equal(annotated.code, 1)
  assert.match(annotated.err, how)
  // no client can: the rule is the server's, also inside a batch, which then applies nothing
  await assert.rejects(b.rpc('requestUpdate', sid, r2.id, { status: 'done' }), how)
  await assert.rejects(b.rpc('visualize', sid, { views: [] }, r2.id), new RegExp(`request ${r2.id} asks for approved, not for a visual`))
  const batch = b.batch(fx.dir, [{ op: 'progress', request: r2.id, text: 'reading' }, { op: 'done', request: r2.id }], ...S())
  assert.notEqual(batch.code, 0)
  assert.match(batch.err, /is an approval: it is completed by its answer.+nothing was applied/)
  const st = await state()
  const r = st.requests.find((x) => x.id === r2.id)
  assert.deepEqual([r.status, r.progress, st.walkthrough ?? null, st.messages.length], ['running', [], null, 0], 'still open, nothing stored, nothing said')
  // progress is still reported on it
  b.gr(fx.dir, 'progress', r2.id, 'counting the comments', ...S())
  assert.deepEqual((await state()).requests.find((x) => x.id === r2.id).progress.map((x) => x.text), ['counting the comments'])
})

test('gr answer completes it: the summary is Claude Code\'s answer in the Conversation', async () => {
  const summary = 'Approved feature at ' + short(fx.head) + '.\n1 of the files viewed; 1 comment still open.\nThere is an open pull request (#12). Approve it on GitHub, comment only, or leave it?'
  assert.match(b.gr(fx.dir, 'answer', r2.id, '--text', summary, ...S()), new RegExp(`answered request ${r2.id}`))
  const st = await state()
  assert.equal(st.requests.find((r) => r.id === r2.id).status, 'done')
  const m = st.messages.at(-1)
  assert.deepEqual([m.role, m.text, m.requestId], ['agent', summary, r2.id])
  assert.deepEqual(st.messages.filter((x) => x.role === 'user'), [], 'the reviewer wrote no message: the request is the approval')
  // answered once: it cannot be answered again, and the approval stands
  assert.match(b.try(fx.dir, 'answer', r2.id, '--text', 'again', ...S()).err, /already done/)
  assert.equal((await b.rpc('loadSession', sid)).approved, true)
})

test('a reply to the summary reaches the session as a follow-up, with the approval and the summary before it', async () => {
  f1 = await b.rpc('requestCreate', sid, { kind: 'question', text: 'Yes: approve it on GitHub.', follows: r2.id })
  assert.deepEqual([f1.kind, f1.status, f1.follows, f1.threadId, 'anchor' in f1], ['question', 'pending', r2.id, r2.id, false])
  const m = (await state()).messages.find((x) => x.requestId === f1.id)
  assert.deepEqual([m.role, m.text, m.threadId], ['user', 'Yes: approve it on GitHub.', r2.id])
  const ev = await delivered(f1.id)
  assert.deepEqual(Object.keys(ev), ['type', 'session', 'id', 'kind', 'resumed', 'text', 'follows', 'thread', 'approved', 'do'])
  assert.deepEqual([ev.kind, ev.text, ev.follows], ['question', 'Yes: approve it on GitHub.', r2.id])
  // it may be a yes for the pull request: the event says which approval it is about and that it stands
  assert.deepEqual(ev.approved, { request: r2.id, sha: fx.head, uncommitted: false, at: r2.createdAt, current: true, withdrawn: false })
  assert.equal(ev.thread.length, 2)
  assert.deepEqual(ev.thread[0], { role: 'user', text: `(approved this review at ${short(fx.head)}) Ship it.` })
  assert.deepEqual([ev.thread[1].role, ev.thread[1].text.split('\n')[0]], ['agent', `Approved feature at ${short(fx.head)}.`])
  const [answer, standing] = ev.do.split(' · ')
  assert.equal(answer, `answer with: gr answer ${f1.id} --session ${sid} --text "…" [--file P --line N]`)
  assert.match(standing, new RegExp(`^this is a reply in the thread of the approval at ${short(fx.head)} \\(request ${r2.id}\\), which stands for the review as it is now\\. Only a clear yes .+ is acted on only through "Before anything goes to GitHub" in .+SKILL\\.md; a reply that says anything else posts nothing$`))
  // the server names the approval with the request it hands over, so a listener that cannot read the review still knows whose thread this is
  const held = (await b.rpc('requestTakeAll', fx.dir, true, 'tests')).find((x) => x.request.id === f1.id)
  assert.deepEqual(held.approvalThread, { request: r2.id, at: r2.createdAt, ...r2.approval })
  b.gr(fx.dir, 'answer', f1.id, '--text', 'Posted: https://example.test/pr/12#review', ...S())
  // a reply to that stays in the approval's thread and carries all of it
  const f2 = await b.rpc('requestCreate', sid, { kind: 'question', text: 'Thanks.', follows: f1.id })
  assert.deepEqual([f2.follows, f2.threadId], [f1.id, r2.id])
  const ev2 = await delivered(f2.id)
  assert.equal(ev2.approved.request, r2.id, 'a reply to a reply is still in that approval\'s thread')
  assert.deepEqual(ev2.thread.slice(2), [{ role: 'user', text: 'Yes: approve it on GitHub.' }, { role: 'agent', text: 'Posted: https://example.test/pr/12#review' }])
  b.gr(fx.dir, 'answer', f2.id, '--text', 'You are welcome.', ...S())
  // the thread is the approval's: it can be folded away like a Question thread, by its first request
  assert.deepEqual((await b.rpc('askResolve', sid, r2.id, true)).resolvedAsks, [r2.id])
  await b.rpc('askResolve', sid, r2.id, false)
})

test('a reply in the thread of an approval that no longer stands says so: withdrawn, or the code changed', async () => {
  const stateLine = (id) => b.gr(fx.dir, 'state', ...S()).split('\n').find((x) => x.startsWith(`approval ${id} `))
  assert.equal(stateLine(r2.id), `approval ${r2.id} (made in the page at ${short(fx.head)}, ${r2.createdAt}): stands for this exact state`)
  // the reviewer withdraws the approval after the summary was written, then says yes in its thread
  await b.rpc('unapprove', sid)
  assert.equal((await state()).requests.find((x) => x.id === r2.id).status, 'done', 'the summary stays')
  const yes = await b.rpc('requestCreate', sid, { kind: 'question', text: 'Yes, approve it on GitHub.', follows: r2.id })
  const ev = await delivered(yes.id)
  assert.deepEqual(ev.approved, { request: r2.id, sha: fx.head, uncommitted: false, at: r2.createdAt, current: false, withdrawn: true })
  assert.equal(ev.thread[0].text, `(approved this review at ${short(fx.head)}; WITHDRAWN since) Ship it.`)
  const hint = ev.do.split(' · ')[1]
  assert.equal(hint, `this is a reply in the thread of the approval at ${short(fx.head)} (request ${r2.id}), which the reviewer has WITHDRAWN: post NOTHING to GitHub for it, whatever this reply says, and say so in your answer`)
  assert.doesNotMatch(ev.do, /stands for the review/)
  // gr state is what a session reads before anything goes to GitHub: it says the same
  assert.equal(stateLine(r2.id), `approval ${r2.id} (made in the page at ${short(fx.head)}, ${r2.createdAt}): WITHDRAWN`)
  assert.deepEqual(b.json(fx.dir, 'state', ...S()).approvals, [{ request: r2.id, sha: fx.head, uncommitted: false, at: r2.createdAt, current: false, withdrawn: true }])
  b.gr(fx.dir, 'answer', yes.id, '--text', 'Nothing posted: you withdrew that approval.', ...S())
  // approving the same state again is another approval, with its own request: the old thread stays withdrawn
  const st = await fromPage()
  const r3 = st.requests.at(-1)
  assert.deepEqual([st.request, r3.kind, r3.id === r2.id, st.approvals.length], [r3.id, 'approved', false, 1])
  assert.deepEqual((await delivered(r3.id)).approved, { sha: fx.head, uncommitted: false, at: r3.createdAt, current: true, withdrawn: false })
  const late = await b.rpc('requestCreate', sid, { kind: 'question', text: 'yes', follows: r2.id })
  const ev2 = await delivered(late.id)
  assert.deepEqual([ev2.approved.request, ev2.approved.withdrawn, ev2.approved.current], [r2.id, true, false], 'though the review is approved again')
  b.gr(fx.dir, 'answer', late.id, '--text', 'That approval was withdrawn; the new one has its own thread.', ...S())
  b.gr(fx.dir, 'answer', r3.id, '--text', 'Approved again at ' + short(fx.head) + '.', ...S())
  assert.deepEqual(b.json(fx.dir, 'state', ...S()).approvals.map((a) => [a.request, a.current, a.withdrawn]), [[r2.id, false, true], [r3.id, true, false]])
  // the code changes after the summary: the approval is still there, and no longer covers the review
  write(fx.dir, 'src/c.ts', 'export const c = 5\n')
  const moved = await b.rpc('requestCreate', sid, { kind: 'question', text: 'Yes, go ahead.', follows: r3.id })
  const ev3 = await delivered(moved.id)
  assert.deepEqual(ev3.approved, { request: r3.id, sha: fx.head, uncommitted: false, at: r3.createdAt, current: false, withdrawn: false })
  assert.equal(ev3.thread[0].text, `(approved this review at ${short(fx.head)}; the code CHANGED since)`)
  assert.match(ev3.do, / · this is a reply in the thread of the approval at \w{7} \(request \w+\), which does NOT cover the review as it is now \(the code changed since it was given\): post NOTHING to GitHub for it, whatever this reply says, and say so in your answer$/)
  assert.match(stateLine(r3.id), /: stands, but the code has CHANGED since: it does not cover this state$/)
  b.gr(fx.dir, 'answer', moved.id, '--text', 'Nothing posted: the code changed since you approved.', ...S())
  git(fx.dir, 'checkout', '-q', '--', 'src/c.ts')
  assert.match(stateLine(r3.id), /: stands for this exact state$/)
})

test('a summary that cannot be written is failed, not finished: gr fail is the other way out', async () => {
  // a new state, approved from the page
  write(fx.dir, 'src/c.ts', 'export const c = 6\n')
  const r = (await fromPage()).requests.at(-1)
  await delivered(r.id)
  assert.match(b.gr(fx.dir, 'fail', r.id, '--text', 'the review could not be read', ...S()), new RegExp(`request ${r.id} marked failed`))
  const st = await state()
  assert.deepEqual([st.requests.at(-1).status, st.requests.at(-1).error, st.approvals.length], ['failed', 'the review could not be read', 2], 'the approval stands; no summary is claimed')
  await b.rpc('unapprove', sid)
  git(fx.dir, 'checkout', '-q', '--', 'src/c.ts')
})

test('withdrawing approval while the session is writing the summary cancels it and tells the listener', async () => {
  // a new state: uncommitted work on the checked-out compare branch is part of what is approved
  write(fx.dir, 'src/c.ts', 'export const c = 4\n')
  const st = await fromPage()
  const r = st.requests.at(-1)
  assert.deepEqual([r.kind, 'text' in r, r.approval.sha, r.approval.uncommitted, r.approval.hash === fx.head], ['approved', false, fx.head, true, false])
  const ev = await delivered(r.id)
  assert.deepEqual(ev.approved, { sha: fx.head, uncommitted: true, at: r.createdAt, current: true, withdrawn: false })
  assert.match(ev.do, /and nothing uncommitted was approved \(here uncommitted changes were: the comment only\) and it is not their own/)
  assert.doesNotMatch(ev.do, /answer the note/)
  const from = l.lines.length
  const off = await b.rpc('unapprove', sid)
  assert.deepEqual([off.requests.at(-1).status, off.requests.at(-1).error], ['cancelled', 'approval withdrawn'])
  assert.deepEqual(await l.next((e) => e.type === 'cancelled', 10_000, from), { type: 'cancelled', session: sid, id: r.id })
  // the session's next call for it is told, as for any cancelled request
  const late = b.try(fx.dir, 'answer', r.id, '--text', 'too late', ...S())
  assert.equal(late.code, 130)
  assert.match(late.err, /CANCELLED/)
  // the earlier approval (of the committed state) and its finished summary are untouched
  const now = await state()
  assert.deepEqual([now.approvals.length, now.requests.find((x) => x.id === r2.id).status], [1, 'done'])
  git(fx.dir, 'checkout', '-q', '--', 'src/c.ts')
})

test('a review that ends at a commit has no pull-request step; gr wait prints the same facts', async () => {
  const fixed = b.json(fx.dir, 'review', fx.head).sessionId
  await l.kill(); l = null
  const st = await fromPage('ok', fixed)
  const r = st.requests.at(-1)
  const out = b.gr(fx.dir, 'wait', '--timeout', '5', '--session', String(fixed))
  const block = out.split('\n\n').find((x) => x.startsWith(`REQUEST ${r.id} approved`)).split('\n').filter((x) => !x.startsWith('  ('))
  assert.equal(block[2], `  the reviewer approved this review in the page, at ${short(fx.head)}`)
  assert.equal(block[3], '  their note: ok')
  assert.match(block[4], new RegExp(`^  approved at ${r.createdAt}; the counts below are of the review as it is now, \\S+Z$`))
  assert.match(block[5], new RegExp(`^  compared: ${short(fx.head)}\\S* \\(commit\\) against `))
  assert.match(block[6], /^ {2}files viewed: 0\/\d+ · sections reviewed: no walkthrough$/)
  assert.equal(block[7], '  comments: 0 · outcomes recorded: none')
  assert.equal(block[8], '  open questions: 0 · bug findings: 0 · fact check: none stored')
  assert.equal(block[9], '  effort check: walkthrough NOT done · fact check NOT done')
  assert.match(block[10], new RegExp(`gr answer ${r.id} --session ${fixed} --text "…"`))
  assert.equal(block[11], '  no pull request question: the compare side is a commit, not a branch')
  const { requests } = b.json(fx.dir, 'wait', '--timeout', '5', '--session', String(fixed))
  const ev = requests.find((x) => x.id === r.id)
  assert.deepEqual([ev.compare.kind, ev.approved.current, ev.approved.withdrawn, ev.resumed], ['commit', true, false, true])
  b.gr(fx.dir, 'answer', r.id, '--text', 'Approved one commit.', '--session', String(fixed))
  assert.equal((await b.rpc('loadSession', fixed)).state.requests.at(-1).status, 'done')
})
