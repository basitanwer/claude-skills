// Approving in the page tells the session: the approval is recorded and an `approved`
// request is made, which the session answers with a summary of the review. The summary
// is an answer like a question's, so the reviewer can reply to it and the reply reaches
// the session as a follow-up. A session that approves with `gr approve` makes no request.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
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
  b.gr(fx.dir, 'approve', '--confirmed-by-user', ...S())
  const st = await state()
  assert.deepEqual([st.approvals.length, st.approvals[0].sha, st.requests.length], [1, fx.head, 0])
  // approving that state from the page now records nothing new, so there is nothing to tell
  await fromPage('again')
  assert.deepEqual((await state()).requests, [])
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
  assert.deepEqual(Object.keys(r).sort(), ['approval', 'createdAt', 'id', 'kind', 'progress', 'status', 'text'])
  assert.deepEqual([r.kind, r.status, r.text], ['approved', 'pending', 'Looks good.\nIs J used anywhere?'])
  assert.deepEqual(r.approval, { sha: fx.head, hash: st.approvals[0].hash, uncommitted: false })
  assert.equal(r.createdAt, st.approvals[0].at, 'the approval and its request are one moment')
  // the same state approved again: still one approval, still one request
  await fromPage('a second click')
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
  l = b.listener(fx.dir)
  await l.next((e) => e.type === 'ready')
  const st = await fromPage('Ship it.')
  r2 = st.requests.at(-1)
  assert.deepEqual([st.requests.length, r2.kind, r2.status, r2.text, r2.id === r1.id], [2, 'approved', 'pending', 'Ship it.', false], 'a new approval after a withdrawn one is told again')
  const ev = await delivered(r2.id)
  const total = (await b.rpc('loadSession', sid)).files.length
  assert.deepEqual(Object.keys(ev), ['type', 'session', 'id', 'kind', 'resumed', 'text', 'approved', 'compare', 'base', 'review', 'do'])
  assert.deepEqual([ev.kind, ev.resumed, ev.text], ['approved', false, 'Ship it.'])
  assert.deepEqual(ev.approved, { sha: fx.head, uncommitted: false, current: true })
  assert.deepEqual([ev.compare, ev.base], [{ ref: 'feature', kind: 'branch' }, { ref: 'main', kind: 'branch' }])
  assert.deepEqual(ev.review.files, { total, viewed: 1, changedSinceViewed: 0 })
  assert.equal(ev.review.sections, null, 'no walkthrough, so no sections to count')
  assert.deepEqual(ev.review.comments, { total: 2, byStatus: { note: 1, queued: 1 }, open: [mine.id] })
  assert.deepEqual([ev.review.outcomes, ev.review.openQuestions, ev.review.bugFindings, ev.review.factCheck], [{}, 0, { total: 1, byStatus: { note: 1 } }, null])
  assert.equal(ev.review.effort.level, 'check')
  assert.deepEqual(ev.review.effort.parts.map((p) => [p.part, p.included, p.done]), [['walkthrough', true, false], ['fact check', true, false], ['bug hunt', false, false]])
  // how to complete it, and the pull-request step for a branch
  assert.match(ev.do, new RegExp(`gr answer ${r2.id} --session ${sid} --text "…"`))
  assert.match(ev.do, /answer the note they left/)
  assert.match(ev.do, /gh pr view feature --json number,url,state,isDraft,author,reviewDecision/)
  assert.match(ev.do, /NEVER post to GitHub without that explicit yes/)
  assert.equal((await approvedRequests()).at(-1).status, 'running')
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
  assert.deepEqual([ev.kind, ev.text, ev.follows], ['question', 'Yes: approve it on GitHub.', r2.id])
  assert.equal(ev.thread.length, 2)
  assert.deepEqual(ev.thread[0], { role: 'user', text: `(approved this review at ${short(fx.head)}) Ship it.` })
  assert.deepEqual([ev.thread[1].role, ev.thread[1].text.split('\n')[0]], ['agent', `Approved feature at ${short(fx.head)}.`])
  assert.equal(ev.do, `answer with: gr answer ${f1.id} --session ${sid} --text "…" [--file P --line N]`)
  b.gr(fx.dir, 'answer', f1.id, '--text', 'Posted: https://example.test/pr/12#review', ...S())
  // a reply to that stays in the approval's thread and carries all of it
  const f2 = await b.rpc('requestCreate', sid, { kind: 'question', text: 'Thanks.', follows: f1.id })
  assert.deepEqual([f2.follows, f2.threadId], [f1.id, r2.id])
  const ev2 = await delivered(f2.id)
  assert.deepEqual(ev2.thread.slice(2), [{ role: 'user', text: 'Yes: approve it on GitHub.' }, { role: 'agent', text: 'Posted: https://example.test/pr/12#review' }])
  b.gr(fx.dir, 'answer', f2.id, '--text', 'You are welcome.', ...S())
  // the thread is the approval's: it can be folded away like a Question thread, by its first request
  assert.deepEqual((await b.rpc('askResolve', sid, r2.id, true)).resolvedAsks, [r2.id])
  await b.rpc('askResolve', sid, r2.id, false)
})

test('withdrawing approval while the session is writing the summary cancels it and tells the listener', async () => {
  // a new state: uncommitted work on the checked-out compare branch is part of what is approved
  write(fx.dir, 'src/c.ts', 'export const c = 4\n')
  const st = await fromPage()
  const r = st.requests.at(-1)
  assert.deepEqual([r.kind, 'text' in r, r.approval.sha, r.approval.uncommitted, r.approval.hash === fx.head], ['approved', false, fx.head, true, false])
  const ev = await delivered(r.id)
  assert.deepEqual(ev.approved, { sha: fx.head, uncommitted: true, current: true })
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
  assert.match(block[4], new RegExp(`^  compared: ${short(fx.head)}\\S* \\(commit\\) against `))
  assert.match(block[5], /^ {2}files viewed: 0\/\d+ · sections reviewed: no walkthrough$/)
  assert.equal(block[6], '  comments: 0 · outcomes recorded: none')
  assert.equal(block[7], '  open questions: 0 · bug findings: 0 · fact check: none stored')
  assert.equal(block[8], '  effort check: walkthrough NOT done · fact check NOT done')
  assert.match(block[9], new RegExp(`gr answer ${r.id} --session ${fixed} --text "…"`))
  assert.equal(block[10], '  no pull-request step: the compare side is a commit, not a branch')
  const { requests } = b.json(fx.dir, 'wait', '--timeout', '5', '--session', String(fixed))
  const ev = requests.find((x) => x.id === r.id)
  assert.deepEqual([ev.compare.kind, ev.approved.current, ev.resumed], ['commit', true, true])
  assert.equal(path.isAbsolute(ev.do.match(/step of (\S+SKILL\.md)/)?.[1] ?? '/'), true)
  b.gr(fx.dir, 'answer', r.id, '--text', 'Approved one commit.', '--session', String(fixed))
  assert.equal((await b.rpc('loadSession', fixed)).state.requests.at(-1).status, 'done')
})
