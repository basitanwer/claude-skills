#!/usr/bin/env node
// guided-review CLI bridge. Zero dependencies (Node >= 20).
// The Claude Code session drives the local review server with this: it opens
// comparisons, reads the diff, stores walkthroughs and comments, moves the UI, and
// receives the requests the reviewer makes in the browser (`gr wait`).
// Reference: ../references/cli.md   Contract: ../app/shared/types.ts
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const APP = path.join(SKILL, 'app')

// ── paths / state ────────────────────────────────────────────
function defaultHome() {
  const h = os.homedir()
  if (process.platform === 'darwin') return path.join(h, 'Library', 'Application Support', 'guided-review')
  return path.join(process.env.XDG_CONFIG_HOME || path.join(h, '.config'), 'guided-review')
}
const HOME = process.env.GUIDED_REVIEW_HOME || defaultHome()
const STATE_FILE = path.join(HOME, 'bridge.json')
const LOG_FILE = path.join(HOME, 'server.log')
const HOST = '127.0.0.1'

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) } catch { return { current: {} } }
}
function writeState(patch) {
  const next = { ...readState(), ...patch }
  fs.mkdirSync(HOME, { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2))
  return next
}

class Fail extends Error {
  constructor(msg, code = 1) { super(msg); this.code = code }
}
const fail = (msg, code) => { throw new Fail(msg, code) }

// ── args ─────────────────────────────────────────────────────
const BOOL = new Set(['working-tree', 'resume', 'new', 'no-open', 'json', 'stat', 'queued', 'summary', 'title', 'all', 'unset',
  'confirmed-by-user', 'freeze', 'direct', 'force', 'full', 'list', 'include-archived', 'loop', 'on-change', 'help'])
const VALUE = new Set(['repo', 'session', 'port', 'base', 'file', 'line', 'side', 'expect', 'text', 'as', 'section', 'question',
  'artifact', 'step', 'status', 'verdict', 'note', 'sha', 'changed', 'timeout', 'stop', 'request', 'role', 'owner', 'effort', 'model', 'finding', 'done'])
function parseArgs(argv) {
  const pos = []; const opt = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') { pos.push(...argv.slice(i + 1)); break }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      const key = eq > 0 ? a.slice(2, eq) : a.slice(2)
      if (!BOOL.has(key) && !VALUE.has(key)) fail(`unknown option --${key}. Run: gr help`)
      let val
      if (eq > 0) val = a.slice(eq + 1)
      else if (BOOL.has(key)) val = true
      else { val = argv[++i]; if (val === undefined) fail(`--${key} needs a value`) }
      if (key === 'stop' || key === 'changed') (opt[key] ??= []).push(val)
      else opt[key] = val
    } else pos.push(a)
  }
  return { pos, opt }
}

// ── git (only to turn the user's argument into a comparison) ──
function git(dir, args, { allowFail = false } = {}) {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trim()
  } catch (e) {
    if (allowFail) return null
    fail(`git ${args.join(' ')} failed: ${(e.stderr || e.message || '').toString().trim()}`)
  }
}
/** The working tree `gr` was run in (or --repo), and the repository it belongs to.
 *  Reviews are keyed on the PRIMARY worktree's path; linked worktrees are found from it. */
function locate(opt) {
  const dir = path.resolve(opt.repo || process.cwd())
  if (!fs.existsSync(dir)) fail(`no such directory: ${dir}`)
  const top = git(dir, ['rev-parse', '--show-toplevel'], { allowFail: true })
  if (!top) fail(`${dir} is not inside a git repository`)
  const first = git(top, ['worktree', 'list', '--porcelain']).split('\n').find((l) => l.startsWith('worktree '))
  return { top, repo: first ? first.slice('worktree '.length) : top }
}
const repoRoot = (opt) => locate(opt).repo
const localBranches = (repo) => git(repo, ['branch', '--format=%(refname:short)']).split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('('))
function defaultBase(repo) {
  const b = localBranches(repo)
  return b.includes('main') ? 'main' : b.includes('master') ? 'master' : b[0] ?? 'HEAD'
}
const commitSha = (repo, ref) => git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { allowFail: true })
function assertRef(ref) {
  if (!ref || /^-/.test(ref)) fail(`invalid ref: ${JSON.stringify(ref)}`)
}
const short = (sha) => String(sha ?? '').slice(0, 7)

/** Turn a /guided-review argument into the (base, compare) inputs the server takes,
 *  plus plain-language notes on what the comparison means.
 *  See references/cli.md "Comparison semantics". */
function resolveSpec({ repo, top }, spec, opt) {
  const notes = []
  const branches = localBranches(repo)
  const direct = Boolean(opt.direct)
  const freeze = (ref) => (opt.freeze && branches.includes(ref) ? commitSha(repo, ref) : ref)
  const moving = (ref) => branches.includes(ref)
  const side = (ref) => (moving(ref) ? `${ref} is a moving branch (the review follows new commits)` : `${ref} is frozen at its commit`)
  const sides = (base, compare) => `${side(base)}; ${side(compare)}`

  if (opt['working-tree']) {
    const branch = git(top, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFail: true })
    const head = commitSha(top, 'HEAD')
    if (!head) fail('this repository has no commits yet, so there is nothing to compare the working tree against')
    const base = opt.base || spec || 'HEAD'
    assertRef(base)
    if (!commitSha(repo, base)) fail(`not a branch or commit: ${base}`)
    notes.push(base === 'HEAD'
      ? `working tree: ${branch ? `${branch}'s` : 'the'} uncommitted changes (staged + unstaged + untracked) against HEAD, frozen at ${short(head)}`
      : `working tree: everything since ${branch ?? 'HEAD'} diverged from ${base} — commits plus uncommitted changes (staged + unstaged + untracked)`)
    if (!branch) notes.push('working tree with a detached HEAD: the review follows this working tree, not a branch')
    notes.push('each line is labelled committed / staged / unstaged; untracked files appear as added files and can be excluded in the UI')
    return { base: freeze(base), compare: branch || '@worktree', kind: 'working-tree', direct, notes }
  }

  if (!spec) fail('what should be reviewed? Give a commit (HEAD, abc123), a range (A..B), a branch, --working-tree, or --resume.')
  const range = spec.match(/^(.*?)(\.\.\.?)(.*)$/)
  if (range) {
    const a = range[1]; const b = range[3] || 'HEAD'
    if (!a) fail(`range ${spec} has no left side`)
    assertRef(a); assertRef(b)
    const sa = commitSha(repo, a); const sb = commitSha(repo, b)
    if (!sa) fail(`not a branch or commit: ${a}`)
    if (!sb) fail(`not a branch or commit: ${b}`)
    const mb = git(repo, ['merge-base', sa, sb], { allowFail: true })
    if (direct) notes.push(`--direct: the two endpoints ${a} and ${b} are compared as they are ("git diff ${a} ${b}")${mb !== sa ? `, so changes that exist only on ${a} show up reversed` : ''}`)
    else if (!mb) notes.push(`${a} and ${b} share no history: everything in ${b} is shown as added`)
    else if (mb !== sa) notes.push(`${a} is not an ancestor of ${b}: the review shows what ${b} adds since they diverged (merge-base ${short(mb)}), like "git diff ${a}...${b}". Add --direct to compare the two endpoints as they are.`)
    const base = freeze(a); const compare = freeze(b)
    return { base, compare, kind: 'range', direct, same: sa === sb && !moving(compare), notes: [...notes, sides(base, compare)] }
  }

  assertRef(spec)
  const dflt = defaultBase(repo)
  if (branches.includes(spec) && spec !== dflt && !opt.freeze) {
    const base = opt.base || dflt
    assertRef(base)
    if (!commitSha(repo, base)) fail(`not a branch or commit: ${base}`)
    notes.push(`branch review: ${spec} against ${base} (what ${spec} adds since it diverged)`)
    return { base, compare: spec, kind: 'branch', direct, notes: [...notes, sides(base, spec)] }
  }
  const sha = commitSha(repo, spec)
  if (!sha) fail(`not a branch or commit: ${spec}`)
  if (opt.base) {
    assertRef(opt.base)
    const sbase = commitSha(repo, opt.base)
    if (!sbase) fail(`not a branch or commit: ${opt.base}`)
    const compare = opt.freeze ? sha : spec
    return { base: opt.base, compare, kind: 'range', direct, same: sbase === sha && !moving(compare), notes: [sides(opt.base, compare)] }
  }
  const parents = git(repo, ['rev-list', '--parents', '-n', '1', sha]).split(' ').slice(1)
  const label = spec === sha ? short(sha) : `${spec} (${short(sha)})`
  if (parents.length === 0) {
    notes.push(`single commit ${label} is a ROOT commit: compared against the empty tree, so every file shows as added`)
    return { base: '@empty', compare: sha, kind: 'commit', direct: false, notes }
  }
  if (parents.length > 1) {
    notes.push(`single commit ${label} is a MERGE commit with ${parents.length} parents: shown against its first parent ${short(parents[0])} (what the merge brought in). For the other side use ${short(parents[1])}..${short(sha)}. Combined (--cc) diffs are not supported.`)
  } else {
    notes.push(`single commit ${label} against its parent ${short(parents[0])}; both sides are frozen`)
  }
  if (branches.includes(spec)) notes.push(`${spec} is the default branch, so it is reviewed as its tip commit; use A..${spec} for a wider range`)
  return { base: parents[0], compare: sha, kind: 'commit', direct: false, notes }
}

// ── server ───────────────────────────────────────────────────
const baseUrl = (port) => `http://${HOST}:${port}`
/** Which Claude Code session this is, so the server knows who holds a request: `--owner`,
 *  else GUIDED_REVIEW_OWNER, else the session id Claude Code puts in the environment.
 *  Empty outside Claude Code: requests are then claimed without an owner. */
const ownerId = (raw) => String(raw ?? '').trim().replace(/[^\x21-\x7e]/g, (ch) => encodeURIComponent(ch))   // a header value: visible ASCII only
let OWNER = ownerId(process.env.GUIDED_REVIEW_OWNER || process.env.CLAUDE_CODE_SESSION_ID)
function headers(extra = {}) {
  const h = { 'x-guided-review-bridge': '1', ...(OWNER ? { 'x-guided-review-owner': OWNER } : {}), ...extra }
  if (process.env.GUIDED_REVIEW_TOKEN) h.Authorization = `Bearer ${process.env.GUIDED_REVIEW_TOKEN}`
  return h
}
async function rpcAt(port, channel, args = []) {
  let res
  try {
    res = await fetch(`${baseUrl(port)}/rpc/${encodeURIComponent(channel)}`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(args) })
  } catch (e) { throw new Fail(`review server not reachable on ${baseUrl(port)} (${e.cause?.code || e.message}). Run: gr serve`, 3) }
  let payload
  try { payload = await res.json() } catch { fail(`${channel}: HTTP ${res.status}`) }
  if (!res.ok || payload.error) {
    const err = new Fail(String(payload.error || `${channel}: HTTP ${res.status}`))
    err.server = String(payload.error || '')
    throw err
  }
  return payload.value
}
async function probe(port) {
  try {
    const info = await rpcAt(port, 'info')
    return info?.app === 'guided-review' ? info : null
  } catch { return null }
}
function assertInstalled() {
  if (!fs.existsSync(path.join(APP, 'web', 'dist', 'index.html'))) fail(`the web UI is not built. Run: ${path.join(SKILL, 'scripts', 'install.sh')}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function tailLog(n) {
  try { return fs.readFileSync(LOG_FILE, 'utf8').trim().split('\n').slice(-n).join('\n') } catch { return '(no log)' }
}
// compare real paths: the same directory can be spelled /var/… and /private/var/…
const real = (p) => { try { return fs.realpathSync(p) } catch { return path.resolve(p) } }
const sameHome = (info) => real(info.home) === real(HOME)
let PORT = null
/** What the running server said about itself (`info`). One server serves every session
 *  and outlives an update of this skill, so it can be older than this `gr`. */
let SERVER = null
/** Effort levels came with server 0.3.0. Against an older one `gr` behaves as it did before them. */
const hasEffort = () => { const [a = 0, b = 0] = String(SERVER?.version ?? '').split('.').map(Number); return a > 0 || b >= 3 }
const needEffort = () => { if (!hasEffort()) fail(`the running review server (version ${SERVER?.version ?? 'unknown'}) is older than this gr and does not know effort levels. It has to be restarted: gr stop --force (tell the reviewer first: one server serves every open review; nothing is lost, and the next gr command starts it again)`) }
/** Only one process starts the server at a time: a persistent listener reconnecting
 *  and another `gr` call could otherwise both find the port free and start two
 *  servers on one data directory. Returns a release function, or null if another
 *  process's start was observed to finish first. */
/** Whether a process with this pid exists (true when it cannot be told). */
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return true
  try { process.kill(pid, 0); return true } catch (e) { return e.code !== 'ESRCH' }
}
async function startLock(first) {
  const lock = path.join(HOME, 'start.lock')
  fs.mkdirSync(HOME, { recursive: true })
  for (let i = 0; i < 150; i++) {
    try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); return () => { try { fs.unlinkSync(lock) } catch { /* gone */ } } } catch { /* held by another gr */ }
    // a lock whose holder is no longer running (killed mid-start) is stale at once; one
    // whose holder cannot be told is stale after 20 s
    try { if (!alive(Number(fs.readFileSync(lock, 'utf8'))) || Date.now() - fs.statSync(lock).mtimeMs > 20_000) fs.unlinkSync(lock) } catch { /* released meanwhile */ }
    await sleep(100)
    const info = await probe(Number(readState().port || first))
    if (info && sameHome(info)) return null
  }
  return () => {}
}
async function ensureServer(opt = {}) {
  if (PORT) return PORT
  const first = Number(opt.port || process.env.GUIDED_REVIEW_PORT || readState().port || 8791)
  const use = (port, info) => { PORT = port; SERVER = info; writeState({ port, pid: info.pid }); return PORT }
  const running = await probe(first)
  if (running) {
    if (!sameHome(running)) fail(`a guided-review server on port ${first} uses a different data directory (${running.home}). Stop it or pick another --port.`)
    return use(first, running)
  }
  assertInstalled()
  const release = await startLock(first)
  try {
    // somebody else may have started it while this process waited for the lock
    const theirs = Number(readState().port || first)
    const info = await probe(theirs)
    if (info && sameHome(info)) return use(theirs, info)
    let port = first
    for (let i = 0; i < 20; i++, port++) {
      const taken = await fetch(baseUrl(port)).then(() => true, () => false)
      if (!taken) break
    }
    const log = fs.openSync(LOG_FILE, 'a')
    const env = { ...process.env, GUIDED_REVIEW_PORT: String(port), GUIDED_REVIEW_HOST: HOST, GUIDED_REVIEW_HOME: HOME }
    const child = spawn(process.execPath, ['server/main.mjs'], { cwd: APP, env, detached: true, stdio: ['ignore', log, log] })
    child.unref(); fs.closeSync(log)
    for (let i = 0; i < 100; i++) {
      await sleep(100)
      const up = await probe(port)
      if (up) return use(port, up)
      if (child.exitCode != null) break
    }
    fail(`the review server did not start. Last log lines:\n${tailLog(15)}`)
  } finally { release?.() }
}
async function rpc(channel, ...args) { return rpcAt(await ensureServer(), channel, args) }

function openBrowser(url) {
  if (process.env.GUIDED_REVIEW_NO_OPEN === '1') return false
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open'
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
  try { spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref(); return true } catch { return false }
}
const reviewUrl = (port, sessionId, focus) => `${baseUrl(port)}/#/review?session=${sessionId}${focus ? `&focus=${encodeURIComponent(JSON.stringify(focus))}` : ''}`

/** Open the event stream; resolves once connected, then yields { channel, msg }. */
const ownerQuery = () => (OWNER ? `&owner=${encodeURIComponent(OWNER)}` : '')
async function openEvents(port, query, signal) {
  const res = await fetch(`${baseUrl(port)}/events?${query}`, { signal, headers: headers() })
  if (!res.ok) fail(`event stream: HTTP ${res.status}`)
  return (async function* frames() {
    const dec = new TextDecoder(); let buf = ''
    try {
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true })
        let i
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, i); buf = buf.slice(i + 2)
          for (const line of frame.split('\n')) {
            if (!line.startsWith('data: ')) continue
            try { yield JSON.parse(line.slice(6)) } catch { /* ignore a malformed frame */ }
          }
        }
      }
    } catch (e) { if (!signal.aborted) throw e }
  })()
}

// ── sessions ─────────────────────────────────────────────────
async function currentSession(opt) {
  if (opt.session) {
    const id = Number(opt.session)
    if (!Number.isInteger(id) || id < 1) fail(`--session must be a review number, got ${opt.session}`)
    return id
  }
  const repo = repoRoot(opt)
  const cur = readState().current?.[repo]
  if (cur) {
    const all = await rpc('listSessions', repo, true)
    if (all.some((s) => s.id === cur)) return cur
  }
  const sessions = await rpc('listSessions', repo)
  if (!sessions.length) fail(`no review for ${repo} yet. Start one: gr review <commit|A..B|branch|--working-tree>`)
  return sessions[0].id
}
function setCurrent(repo, sessionId) {
  const st = readState()
  writeState({ current: { ...(st.current || {}), [repo]: sessionId } })
}
const sideLabel = (s) => `${s.symbol} (${s.kind === 'branch' ? 'moving branch' : s.kind === 'worktree' ? 'working tree' : s.kind === 'empty' ? 'root' : 'frozen'})`
const pairLabel = (pair, direct) => `${sideLabel(pair.base)} → ${sideLabel(pair.compare)}${direct ? ' [direct]' : ''}`
function stats(loaded) {
  const files = loaded.files
  const flags = []
  for (const [label, pred] of [['binary', (f) => f.binary], ['renamed', (f) => f.status === 'renamed'], ['deleted', (f) => f.status === 'deleted'],
    ['added', (f) => f.status === 'added' && !f.untracked], ['untracked', (f) => f.untracked], ['conflicted', (f) => f.conflict], ['mode-only', (f) => f.modeChange && !f.hunks.length && !f.binary]]) {
    const c = files.filter(pred).length; if (c) flags.push(`${c} ${label}`)
  }
  return {
    files: files.length, add: files.reduce((a, f) => a + f.add, 0), del: files.reduce((a, f) => a + f.del, 0),
    commits: loaded.commits.length, dirty: loaded.dirty, flags
  }
}
/** Did the code change since the reviewed/approved baseline? */
const hasDelta = (loaded) => Boolean(loaded.since && (loaded.since.moved || loaded.files.some((f) => f.sinceHunks != null)))
function findFile(loaded, file) {
  const f = loaded.files.find((x) => x.path === file) ?? loaded.files.find((x) => x.oldPath === file)
  if (!f) fail(`${file} is not part of this diff. Files in the diff: ${loaded.files.map((x) => x.path).join(', ') || '(none)'}`)
  return f
}

// ── effort levels ────────────────────────────────────────────
/** Lowest first; each level does everything the ones before it do. The names do not say
 *  that, so every place that names a level also says what it covers and where it runs. */
const EFFORT = {
  read: { covers: 'the walkthrough only', runs: 'Sonnet' },
  check: { covers: 'the walkthrough and a fact check', runs: 'Sonnet' },
  bugs: { covers: 'the walkthrough, a fact check and a bug hunt', runs: "the session's model" }
}
const EFFORT_LEVELS = Object.keys(EFFORT)
const DEFAULT_EFFORT = 'check'
const EFFORT_PART = { read: 'walkthrough', check: 'fact check', bugs: 'bug hunt' }
/** `--effort`, checked. */
function effortArg(v) {
  if (v == null) return null
  if (!Object.hasOwn(EFFORT, v)) fail(`--effort is one of ${EFFORT_LEVELS.join(', ')}: ${EFFORT_LEVELS.map((l) => `${l} = ${EFFORT[l].covers}, on ${EFFORT[l].runs}`).join('; ')}`)
  return v
}
/** What `setEffort` did, in words (empty when the level did not change). */
function effortChange(set) {
  if (!set.was || set.was === set.effort) return ''
  return EFFORT_LEVELS.indexOf(set.effort) > EFFORT_LEVELS.indexOf(set.was)
    ? `effort raised from ${set.was} to ${set.effort}: only what ${set.effort} adds is done now; nothing already posted is redone`
    : `effort lowered from ${set.was} to ${set.effort}: later updates run at ${set.effort}; nothing already posted is removed`
}
const effortLine = (level) => `${level}: ${EFFORT[level].covers}, on ${EFFORT[level].runs}`
/** The parts a level includes, lowest first. */
const effortParts = (level) => EFFORT_LEVELS.slice(0, EFFORT_LEVELS.indexOf(level) + 1)
/** Where each part of the review stands for this level: never done, done for this exact
 *  state of the code, or done for an earlier one. */
function effortStatus(loaded) {
  const level = loaded.session.effort ?? DEFAULT_EFFORT
  const done = loaded.state.effortDone ?? {}
  const st = loaded.state
  // a walkthrough from before effort levels was written, by a model nobody recorded: it is not owed again
  const legacy = st.walkthrough && !done.read && st.reviewedAtSha ? { sha: st.reviewedAtSha, signature: st.reviewedSignature ?? st.reviewedAtSha, at: st.iterations?.at(-1)?.at ?? '', model: '' } : undefined
  return EFFORT_LEVELS.map((l) => {
    const m = l !== 'read' ? done[l] : st.walkthrough ? done.read ?? legacy : undefined
    return { level: l, part: EFFORT_PART[l], included: effortParts(level).includes(l), mark: m ?? null, current: Boolean(m) && m.signature === loaded.signature }
  })
}
/** How a Sonnet subagent has to call `gr` for its calls to count as this session's. */
const subagentFlags = (s) => `--session ${s}${OWNER ? ` --owner ${OWNER}` : ''} --model "<the model you run on>"`
/** The lines `gr review` and `gr effort` print about the level. */
function effortLines(loaded, sessionId) {
  const level = loaded.session.effort ?? DEFAULT_EFFORT
  const parts = effortStatus(loaded)
  const lines = [`effort ${effortLine(level)}${loaded.session.effort ? '' : ' (the default: this review has no level recorded)'}`]
  for (const p of parts) {
    if (!p.mark) continue
    lines.push(`  ${p.part}: done at ${short(p.mark.sha)}${p.current ? '' : ', an earlier state of the code'} · ${p.mark.model || 'model not recorded'}${p.included ? '' : ` (not part of ${level}: it stays as it is, and later updates at ${level} leave it alone)`}`)
  }
  const owed = parts.filter((p) => p.included && !p.mark).map((p) => p.part)
  // done, but for an earlier state of the code: the update covers only what changed since
  const stale = parts.filter((p) => p.included && p.mark && !p.current).map((p) => p.part)
  if (owed.length) lines.push(`  to do at this level: ${owed.join(', ')}`)
  if (stale.length) lines.push(`  to update for what changed since (gr drift has the delta): ${stale.join(', ')}`)
  if ((owed.length || stale.length) && level !== 'bugs') lines.push(`  a Sonnet subagent does that and posts it itself (do not read the diff or the delta yourself); its gr calls need: ${subagentFlags(sessionId)}`)
  if ((owed.length || stale.length) && level === 'bugs') lines.push('  this session does that itself, on its own model: the bug hunt only reads, it never runs code from the repository under review')
  return lines
}
function printFacts(fc, signature) {
  const groups = [['changed', 'made false by this change'], ['already', 'was already false']]
  out(`\nfact check: ${fc.rows.length ? `${fc.rows.length} statement(s) do not hold` : 'no statement was found that does not hold'}${fc.checked != null ? ` (${fc.checked} checked)` : ''} · at ${short(fc.endSha)}${fc.signature === signature ? '' : ', an earlier state of the code'} · ${fc.model || 'model not recorded'}`)
  for (const [g, title] of groups) {
    const rows = fc.rows.filter((r) => r.group === g)
    if (rows.length) out(`  ${title}:`)
    for (const r of rows) {
      out(`  [${r.id}] ${r.statement}\n      stands in: ${r.where.label}${r.contradicts ? `\n      contradicted by: ${r.contradicts.file}:${r.contradicts.line}${r.contradicts.side === 'old' ? ' (old)' : ''}${r.contradicts.inDiff ? '' : ' (not part of the diff)'} — ${JSON.stringify(r.contradicts.lineContent)}` : ''}${r.why ? `\n      ${r.why}` : ''}${r.commentId ? `\n      note beside the code: ${r.commentId}` : ''}${r.foundAt.signature === signature ? '' : `\n      found at ${short(r.foundAt.sha)}, an earlier state of the code`}`)
    }
  }
}

// ── anchors: named here, validated and completed by the server ──
function anchorInput(opt) {
  if (opt.artifact) {
    if (!opt.line) fail('--artifact PATH needs --line N')
    return { kind: 'artifact', path: opt.artifact, line: Number(opt.line), ...(opt.expect ? { expect: opt.expect } : {}) }
  }
  if (opt.file && opt.line) {
    if (opt.side && opt.side !== 'new' && opt.side !== 'old') fail('--side must be new or old')
    return { kind: 'diff', file: opt.file, side: opt.side || 'new', line: Number(opt.line), ...(opt.expect ? { expect: opt.expect } : {}) }
  }
  if (opt.file) return { kind: 'file', file: opt.file }
  if (opt.section) return { kind: 'section', sectionId: opt.section }
  if (opt.question) return { kind: 'question', questionId: opt.question }
  if (opt.step) return { kind: 'plan-step', stepN: Number(opt.step) }
  if (opt.summary) return { kind: 'summary' }
  if (opt.title) return { kind: 'title' }
  return null
}
const needAnchor = (opt) => anchorInput(opt) ?? fail('where? Use --file P [--line N [--side new|old]], --section ID, --question ID, --artifact PATH --line N, --step N, --summary, or --title.')
function focusInput(opt) {
  const a = needAnchor(opt)
  if (!['diff', 'file', 'section', 'summary'].includes(a.kind)) fail('a focus target is a diff line, a file, a section, or the summary')
  return a
}
/** "path:line[:old] | note" · "section:ID | note" · "path | note" · "summary | note" */
function parseStop(s) {
  const [where, ...noteParts] = String(s).split('|'); const note = noteParts.join('|').trim(); const w = where.trim()
  const m = w.match(/^(.*):(\d+)(?::(old|new))?$/)
  const target = w === 'summary' ? { kind: 'summary' } : w.startsWith('section:') ? { kind: 'section', sectionId: w.slice(8) }
    : m ? { kind: 'diff', file: m[1], line: Number(m[2]), side: m[3] || 'new' } : { kind: 'file', file: w }
  return { target, ...(note ? { note } : {}) }
}
/** A list of tour stops: "path:line | note" strings (the --stop flag), or objects
 *  using the anchor field names ({ file, line, side, note }), or { target, note }. */
function toStops(list) {
  return (list ?? []).map((s) => (typeof s === 'string' ? parseStop(s)
    : s?.target ? s : { target: anchorInput(s ?? {}) ?? fail(`a tour stop needs a target: ${JSON.stringify(s)}`), ...(s?.note ? { note: String(s.note) } : {}) }))
}
function stopsFrom(opt, { jsonFile = false } = {}) {
  if (jsonFile && opt.file && !opt.stop) {
    let raw
    try { raw = JSON.parse(fs.readFileSync(path.resolve(opt.file), 'utf8')) } catch (e) { fail(`cannot read tour JSON: ${e.message}`) }
    if (!Array.isArray(raw)) fail('a tour file is a JSON array of stops')
    return toStops(raw)
  }
  return toStops(opt.stop)
}
/** Where a fix is: "path:line" or "path:start-end" strings (the --changed flag), or
 *  { file, start, end } objects. Only the form is checked here; the server checks the
 *  lines against git. */
function toChanged(list) {
  return [list].flat().map((x) => {
    const m = typeof x === 'string' ? x.trim().match(/^(.+):(\d+)(?:[-–](\d+))?$/) : null
    if (m) return { file: m[1], start: Number(m[2]), end: Number(m[3] ?? m[2]) }
    if (typeof x !== 'object' || !x || typeof x.file !== 'string' || x.start == null) fail(`changed range ${JSON.stringify(x)} must be "path:line" or "path:start-end"${typeof x === 'string' ? '' : ', or { file, start, end }'}`)
    return { file: x.file, start: Number(x.start), end: Number(x.end ?? x.start) }
  })
}
const rangeLabel = (r) => `${r.file}:${r.start}${r.end > r.start ? `-${r.end}` : ''}`
/** The recorded ranges of a resolution in a few words: the first three, and how many more. */
function changedLabel(res) {
  const more = Math.max(0, res.changed.length - 3) + (res.changedMore ?? 0)
  return `${res.changed.slice(0, 3).map(rangeLabel).join(', ')}${more ? ` +${more} more` : ''}`
}
const anchorLabel = (a) => a.kind === 'diff' ? `${a.file}:${a.line}${a.side === 'old' ? ' (old)' : ''}` : a.kind === 'file' ? a.file
  : a.kind === 'section' ? `section ${a.sectionId}` : a.kind === 'artifact' ? `${a.path}:${a.line}` : a.kind === 'question' ? `question ${a.questionId}`
    : a.kind === 'plan-step' ? `plan step ${a.stepN}` : a.kind === 'summary' ? 'the summary' : a.kind === 'title' ? 'the title'
      : a.kind === 'acceptance' ? `acceptance criterion ${a.index + 1}` : a.kind === 'deviation' ? `deviation ${a.index + 1}` : a.kind

// ── output helpers ───────────────────────────────────────────
const out = (s = '') => process.stdout.write(s + '\n')
const printJson = (v) => out(JSON.stringify(v, null, 2))
/** Which replies of a thread a request delivered: the reviewer's latest run of
 *  replies, i.e. everything they wrote after Claude Code last spoke in the thread
 *  (a reply still marked pending has not been sent, so it is not counted). */
function newReplies(c) {
  const fresh = new Set()
  for (let i = c.replies.length - 1; i >= 0; i--) {
    const x = c.replies[i]
    if (x.author !== 'user') break
    if (!x.pending) fresh.add(i)
  }
  return fresh
}
/** `fresh`: indexes of replies to mark as new (see newReplies). */
function fmtComment(c, fresh) {
  const res = c.resolution ? ` → ${c.resolution.verdict}: ${c.resolution.note}${c.resolution.commit ? ` (${short(c.resolution.commit)})` : ''}${c.resolution.changed?.length ? ` · changed: ${changedLabel(c.resolution)}` : ''}` : ''
  const stale = (c.status === 'outdated' || c.lineGone) && c.anchor.lineContent != null ? `\n    stale anchor — the line it was written on is gone: ${JSON.stringify(c.anchor.lineContent)}` : ''
  const replies = c.replies.map((r, i) => `\n    ↳ ${r.author}: ${r.text}${r.pending ? '  (pending)' : ''}${fresh?.has(i) ? '  ← NEW' : ''}`).join('')
  return `[${c.id}] ${c.status}${c.finding ? ` · ${c.finding === 'bug' ? 'bug' : 'fact check'}` : ''} · ${c.author} · ${anchorLabel(c.anchor)}${c.finding && c.foundAt ? ` · at ${short(c.foundAt.sha)}` : ''}\n    ${c.text}${res}${stale}${replies}`
}
/** What the reviewer has written but not sent yet: queued comments and threads with an unsent reply. */
const pendingCount = (comments) => comments.filter((c) => c.status === 'queued' || c.replies.some((r) => r.pending)).length
function printHunks(hunks, { labels = true } = {}) {
  for (const h of hunks) {
    out(`${h.range}${h.header ? ` ${h.header}` : ''}`)
    for (const l of h.lines) {
      const sign = l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' '
      const marks = labels ? [l.origin && l.origin !== 'committed' ? l.origin : '', l.since ? 'since-review' : ''].filter(Boolean) : []
      out(`${sign} ${String(l.old ?? '').padStart(5)} ${String(l.new ?? '').padStart(5)}  ${l.text}${marks.length ? `    «${marks.join(', ')}»` : ''}`)
    }
  }
}
function printDiff(loaded, opt) {
  const files = opt.file ? [findFile(loaded, opt.file)] : loaded.files
  if (!files.length) { out('(empty diff — no changes between base and compare)'); return }
  for (const f of files) {
    const tags = [f.status === 'renamed' ? `renamed from ${f.oldPath}` : f.status, `+${f.add} −${f.del}`]
    if (f.binary) tags.push('binary'); if (f.untracked) tags.push('untracked'); if (f.excluded) tags.push('excluded from the review'); if (f.conflict) tags.push('CONFLICT')
    if (f.modeChange) tags.push(`mode ${f.modeChange.from} → ${f.modeChange.to}`)
    out(`## ${f.path} (${tags.join(', ')})`)
    if (opt.stat) continue
    if (f.binary) { out('   (binary — no line diff; comment on the file)'); continue }
    if (!f.hunks.length) { out('   (no line changes)'); continue }
    printHunks(f.hunks)
    out()
  }
  if (!opt.stat) out('columns: sign, old line, new line. Anchor with --file P --line <new line> (or --side old --line <old line> for a removed line).')
}
function fmtRequest(r) {
  const last = r.progress.at(-1)
  return `[${r.id}] ${r.kind} · ${r.status} · ${r.finishedAt ? `finished ${r.finishedAt}` : `created ${r.createdAt}`}${r.text ? `\n    ${r.text}` : ''}${r.commentIds?.length ? `\n    comments: ${r.commentIds.join(', ')}` : ''}${last ? `\n    progress: ${last.text}` : ''}${r.error ? `\n    error: ${r.error}` : ''}`
}
// ── requests: what a claimed request means and how to complete it ──
/** The steps that complete a request, with the exact commands (always with --session). */
function guidance(r, s, effort, loaded, thread) {
  const S = `--session ${s}`
  const skill = path.join(SKILL, 'SKILL.md')
  if (r.kind === 'question') {
    const answer = `answer with: gr answer ${r.id} ${S} --text "…" [--file P --line N]`
    // a reply in an approval's thread may be the reviewer's yes for GitHub: say what that approval is worth now
    if (!thread) return [answer]
    const which = `this is a reply in the thread of the approval at ${short(thread.sha)} (request ${thread.request})`
    const nothing = 'post NOTHING to GitHub for it, whatever this reply says, and say so in your answer'
    return [answer, thread.withdrawn ? `${which}, which the reviewer has WITHDRAWN: ${nothing}`
      : thread.current === false ? `${which}, which does NOT cover the review as it is now (the code changed since it was given): ${nothing}`
        : thread.current == null ? `${which}; whether that approval still stands could not be read: nothing goes to GitHub before gr state ${S} says it does`
          : `${which}, which stands for the review as it is now. Only a clear yes to approving or to commenting on the pull request is a yes, and it is acted on only through "Before anything goes to GitHub" in ${skill}; a reply that says anything else posts nothing`]
  }
  if (r.kind === 'approved') {
    const c = loaded?.session.pair.compare
    const a = thread ?? {}
    // the name comes from the repository under review: it goes into a command only when it needs no quoting
    const branch = c?.kind === 'branch' ? (/^[\w./+@-]+$/.test(c.symbol) && !c.symbol.startsWith('-') ? c.symbol : '<that branch, quoted for the shell>') : null
    // (listed by head branch, never looked up by name: a branch called 4521 is not pull request 4521)
    const pr = `gh pr list --head ${branch ?? '<branch>'} --state all --json number,title,url,state,isDraft,author,reviewDecision,headRefOid,headRefName,baseRefName,isCrossRepository`
    const step = `the pull request question of ${skill} ("When the reviewer approves", part 2)`
    return [`the reviewer approved this review in the page: answer with a summary of the review, about ten lines, facts only, from this event, gr state ${S} and gr comments ${S} (nothing invented; say what was not covered${r.text ? '; answer the note they left, which is never a yes for GitHub' : ''}): gr answer ${r.id} ${S} --text "…" (only the answer completes this request; it puts the summary in the Conversation)`,
      !loaded ? `with it goes ${step}, only if the compare side is a branch and this approval still stands (gr state ${S} says both). Before answering, in the repository, read-only: ${pr}`
        : !branch ? `no pull request question: the compare side is a ${compareKind(c)}, not a branch`
          : a.current === false ? `no pull request question: this approval ${a.withdrawn ? 'was withdrawn' : 'does not cover the review as it is now (the code changed since)'}. Say so in the summary and offer nothing for GitHub`
            : `with it goes ${step}. Before answering, in the repository, read-only: ${pr}. One open pull request: end the summary by asking the reviewer what to do with it. Approving it on GitHub is offered only when its headRefOid is ${a.sha}${a.uncommitted ? ' and nothing uncommitted was approved (here uncommitted changes were: the comment only)' : ''} and it is not their own; otherwise the comment only, saying what differs. Then wait for their answer: a reply in this thread, or the terminal. NEVER post to GitHub without that explicit yes, and never without "Before anything goes to GitHub" in the same file. No gh, an error from it, or no open pull request: say nothing about it`]
  }
  if (r.kind === 'walkthrough') {
    // (a server from before effort levels says nothing about one: the request is then handled as it was)
    if (!effort) return [`write the walkthrough${r.update ? ` (an update: see gr drift ${S})` : ''}, then: gr annotate --file <json> --request ${r.id} ${S}`]
    // the review pass runs at the review's level, whoever asked for it
    const level = Object.hasOwn(EFFORT, effort) ? effort : DEFAULT_EFFORT
    const what = `${r.update ? `update the walkthrough for what changed since it was written (see gr drift ${S})` : 'write the walkthrough'}${level === 'read' ? '' : `, with its fact check ("factCheck" in the same JSON${r.update ? ', "update": true: only statements about the changed code are checked again' : ''})`}`
    if (level === 'bugs') {
      return [`effort ${effortLine(level)}: do it yourself, reading only. ${what[0].toUpperCase()}${what.slice(1)}, then: gr annotate --file <json> --request ${r.id} ${S} --model "<your model>"`,
        `then hunt for defects${r.update ? ' in what changed and its callers' : ''}, check each finding again, post the ones that hold with gr comment --finding bug, and record the hunt: gr effort --done bugs ${S} --model "<your model>"`]
    }
    return [`effort ${effortLine(level)}: hand this to a subagent started on Sonnet (if one cannot be started, do it yourself and say so). It is to ${what}, then post it itself with: gr annotate --file <json> --request ${r.id} ${subagentFlags(s)}`,
      `do not read the diff or the walkthrough yourself; ${path.join(SKILL, 'references', 'effort-levels.md')} has the brief to give the subagent`]
  }
  if (r.kind === 'visualize') {
    return [`draw the whole change as diagrams (schema: ${path.join(SKILL, 'references', 'visual-schema.md')})${r.update ? ` (an update: the current ones are in gr state --json ${S}, under state.visual, drawn at the commit state.visual.endSha; the code has changed since, so read gr diff ${S} again)` : ''}, then: gr visualize --file <json> --request ${r.id} ${S}`]
  }
  if (r.kind === 'decisions') return [`these are decisions, not code changes: update the walkthrough (gr annotate --file <json> ${S}), gr resolve each (${S}), then: gr done ${r.id} ${S}`]
  const steps = []
  const resolve = `gr resolve <commentId> ${S} --verdict addressed|reworked|skipped --note "…"`
  // an edit is recorded with where it is, so the reviewer can go straight to the fix
  const changed = `${resolve} --changed "path:start-end" (the lines you changed for that comment, as they are numbered now; repeat --changed for each place)`
  if (r.editable === false) {
    steps.push(`this comparison cannot be edited (it ends at a fixed commit, or its branch is not checked out): do not change files; answer in the threads with gr reply <commentId> ${S} --text "…" (a comment you reply to shows as answered); only for a change request you cannot make, also record it with: ${resolve}; then: gr done ${r.id} ${S}`)
  } else {
    steps.push(`reply in threads with: gr reply <commentId> ${S} --text "…"; for a change request make the edits, record each with: ${changed}, then: gr done ${r.id} ${S}`)
    steps.push(r.commit ? 'the reviewer asked for the edits to be committed: commit only your own edits and pass --sha <commit> to gr resolve (keep --changed as well when the commit holds more than that comment\'s fix)' : 'do NOT commit: leave the edits uncommitted in the working tree')
  }
  steps.push(`several replies and resolutions can go in one call: gr batch ${S} --file ops.json${r.editable === false ? '' : ' (a resolve operation takes "changed": ["path:start-end"])'}`)
  return steps
}
/** A thread as a request delivers it: `because` says why it was sent, and each reply
 *  says whether it is new. */
function threadOf(c, r, questions) {
  const fresh = newReplies(c)
  const t = { id: c.id, status: c.status, author: c.author, where: anchorLabel(c.anchor) }
  if (c.anchor.lineContent != null) t.line = c.anchor.lineContent
  if (r.kind === 'apply') t.because = r.replyIds?.includes(c.id) ? 'new reply' : 'new comment'
  if (c.anchor.kind === 'question') t.question = questions?.find((q) => q.id === c.anchor.questionId)?.text ?? null
  t.text = c.text
  t.replies = c.replies.filter((x) => !x.pending).map((x) => ({ author: x.author, text: x.text, new: fresh.has(c.replies.indexOf(x)) }))
  return t
}
/** What was said in a follow-up question's thread before it: the earlier questions of
 *  the thread and their answers, in the order they were written. A question that got no
 *  answer (it failed, or was cancelled) is there on its own. A thread that opened with an
 *  approval starts with that (the reviewer wrote no message for it, so it is put in words
 *  here), followed by the summary Claude Code answered it with. */
function earlier(r, loaded, thread) {
  const root = r.threadId ?? r.id
  const all = loaded?.state.requests ?? []
  const at = all.findIndex((x) => x.id === r.id)
  const before = new Set(all.slice(0, at < 0 ? all.length : at).filter((x) => (x.threadId ?? x.id) === root).map((x) => x.id))
  const first = all.find((x) => x.id === root)
  const since = thread?.withdrawn ? '; WITHDRAWN since' : thread?.current === false ? '; the code CHANGED since' : ''
  const opened = first?.kind === 'approved' && before.has(root) ? [{ role: 'user', text: `(approved this review at ${short(first.approval?.sha)}${first.approval?.uncommitted ? ', with its uncommitted changes' : ''}${since})${first.text ? ` ${first.text}` : ''}` }] : []
  return [...opened, ...(loaded?.state.messages ?? []).filter((m) => before.has(m.requestId)).map((m) => ({ role: m.role, text: m.text }))]
}
/** A compare side's kind in the words the session's instructions use. */
const compareKind = (side) => (side.kind === 'branch' ? 'branch' : side.kind === 'worktree' ? 'working tree' : 'commit')
/** An approval made in the page (`a`: what its `approved` request holds, with `at`, the
 *  moment it was given), as it is worth now. `withdrawn`: the reviewer took it back (an
 *  approval of the same state given after that is another approval, with a request and a
 *  thread of its own; the page's thread label uses the same rule). `current`: it stands,
 *  and the review's state now is the state it was given for. Both are null when the review
 *  could not be read: unknown is not yes. */
function approvalNow(a, loaded) {
  const what = { sha: a.sha ?? null, uncommitted: Boolean(a.uncommitted), at: a.at ?? null }
  if (!loaded) return { ...what, current: null, withdrawn: null }
  const withdrawn = !loaded.state.approvals.some((x) => x.hash === a.hash && x.at <= a.at)
  return { ...what, current: !withdrawn && Boolean(loaded.approved) && loaded.approvalHash === a.hash, withdrawn }
}
/** The approval whose thread a follow-up question is in (the reply to a summary), or null:
 *  the request that approval made, and what it is worth now. The server names it with the
 *  request, so it is known even when the review cannot be read at delivery. */
function approvalThread(item, loaded) {
  const r = item.request
  if (!r.threadId) return null
  const o = loaded?.state.requests.find((x) => x.id === r.threadId)
  const t = o ? (o.kind === 'approved' ? { request: o.id, at: o.createdAt, ...o.approval } : null) : item.approvalThread ?? null
  return t ? { request: t.request, ...approvalNow(t, loaded) } : null
}
/** What the reviewer has written and not sent to Claude Code yet, as the page counts it
 *  ("Pending N", "Send N pending comments and replies"): comments not sent, and threads
 *  with a reply of theirs not sent. Answers to the walkthrough's questions travel apart. */
function pendingThreads(comments) {
  const queued = comments.filter((c) => c.status === 'queued' && c.anchor.kind !== 'question')
  const replied = comments.filter((c) => !queued.includes(c) && c.replies.some((x) => x.pending))
  return { queued, replied }
}
/** What an `approved` request carries besides the note, so that the summary states facts:
 *  what was approved, what was compared, and where the review stands, counted from its
 *  state as it is at delivery (`countedAt`). Every count is the number the page shows for
 *  the same thing. `review` is null when the review could not be read just now (`gr state`
 *  has it). */
function approvalFacts(r, loaded) {
  const approved = approvalNow({ ...r.approval, at: r.createdAt }, loaded)
  if (!loaded) return { approved, review: null }
  const st = loaded.state
  const pair = loaded.session.pair
  const count = (list, key) => { const n = {}; for (const x of list) n[key(x)] = (n[key(x)] ?? 0) + 1; return n }
  const ids = (list) => list.map((c) => c.id)
  const iteration = st.iterations?.at(-1)?.n ?? 0
  // a walkthrough question is open until an answer to it has an outcome (as the page counts them)
  const decided = (q) => st.comments.some((c) => c.anchor.kind === 'question' && c.anchor.questionId === q.id && c.iteration >= iteration && c.status === 'resolved')
  // the files of the review: an untracked file left out of it is not one (the page's "Files viewed n / m")
  const files = loaded.files.filter((f) => !f.excluded)
  // review comments: not the answers to the walkthrough's questions, which are counted as those
  const comments = st.comments.filter((c) => c.anchor.kind !== 'question')
  const { queued, replied } = pendingThreads(st.comments)
  const pending = [...queued, ...replied]
  const bugs = comments.filter((c) => c.finding === 'bug')
  const sections = st.walkthrough?.sections ?? []
  const level = loaded.session.effort ?? DEFAULT_EFFORT
  return {
    approved,
    compare: { ref: pair.compare.symbol, kind: compareKind(pair.compare) },
    base: { ref: pair.base.symbol, kind: pair.base.kind === 'empty' ? 'root' : compareKind(pair.base) },
    review: {
      countedAt: new Date().toISOString(),
      files: { inReview: files.length, viewed: files.filter((f) => f.viewed === 'viewed').length, changedSinceViewed: files.filter((f) => f.viewed === 'changed').length, excludedUntracked: loaded.files.length - files.length },
      sections: st.walkthrough ? { total: sections.length, reviewed: sections.filter((x) => st.reviewedSections.includes(x.id)).length } : null,
      comments: {
        // every thread of the review, the answers to the walkthrough's questions among them (gr state's "comments: N")
        threads: st.comments.length,
        // the page's "Pending N": written by the reviewer and not sent yet
        pending: ids(pending), unsentReplies: ids(replied),
        // sent to Claude Code, or answered by it, and no outcome recorded yet
        awaitingOutcome: ids(comments.filter((c) => (c.status === 'sent' || c.status === 'answered') && !pending.includes(c))),
        // the rows of the page's Comments block: every thread by status, but for what is not sent yet (that is `pending`)
        byStatus: count(st.comments.filter((c) => c.status !== 'queued'), (c) => c.status)
      },
      outcomes: count(comments.filter((c) => c.resolution), (c) => c.resolution.verdict),
      openQuestions: (st.walkthrough?.questions ?? []).filter((q) => !decided(q)).length,
      bugFindings: { total: bugs.length, byStatus: count(bugs, (c) => c.status) },
      factCheck: st.factCheck ? { statementsThatDoNotHold: st.factCheck.rows.length } : null,
      effort: { level, parts: effortStatus(loaded).map((p) => ({ part: p.part, included: p.included, done: Boolean(p.mark), current: p.current, model: p.mark?.model || null })) }
    }
  }
}
/** Every approval made in the page that has (or is owed) a summary, as it is worth now:
 *  what a session checks before anything goes to GitHub for one of them. One withdrawn
 *  before its summary was written has no thread to say yes in, and is left out. */
const pageApprovals = (loaded) => loaded.state.requests.filter((r) => r.kind === 'approved' && r.status !== 'cancelled')
  .map((r) => ({ request: r.id, ...approvalNow({ ...r.approval, at: r.createdAt }, loaded) }))
/** The same for a person reading `gr wait`. */
function approvalLines(r, loaded) {
  const f = approvalFacts(r, loaded)
  const tally = (n) => Object.entries(n).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'
  const lines = [`the reviewer approved this review in the page, at ${short(f.approved.sha)}${f.approved.uncommitted ? ' with its uncommitted changes' : ''}${f.approved.withdrawn ? ' (that approval was WITHDRAWN since)' : f.approved.current === false ? ' (that approval does not cover the state as it is now: the code changed since)' : ''}`]
  if (r.text) lines.push(`their note: ${r.text}`)
  const v = f.review
  if (!v) return [...lines, '(the review could not be read just now: see gr state and gr comments for what it holds)']
  lines.push(`approved at ${f.approved.at}; the counts below are of the review as it is now, ${v.countedAt}`)
  lines.push(`compared: ${f.compare.ref} (${f.compare.kind}) against ${f.base.ref}`)
  lines.push(`files viewed: ${v.files.viewed}/${v.files.inReview}${v.files.excludedUntracked ? ` (${v.files.excludedUntracked} untracked, left out of the review, not counted)` : ''}${v.files.changedSinceViewed ? ` (${v.files.changedSinceViewed} more changed since they were viewed)` : ''} · sections reviewed: ${v.sections ? `${v.sections.reviewed}/${v.sections.total}` : 'no walkthrough'}`)
  const c = v.comments
  lines.push(`comments: ${c.threads}${c.threads ? ` (${[...(c.pending.length ? [`${c.pending.length} pending`] : []), ...(Object.keys(c.byStatus).length ? [tally(c.byStatus)] : [])].join(', ')})` : ''}${c.pending.length ? ` · pending, not sent to Claude Code yet: ${c.pending.join(', ')}${c.unsentReplies.length ? ` (an unsent reply: ${c.unsentReplies.join(', ')})` : ''}` : ''}${c.awaitingOutcome.length ? ` · sent or answered, no outcome yet: ${c.awaitingOutcome.join(', ')}` : ''} · outcomes recorded: ${tally(v.outcomes)}`)
  lines.push(`open questions: ${v.openQuestions} · bug findings: ${v.bugFindings.total}${v.bugFindings.total ? ` (${tally(v.bugFindings.byStatus)})` : ''} · fact check: ${v.factCheck ? `${v.factCheck.statementsThatDoNotHold} statement(s) do not hold` : 'none stored'}`)
  lines.push(`effort ${v.effort.level}: ${v.effort.parts.filter((p) => p.included || p.done).map((p) => `${p.part} ${!p.done ? 'NOT done' : `done${p.current ? '' : ' for an earlier state of the code'} (${p.model || 'model not recorded'})`}${p.included ? '' : ', not part of this level'}`).join(' · ')}`)
  return lines
}
/** One request as a single JSON-able object (a line of `gr listen`). `loaded` is the
 *  review it belongs to, when the kind needs it. */
function requestEvent(item, loaded) {
  const r = item.request; const s = item.sessionId
  const ev = { type: 'request', session: s, id: r.id, kind: r.kind, resumed: Boolean(item.resumed) }
  if (item.resumed) ev.yours = Boolean(item.yours)
  if (r.retried) ev.retried = true
  if (r.text) ev.text = r.text
  if (r.anchor) ev.anchor = { label: anchorLabel(r.anchor), ...(r.anchor.lineContent != null ? { line: r.anchor.lineContent } : {}) }
  // a follow-up comes with its thread so far, so it can be answered in context
  // (null: the review could not be read just now, so the earlier exchange is missing; gr state has it)
  // (a reply in an approval's thread also says what that approval is worth now: it may be a yes for GitHub)
  const thread = r.kind === 'approved' ? approvalNow({ ...r.approval, at: r.createdAt }, loaded) : approvalThread(item, loaded)
  if (r.follows) { ev.follows = r.follows; ev.thread = loaded ? earlier(r, loaded, thread) : null }
  if (r.kind === 'question' && thread) ev.approved = thread
  if (r.kind === 'walkthrough' || r.kind === 'visualize') ev.update = Boolean(r.update)
  if (r.kind === 'walkthrough' && item.effort) ev.effort = item.effort
  if (r.kind === 'apply') {
    ev.commit = Boolean(r.commit); ev.editable = r.editable !== false
    if (ev.editable && loaded?.apply.workdir) ev.workdir = loaded.apply.workdir
  }
  if (r.kind === 'approved') Object.assign(ev, approvalFacts(r, loaded))
  if (item.comments?.length) ev.comments = item.comments.map((c) => threadOf(c, r, loaded?.state.walkthrough?.questions))
  ev.do = guidance(r, s, item.effort, loaded, thread).join(' · ')
  return ev
}
/** The same request for a person reading `gr wait`. */
function printRequest(item, loaded) {
  const r = item.request; const s = item.sessionId
  const thread = r.kind === 'approved' ? approvalNow({ ...r.approval, at: r.createdAt }, loaded) : approvalThread(item, loaded)
  out(`REQUEST ${r.id} ${r.kind}${r.update ? ' (update)' : ''}`)
  out(`  review #${s}${loaded ? `: ${pairLabel(loaded.session.pair, loaded.session.direct)}` : ''}`)
  if (item.resumed) out('  (resumed: claimed earlier and never finished)')
  if (item.resumed && item.yours) out('  (it was claimed by this same session: if you are already handling it, carry on)')
  if (r.retried) out('  (the reviewer pressed "Send again": if you are already handling it, carry on; do not start over)')
  if (r.kind === 'walkthrough') {
    out(r.update ? '  the reviewer asked for the walkthrough to be UPDATED for what changed since it was written' : '  the reviewer asked for a walkthrough of this comparison')
    if (r.text) out(`  steer: ${r.text}`)
  } else if (r.kind === 'visualize') {
    out(r.update ? '  the reviewer asked for the diagrams of this change to be REDRAWN for what changed since they were drawn' : '  the reviewer asked to see this whole change as diagrams: its architecture, its data flow and its function calls')
    if (r.text) out(`  steer: ${r.text}`)
  } else if (r.kind === 'question') {
    if (r.follows) {
      out(`  a follow-up to ${r.follows}; earlier in this thread:`)
      if (!loaded) out('    (could not be read just now: see gr state for the conversation)')
      else for (const m of earlier(r, loaded, thread)) out(`    ${m.role}: ${m.text.replace(/\n/g, '\n      ')}`)
      out('  the reviewer now asks:')
    }
    out(`  ${r.text}`)
    if (r.anchor) out(`  about: ${anchorLabel(r.anchor)}${r.anchor.lineContent != null ? ` — ${JSON.stringify(r.anchor.lineContent)}` : ''}`)
  } else if (r.kind === 'approved') {
    for (const line of approvalLines(r, loaded)) out(`  ${line}`)
  } else if (r.kind === 'apply') {
    out(`  commit: ${r.commit ? 'yes' : 'no'}`)
    if (r.text) out(`  steer: ${r.text}`)
    if (r.editable !== false && loaded?.apply.workdir) out(`  edit in: ${loaded.apply.workdir}`)
    for (const c of item.comments ?? []) {
      out(`  ${r.replyIds?.includes(c.id) ? 'new reply in this thread:' : 'new comment:'}`)
      out(fmtComment(c, newReplies(c)).replace(/^/gm, '  '))
    }
  } else {
    const qs = loaded?.state.walkthrough?.questions ?? []
    for (const c of item.comments ?? []) {
      const q = qs.find((x) => x.id === c.anchor.questionId)
      out(`  [${c.id}] question ${c.anchor.questionId ?? '?'}: ${q?.text ?? '(question no longer in the walkthrough)'}\n      answer: ${c.text}`)
    }
  }
  for (const line of guidance(r, s, item.effort, loaded, thread)) out(`  ${line}`)
  if (r.kind !== 'question') out(`  during long work, report with: gr progress ${r.id} --session ${s} "…" (it exits 130 if the reviewer cancelled)`)
}
/** A request-scoped call: a server-side "cancelled" becomes exit code 130. */
async function forRequest(id, fn) {
  try { return await fn() } catch (e) {
    if (id && e instanceof Fail && /^cancelled/.test(e.server ?? '')) {
      process.stderr.write(`CANCELLED: the reviewer cancelled request ${id} — stop working on it\n`)
      throw Object.assign(new Fail('', 130), { quiet: true })
    }
    if (id && e instanceof Fail && /^displaced/.test(e.server ?? '')) {
      process.stderr.write(`DISPLACED: another Claude Code session now holds request ${id} — stop working on it\n`)
      throw Object.assign(new Fail('', 130), { quiet: true })
    }
    throw e
  }
}
const REMOVED = 'there is no review engine any more: the reviewer\'s requests arrive through `gr wait`'

// ── writes: one builder per operation, shared by the single commands and `gr batch` ──
// A builder takes CLI-style fields (`o`: the same names as the flags, which is also
// the vocabulary of a batch file) and returns one server call:
//   { channel, args (after the session id), request? (the request it belongs to),
//     lines(result) → what to print }
const FOCUSABLE = ['diff', 'file', 'section', 'summary']
const builders = {
  comment(o) {
    if (!o.text) fail('usage: gr comment --file P --line N [--side new|old] [--expect "text on that line"] --text "…"')
    const author = o.as === 'user' ? 'user' : 'agent'
    if (o.finding != null && o.finding !== 'bug') fail('--finding is "bug": a defect the bug hunt confirmed (a fact check finding is a row of gr factcheck, which writes its own note)')
    if (o.finding && author === 'user') fail('--finding marks a finding of Claude Code, so it cannot go with --as user')
    return {
      channel: 'commentAdd', args: [{ anchor: needAnchor(o), text: String(o.text), author, status: o.queued || author === 'user' ? 'queued' : 'note', ...(o.finding ? { finding: 'bug' } : {}) }],
      lines: (c) => [`comment ${c.id} on ${anchorLabel(c.anchor)}${c.anchor.lineContent != null ? ` — anchored to: ${JSON.stringify(c.anchor.lineContent)}` : ''}`]
    }
  },
  reply(o) {
    if (!o.id || !o.text) fail('usage: gr reply <commentId> --text "…"')
    return {
      channel: 'commentUpdate', args: [String(o.id), { reply: { author: o.as === 'user' ? 'user' : 'agent', text: String(o.text) } }],
      lines: (c) => [`replied to ${o.id} (${anchorLabel(c.anchor)})`]
    }
  },
  async resolve(o, ctx) {
    if (!o.id || !['addressed', 'reworked', 'skipped'].includes(o.verdict) || o.note == null) fail('usage: gr resolve <commentId> --verdict addressed|reworked|skipped --note "what was done" [--changed "path:start-end" …] [--sha COMMIT]')
    const changed = o.changed == null ? [] : toChanged(o.changed)
    let commit
    if (o.sha) {
      const repo = await ctx.repo()
      commit = commitSha(repo, String(o.sha)); if (!commit) fail(`--sha ${o.sha} is not a commit in ${repo}`)
    }
    return {
      channel: 'commentUpdate', args: [String(o.id), { resolution: { verdict: o.verdict, note: String(o.note), ...(commit ? { commit } : {}), ...(changed.length ? { changed } : {}) } }],
      lines: (c) => {
        const res = c.resolution; const derived = commit && !changed.length
        return [`resolved ${o.id} (${anchorLabel(c.anchor)}) as ${o.verdict}: ${o.note}`,
          ...(res?.changed?.length ? [`  changed${derived ? `, taken from commit ${short(commit)}` : ''}: ${res.changed.map(rangeLabel).join(', ')}`] : []),
          ...(res?.changedMore ? [`  ${res.changedMore} more range(s) of that commit are not recorded (at most ${res.changed.length} are kept): name the ones that matter with --changed`] : []),
          ...(derived && !res?.changed?.length ? [`  no changed lines recorded: commit ${short(commit)} added no lines that are part of this review as it is now (name them with --changed)`] : [])]
      }
    }
  },
  reopen(o) {
    if (!o.id) fail('usage: gr reopen <commentId>')
    return { channel: 'commentUpdate', args: [String(o.id), { status: 'queued' }], lines: (c) => [`reopened ${c.id}`] }
  },
  'delete-comment'(o) {
    if (!o.id) fail('usage: gr delete-comment <commentId>')
    return { channel: 'commentDelete', args: [String(o.id)], lines: () => [`deleted ${o.id}`] }
  },
  answer(o) {
    if (!o.request || !o.text) fail('usage: gr answer <requestId> --text "…" [--file P --line N] [--stop "path:line | note" …]')
    const actions = []
    const a = anchorInput(o)
    if (a) {
      if (!FOCUSABLE.includes(a.kind)) fail('an answer can point at a line, a file, a section, or the summary')
      actions.push({ kind: 'focus', target: a })
    }
    const stops = toStops(o.stops)
    if (stops.length === 1) fail('a tour needs at least 2 stops (use --file P --line N to point at one place)')
    if (stops.length) actions.push({ kind: 'tour', stops })
    return {
      channel: 'messagePost', args: [{ text: String(o.text), requestId: String(o.request), ...(actions.length ? { actions } : {}) }], request: String(o.request),
      lines: () => [`answered request ${o.request}${actions.length ? ` (with ${actions.map((x) => x.kind).join(' + ')})` : ''}`]
    }
  },
  note(o) {
    if (!o.text) fail('usage: gr note "text" [--file P --line N]')
    const a = anchorInput(o)
    if (a && !FOCUSABLE.includes(a.kind)) fail('a note can point at a line, a file, a section, or the summary')
    return {
      channel: 'messagePost', args: [{ text: String(o.text), ...(a ? { actions: [{ kind: 'focus', target: a }] } : {}) }],
      lines: (m) => [`posted to the review conversation (${m.id})`]
    }
  },
  progress(o) {
    if (!o.request || !o.text) fail('usage: gr progress <requestId> "what you are doing"')
    return { channel: 'requestUpdate', args: [String(o.request), { progress: String(o.text) }], request: String(o.request), lines: () => [`progress shown for request ${o.request}`] }
  },
  done(o) {
    if (!o.request) fail('usage: gr done <requestId> [--text "final note"]')
    return {
      channel: 'requestUpdate', args: [String(o.request), { ...(o.text ? { progress: String(o.text) } : {}), status: 'done' }], request: String(o.request),
      lines: (r, comments) => {
        const mine = (comments ?? []).filter((c) => r.commentIds?.includes(c.id))
        return [`request ${o.request} done`, ...(mine.length ? ['resolutions:'] : []),
          ...mine.map((c) => (c.resolution ? `  [${c.id}] ${c.resolution.verdict} — ${c.resolution.note}${c.resolution.changed?.length ? ` · changed: ${changedLabel(c.resolution)}` : ''}`
            : r.replyIds?.includes(c.id) ? `  [${c.id}] ${c.replies.at(-1)?.author === 'agent' ? 'replied' : 'NOT answered'} (${c.status})`
              : c.status === 'answered' ? `  [${c.id}] replied (answered: no longer pending)`
                : `  [${c.id}] NOT handled (back to ${c.status})`))]
      },
      needsComments: true
    }
  },
  fail(o) {
    if (!o.request || !o.text) fail('usage: gr fail <requestId> --text "why it could not be done"')
    return { channel: 'requestUpdate', args: [String(o.request), { status: 'failed', error: String(o.text) }], request: String(o.request), lines: () => [`request ${o.request} marked failed: ${o.text}`] }
  },
  annotate(o) {
    if (!o.walkthrough || typeof o.walkthrough !== 'object') fail('usage: gr annotate --file walkthrough.json [--request ID]   (schema: references/walkthrough-schema.md; "-" reads stdin)')
    return {
      channel: 'annotate', args: [o.walkthrough, o.request ? String(o.request) : null, { model: o.model == null ? '' : String(o.model) }], ...(o.request ? { request: String(o.request) } : {}),
      lines: (res) => [`walkthrough stored: ${res.sections} section(s)${o.request ? ` (request ${o.request} done)` : ''}`,
        ...(res.factCheck ? [factLine(res.factCheck)] : []), ...res.warnings.map((w) => `corrected against git: ${w}`),
        ...(res.advice?.length ? [...res.advice.map((a) => `too long: ${a}`), 'the reviewer reads this in the page: shorten those texts and store the walkthrough again'] : []),
        ...(o.model || !hasEffort() ? [] : [NO_MODEL])]
    }
  },
  factcheck(o) {
    if (o.factCheck == null || typeof o.factCheck !== 'object') fail(FACTCHECK_USAGE)
    return {
      channel: 'factCheck', args: [o.factCheck, { model: o.model == null ? '' : String(o.model) }],
      lines: (res) => [factLine(res), ...res.warnings.map((w) => `corrected against git: ${w}`), ...(o.model || !hasEffort() ? [] : [NO_MODEL])]
    }
  },
  'effort-done'(o) {
    if (o.level !== 'bugs') fail('usage: gr effort --done bugs --model "<your model>"   (only the bug hunt is recorded on its own: a walkthrough records read, a fact check records check)')
    return {
      channel: 'effortDone', args: ['bugs', { model: o.model == null ? '' : String(o.model) }],
      lines: (m) => [`bug hunt recorded as done at ${short(m.sha)} · ${m.model || 'model not recorded (pass --model)'}`]
    }
  },
  visualize(o) {
    if (!o.visual || typeof o.visual !== 'object') fail('usage: gr visualize --file visual.json [--request ID]   (schema: references/visual-schema.md; "-" reads stdin)')
    return {
      channel: 'visualize', args: [o.visual, ...(o.request ? [String(o.request)] : [])], ...(o.request ? { request: String(o.request) } : {}),
      lines: (res) => [`visual stored: ${res.views} diagram(s), ${res.nodes} node(s)${o.request ? ` (request ${o.request} done)` : ''}`, ...res.warnings.map((w) => `corrected against git: ${w}`)]
    }
  },
  focus(o) {
    const target = focusInput(o)
    return {
      channel: 'uiAction', args: [{ kind: 'focus', target }], target,
      lines: (res) => [res.tabs ? `focused ${anchorLabel(target)} in ${res.tabs} open tab(s)` : `no review tab is open, so nobody saw the focus on ${anchorLabel(target)}`]
    }
  },
  viewed(o) {
    if (!o.file) fail('usage: gr viewed --file P [--unset]')
    return {
      channel: 'setViewed', args: [String(o.file), !o.unset],
      lines: (st) => { const mark = st.viewedAt[o.file]; return [`${o.file}: ${o.unset ? 'not viewed' : `viewed${mark ? ` at ${short(mark.sha)}` : ''}`}`] }
    }
  }
}
const FACTCHECK_USAGE = 'usage: gr factcheck --file factcheck.json [--model M]   ({ "rows": [{ "statement", "where": "path:line", "contradicts": "path:line", "why", "group": "changed" | "already" }], "checked": N }; schema: references/effort-levels.md; "-" reads stdin)'
/** Said whenever a part of the pass is stored without its model: the page then cannot say who did it. */
const NO_MODEL = 'no --model given: the page shows "model not recorded" for this. Store it again with --model "<the model that wrote it>"'
const factLine = (res) => `fact check stored: ${res.rows} statement(s) that do not hold, ${res.notes} with a note beside the code`
/** Whether a write stores something only a server with effort levels keeps. An older one
 *  would accept the call and drop that part without a word, so it is refused here. */
const storesEffort = (name, o) => name === 'factcheck' || name === 'effort-done' || (name === 'comment' && o.finding != null) || (name === 'annotate' && o.walkthrough?.factCheck != null)
const once = (fn) => { let v; return () => (v ??= fn()) }
/** Run one operation as its own command. */
async function runOp(name, o, opt) {
  const sessionId = await currentSession(opt)
  const ctx = { repo: once(async () => (await rpc('loadSession', sessionId)).session.repo) }
  const op = await builders[name](o, ctx)
  await ensureServer(opt); if (storesEffort(name, o)) needEffort()
  const res = await forRequest(op.request, () => rpc(op.channel, sessionId, ...op.args))
  return { sessionId, op, res }
}
/** …and print what it did (or the raw result with --json). */
async function runAndPrint(name, o, opt) {
  const { sessionId, op, res } = await runOp(name, o, opt)
  if (opt.json) return printJson(res)
  const comments = op.needsComments && res.commentIds?.length ? (await rpc('loadSession', sessionId)).state.comments : null
  for (const l of op.lines(res, comments)) out(l)
}

// ── commands ─────────────────────────────────────────────────
const commands = {
  async serve(pos, opt) {
    const port = await ensureServer(opt)
    const info = await rpcAt(port, 'info')
    out(`guided-review server: ${baseUrl(port)} (pid ${info.pid}, version ${info.version})`)
    out(`data: ${info.home}\nlog: ${LOG_FILE}`)
  },
  async stop(pos, opt) {
    const st = readState()
    const info = st.port ? await probe(st.port) : null
    if (!info || !sameHome(info)) { out('no guided-review server is running'); return }
    // one server serves every review on this machine: stopping it cuts off other
    // sessions' listeners and the reviewer's open tabs, so that has to be asked for
    if ((info.tabs || info.bridges) && !opt.force) {
      const who = [info.tabs ? `${info.tabs} review tab(s)` : '', info.bridges ? `${info.bridges} listening Claude Code session(s)` : ''].filter(Boolean).join(' and ')
      fail(`not stopped: ${who} connected to this server, possibly for other reviews. It stops by itself when idle. To stop it anyway: gr stop --force`)
    }
    try { process.kill(info.pid, 'SIGTERM') } catch { /* already gone */ }
    for (let i = 0; i < 40 && await probe(st.port); i++) await sleep(100)
    out(`stopped server pid ${info.pid}`)
  },
  async status(pos, opt) {
    const st = readState()
    let info = st.port ? await probe(st.port) : null
    if (info && !sameHome(info)) info = null
    if (opt.json) return printJson({ running: Boolean(info), info, home: HOME })
    out(info ? `running: ${baseUrl(info.port)} pid ${info.pid}, ${info.tabs} UI tab(s) open\ndata: ${info.home}` : 'not running (start with: gr serve)')
  },
  async doctor() {
    const row = (ok, label, detail) => out(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
    row(Number(process.versions.node.split('.')[0]) >= 20, `node ${process.version}`, 'needs >= 20')
    const g = (() => { try { return execFileSync('git', ['--version'], { encoding: 'utf8' }).trim() } catch { return null } })()
    row(Boolean(g), g || 'git', g ? '' : 'git not found on PATH')
    row(fs.existsSync(path.join(APP, 'web', 'dist', 'index.html')), 'web UI built', path.join(APP, 'web', 'dist'))
    const st = readState(); const info = st.port ? await probe(st.port) : null
    out(`${info ? 'ok  ' : 'idle'}  server${info ? ` — ${baseUrl(info.port)}` : ' — not running (starts on demand)'}`)
    out(`      data — ${HOME}`)
  },

  async review(pos, opt) {
    const where = locate(opt); const repo = where.repo
    const effort = effortArg(opt.effort)
    await ensureServer(opt)
    await rpc('openRepo', repo)
    let sessionId; let resumed = false; let notes = []
    if (opt.resume) {
      if (opt.session) sessionId = Number(opt.session)
      else if (pos[0] || opt['working-tree']) {
        const r = resolveSpec(where, pos[0], opt)
        const hit = r.same ? null : await rpc('findSession', repo, r.base, r.compare, { direct: r.direct })
        if (!hit) fail(`no saved review for ${r.base} → ${r.compare} in ${repo}. Saved: ${(await rpc('listSessions', repo)).map((s) => `#${s.id} ${s.pair.base.symbol} → ${s.pair.compare.symbol}`).join('; ') || '(none)'}`)
        sessionId = hit.sessionId
      } else {
        const sessions = await rpc('listSessions', repo)
        if (opt.list) {
          if (opt.json) return printJson(sessions)
          if (!sessions.length) out(`no saved reviews for ${repo}`)
          for (const s of sessions) out(`#${s.id}  ${pairLabel(s.pair, s.direct)}  ${s.title || '(no walkthrough yet)'} · ${s.effort ? `effort ${s.effort} (${EFFORT[s.effort]?.covers ?? '?'}) · ` : ''}${s.unresolved} open comment(s) · ${s.pendingRequests} pending request(s) · ${s.updatedAt}`)
          return
        }
        if (!sessions.length) fail(`no saved reviews for ${repo}. Start one: gr review <commit|A..B|branch|--working-tree>`)
        sessionId = sessions[0].id
        if (sessions.length > 1) notes.push(`resumed the most recently touched of ${sessions.length} saved reviews; list them with: gr review --resume --list (then --session N)`)
      }
      resumed = true
    } else {
      const r = resolveSpec(where, pos[0], opt); notes = r.notes
      const preview = r.same ? null : await rpc('previewReview', repo, r.base, r.compare, { direct: r.direct })
      if (!preview || (preview.files.length === 0 && !opt.force)) {
        const label = preview ? `${preview.session.pair.base.symbol} → ${preview.session.pair.compare.symbol}` : `${r.base} → ${r.compare}`
        out(`EMPTY DIFF: ${label} has no changes${r.kind === 'working-tree' ? ' (the working tree is clean)' : ''}. Nothing to review; no session was created.${preview ? ' (--force opens it anyway.)' : ''}`)
        for (const n of notes) out(`note: ${n}`)
        return
      }
      const started = await rpc('startSession', repo, r.base, r.compare, { fresh: Boolean(opt.new), direct: r.direct, ...(effort ? { effort } : {}) })
      sessionId = started.sessionId; resumed = started.resumed
    }
    // a review that is resumed keeps its level unless one is named: then it is raised or
    // lowered from here on. One made before levels existed gets the default now.
    let effortNote = ''
    if (!hasEffort()) effortNote = `the running review server (version ${SERVER?.version ?? 'unknown'}) is older than this gr and does not know effort levels${effort ? `, so --effort ${effort} was not applied` : ''}; they need a restart of it (gr stop --force, after telling the reviewer: one server serves every open review)`
    else if (resumed && effort) effortNote = effortChange(await rpc('setEffort', sessionId, effort))
    const loaded = await rpc('loadSession', sessionId)
    if (hasEffort() && !loaded.session.effort) {
      await rpc('setEffort', sessionId, DEFAULT_EFFORT); loaded.session.effort = DEFAULT_EFFORT
      effortNote = `this review had no effort level recorded: it runs at ${DEFAULT_EFFORT}, the default, from now on (--effort changes it)`
    }
    if (effortNote) notes.push(effortNote)
    setCurrent(repo, sessionId)
    const port = await ensureServer()
    const url = reviewUrl(port, sessionId)
    const opened = opt['no-open'] ? false : openBrowser(url)
    const d = stats(loaded); const pair = loaded.session.pair; const st = loaded.state
    const info = {
      sessionId, resumed, url, repo, direct: loaded.session.direct,
      base: { ref: pair.base.symbol, kind: pair.base.kind, sha: pair.base.kind === 'branch' ? commitSha(repo, pair.base.symbol) : pair.base.anchorSha },
      compare: { ref: pair.compare.symbol, kind: pair.compare.kind, sha: loaded.headSha || pair.compare.anchorSha },
      ...d, hasWalkthrough: Boolean(st.walkthrough), comments: st.comments.length,
      openComments: st.comments.filter((c) => c.status === 'queued' || c.status === 'sent').length,
      staleComments: st.comments.filter((c) => c.status === 'outdated' || c.lineGone).length,
      pendingRequests: st.requests.filter((r) => r.status === 'pending' || r.status === 'running').length,
      approved: loaded.approved, reviewedAtSha: st.reviewedAtSha ?? null, newSinceReview: hasDelta(loaded),
      ...(hasEffort() ? { effort: loaded.session.effort ?? DEFAULT_EFFORT, effortParts: effortStatus(loaded) } : {}),
      artifacts: loaded.artifacts.map((a) => ({ role: a.role, path: a.path })), presence: loaded.presence, notes
    }
    if (opt.json) return printJson(info)
    out(`${resumed ? 'Resumed' : 'Opened'} review #${sessionId}: ${pairLabel(pair, loaded.session.direct)}`)
    out(`${d.files} file(s), +${d.add} −${d.del}, ${d.commits} commit(s)${d.dirty ? ', working tree has uncommitted changes' : ''}${d.flags.length ? ` · ${d.flags.join(', ')}` : ''}`)
    if (info.artifacts.length) out(`spec/plan: ${info.artifacts.map((a) => `${a.path} (${a.role})`).join(', ')}`)
    out(`walkthrough: ${st.walkthrough ? `"${st.walkthrough.title}" (${st.walkthrough.sections.length} sections)` : 'none yet'} · comments: ${info.comments} (${info.openComments} open, ${info.staleComments} stale) · ${info.approved ? 'approved' : 'not approved'}`)
    if (hasEffort()) for (const l of effortLines(loaded, sessionId)) out(l)
    if (info.newSinceReview) out(`NEW SINCE LAST REVIEW: the code changed since the ${loaded.since.kind} state ${short(loaded.since.sha)} — see: gr drift`)
    if (loaded.refMissing) out(`WARNING: the ${loaded.refMissing.side} ref ${loaded.refMissing.symbol} no longer resolves`)
    if (info.pendingRequests) out(`${info.pendingRequests} request(s) from the reviewer are waiting — gr listen (or gr wait) delivers them`)
    for (const n of notes) out(`note: ${n}`)
    out(`${opened ? 'Opened in your browser' : 'UI'}: ${url}`)
    out('next: start "gr listen" as a background Monitor to receive what the reviewer asks for in the UI (fallback when a Monitor is not available: "gr wait")')
  },
  async open(pos, opt) {
    const sessionId = await currentSession(opt); const port = await ensureServer()
    const url = reviewUrl(port, sessionId); openBrowser(url); out(url)
  },
  async sessions(pos, opt) {
    const repo = repoRoot(opt)
    const sessions = await rpc('listSessions', repo, Boolean(opt['include-archived']))
    if (opt.json) return printJson(sessions)
    if (!sessions.length) out(`no saved reviews for ${repo}`)
    for (const s of sessions) out(`#${s.id}${s.archived ? ' [archived]' : ''}  ${pairLabel(s.pair, s.direct)}  ${s.title || '(no walkthrough)'} · ${s.effort ? `effort ${s.effort} (${EFFORT[s.effort]?.covers ?? '?'}) · ` : ''}${s.unresolved} open comment(s) · ${s.updatedAt}`)
  },
  async archive(pos, opt) { const id = Number(pos[0] ?? await currentSession(opt)); await rpc('archiveSession', id, true); out(`archived review #${id} (restore: gr unarchive ${id})`) },
  async unarchive(pos) { if (!pos[0]) fail('usage: gr unarchive <sessionId>'); await rpc('archiveSession', Number(pos[0]), false); out(`restored review #${pos[0]}`) },

  async diff(pos, opt) {
    const loaded = await rpc('loadSession', await currentSession(opt))
    if (opt.json) return printJson(opt.file ? findFile(loaded, opt.file) : loaded.files)
    printDiff(loaded, opt)
  },
  async state(pos, opt) {
    const sessionId = await currentSession(opt)
    const loaded = await rpc('loadSession', sessionId)
    const d = stats(loaded)
    if (opt.json) {
      return printJson(opt.full ? loaded : {
        sessionId, session: loaded.session, state: loaded.state, commits: loaded.commits, headSha: loaded.headSha, diffBase: loaded.diffBase,
        artifacts: loaded.artifacts.map((a) => ({ role: a.role, path: a.path, title: a.title })), dirty: loaded.dirty, apply: loaded.apply,
        approved: loaded.approved, approvals: pageApprovals(loaded), since: loaded.since ?? null, signature: loaded.signature, visualStale: loaded.visualStale, presence: loaded.presence, stats: d,
        ...(hasEffort() ? { effort: loaded.session.effort ?? DEFAULT_EFFORT, effortParts: effortStatus(loaded) } : {})
      })
    }
    const st = loaded.state; const w = st.walkthrough
    out(`review #${sessionId}: ${pairLabel(loaded.session.pair, loaded.session.direct)} · ${d.files} file(s) +${d.add} −${d.del}${d.dirty ? ' · uncommitted changes' : ''}`)
    out(`approved: ${loaded.approved ? 'yes (this exact state)' : st.approvals.length ? `no — last approved at ${short(st.approvals.at(-1).sha)}, the code has changed since` : 'no'} · reviewed at: ${short(st.reviewedAtSha) || '—'} · head: ${short(loaded.headSha)}`)
    for (const a of pageApprovals(loaded)) out(`approval ${a.request} (made in the page at ${short(a.sha)}${a.uncommitted ? ' with its uncommitted changes' : ''}, ${a.at}): ${a.withdrawn ? 'WITHDRAWN' : a.current ? 'stands for this exact state' : 'stands, but the code has CHANGED since: it does not cover this state'}`)
    if (hasEffort()) for (const l of effortLines(loaded, sessionId)) out(l)
    if (!w) out('walkthrough: none yet (gr annotate)')
    else {
      out(`\n# ${w.title}\n${w.summary}`)
      for (const s of w.sections) out(`\n## [${s.id}] ${s.name}${st.reviewedSections.includes(s.id) ? '  ✓ reviewed' : ''}\n${s.desc}\n${s.what}\nfiles: ${s.files.join(', ')}`)
      if (w.questions.length) { out('\nopen questions:'); for (const q of w.questions) out(`  [${q.id}] ${q.text}${q.options?.length ? ` (${q.options.join(' | ')})` : ''}`) }
      if (w.planMap) {
        out('\nspec/plan check:')
        for (const a of w.planMap.acceptance) out(`  ${a.met === true ? 'MET    ' : a.met === 'partial' ? 'PARTIAL' : 'UNMET  '} ${a.text}`)
        for (const s of w.planMap.steps) out(`  step ${s.n} ${s.status}: ${s.text}`)
        for (const v of w.planMap.deviations) out(`  DEVIATION: ${v.text}`)
      }
    }
    if (st.factCheck) printFacts(st.factCheck, loaded.signature)
    const v = st.visual
    out(`\nvisual: ${v ? `${v.views.map((x) => `${x.title} (${x.kind}, ${x.nodes.length} nodes)`).join(' · ')} · drawn at ${short(v.endSha)}${loaded.visualStale ? ' — the code CHANGED since' : ''}` : 'none yet (gr visualize)'}`)
    const viewed = loaded.files.filter((f) => f.viewed)
    out(`viewed files: ${viewed.length}/${d.files}${viewed.length ? ` (${viewed.map((f) => `${f.path}${f.viewed === 'changed' ? ' — CHANGED since viewed' : ''}`).join(', ')})` : ''}`)
    const pending = pendingCount(st.comments)
    out(`comments: ${st.comments.length}${pending ? ` · ${pending} pending (written by the reviewer, not sent to Claude Code yet)` : ''}`); for (const c of st.comments) out(fmtComment(c))
    const open = st.requests.filter((r) => r.status === 'pending' || r.status === 'running')
    out(`requests waiting: ${open.length}`); for (const r of open) out(fmtRequest(r))
    out(`conversation: ${st.messages.length} message(s) · Claude Code presence as the UI shows it: ${loaded.presence}`)
  },
  async drift(pos, opt) {
    const sessionId = await currentSession(opt)
    const loaded = await rpc('loadSession', sessionId)
    const st = loaded.state; const head = loaded.headSha; const since = loaded.since
    const files = loaded.files.filter((f) => f.sinceHunks != null).map((f) => ({
      path: f.path, binary: f.binary, add: f.sinceHunks.flatMap((h) => h.lines).filter((l) => l.kind === 'add').length,
      del: f.sinceHunks.flatMap((h) => h.lines).filter((l) => l.kind === 'del').length, sinceHunks: f.sinceHunks
    }))
    let commits = []
    if (since?.moved) {
      const idx = loaded.commits.findIndex((c) => c.sha === since.sha)
      commits = idx >= 0 ? loaded.commits.slice(0, idx) : loaded.commits.slice(0, (await rpc('driftSince', sessionId, since.sha)).commits)
    }
    const info = {
      sessionId, head, baseline: since?.sha ?? null, baselineKind: since?.kind ?? null, moved: Boolean(since?.moved), commits, files,
      dirty: loaded.dirty, approvedThisState: loaded.approved, changedSinceViewed: loaded.files.filter((f) => f.viewed === 'changed').map((f) => f.path)
    }
    if (opt.json) return printJson(info)
    if (!since) { out('no baseline yet: this review has no walkthrough and no approval, so there is nothing to compare "since".'); return }
    if (!info.moved && !files.length) { out(`no drift: the compare side is still at ${short(head)}, the ${since.kind} state.`); return }
    if (info.moved) {
      out(`${commits.length} new commit(s) since the ${since.kind} state ${short(since.sha)} (now ${short(head)}):`)
      for (const c of commits) out(`  ${short(c.sha)} ${c.subject}`)
      if (loaded.dirty) out('the working tree also has uncommitted changes (labelled staged/unstaged in gr diff)')
    } else out(`no new commits since the ${since.kind} state ${short(since.sha)}, but the working tree has uncommitted changes:`)
    for (const f of files) {
      out(`\n## ${f.path} (${f.binary ? 'binary changed' : `+${f.add} −${f.del}`} since ${since.kind})`)
      printHunks(f.sinceHunks, { labels: false })
    }
    if (info.changedSinceViewed.length) out(`\nchanged since the reviewer marked them viewed: ${info.changedSinceViewed.join(', ')}`)
    out(`\n${loaded.approved ? 'This exact state is approved.' : st.approvals.length ? 'The earlier approval does NOT cover this state.' : 'Not approved.'}`)
  },

  async annotate(pos, opt) {
    const src = opt.file || pos[0]
    if (!src) fail('usage: gr annotate --file walkthrough.json [--request ID]   (schema: references/walkthrough-schema.md; "-" reads stdin)')
    let walkthrough
    try { walkthrough = JSON.parse(src === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(src), 'utf8')) } catch (e) { fail(`cannot read walkthrough JSON: ${e.message}`) }
    await runAndPrint('annotate', { walkthrough, request: opt.request, model: opt.model }, opt)
  },
  /** The fact check on its own: for a review raised to `check` after its walkthrough was
   *  written, and for one whose walkthrough is not rewritten. */
  async factcheck(pos, opt) {
    const src = opt.file || pos[0]
    if (!src) fail(FACTCHECK_USAGE)
    let factCheck
    try { factCheck = JSON.parse(src === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(src), 'utf8')) } catch (e) { fail(`cannot read the fact check JSON: ${e.message}`) }
    await ensureServer(opt); needEffort()
    await runAndPrint('factcheck', { factCheck, model: opt.model }, opt)
  },
  /** The effort level of the current review: show it, change it (`gr effort bugs`), or
   *  record that the bug hunt was done at this state (`gr effort --done bugs`). */
  async effort(pos, opt) {
    const level = effortArg(pos[0] ?? opt.effort ?? null)
    await ensureServer(opt); needEffort()
    if (opt.done != null && level) fail('gr effort --done bugs records the bug hunt; gr effort LEVEL changes the level. One at a time.')
    if (opt.done != null) return runAndPrint('effort-done', { level: opt.done, model: opt.model }, opt)
    const sessionId = await currentSession(opt)
    const set = level ? await rpc('setEffort', sessionId, level) : null
    const loaded = await rpc('loadSession', sessionId)
    if (opt.json) return printJson({ sessionId, effort: loaded.session.effort ?? DEFAULT_EFFORT, was: set?.was ?? null, parts: effortStatus(loaded) })
    out(`review #${sessionId}`)
    for (const l of effortLines(loaded, sessionId)) out(l)
    if (set && effortChange(set)) out(`note: ${effortChange(set)}`)
  },

  async visualize(pos, opt) {
    const usage = 'usage: gr visualize --file visual.json [--request ID]   (schema: references/visual-schema.md; "-" reads stdin)'
    const src = opt.file || pos[0]
    if (!src) fail(usage)
    let visual
    try { visual = JSON.parse(src === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(src), 'utf8')) } catch (e) { fail(`cannot read the visual JSON: ${e.message}`) }
    await runAndPrint('visualize', { visual, request: opt.request }, opt)
  },

  async comment(pos, opt) { await runAndPrint('comment', { ...opt, text: opt.text || pos.join(' ') }, opt) },
  async comments(pos, opt) {
    const st = (await rpc('loadSession', await currentSession(opt))).state
    const list = st.comments.filter((c) => !opt.status || c.status === opt.status)
    if (opt.json) return printJson(list)
    if (!list.length) out(opt.status ? `no ${opt.status} comments` : 'no comments')
    for (const c of list) out(fmtComment(c))
  },
  async reply(pos, opt) { await runAndPrint('reply', { ...opt, id: pos[0], text: opt.text || pos.slice(1).join(' ') }, opt) },
  async resolve(pos, opt) { await runAndPrint('resolve', { ...opt, id: pos[0] }, opt) },
  async reopen(pos, opt) { await runAndPrint('reopen', { id: pos[0] }, opt) },
  async 'delete-comment'(pos, opt) { await runAndPrint('delete-comment', { id: pos[0] }, opt) },

  async focus(pos, opt) {
    const { sessionId, op, res } = await runOp('focus', opt, opt)
    if (res.tabs === 0) {
      const port = await ensureServer(); const { expect: _expect, ...t } = op.target
      const url = reviewUrl(port, sessionId, t); openBrowser(url); out(`no review tab was open — opened ${url}`)
    } else out(op.lines(res)[0])
  },
  async tour(pos, opt) {
    const sessionId = await currentSession(opt)
    const stops = stopsFrom(opt, { jsonFile: true })
    if (stops.length < 2 || stops.length > 8) fail('a tour needs 2–8 stops: --stop "src/a.ts:12 | why this matters" (repeat), or --file stops.json')
    const { tabs } = await rpc('uiAction', sessionId, { kind: 'tour', stops, ...(opt.loop ? { loop: true } : {}) })
    out(`${stops.length}-stop tour sent to ${tabs} open tab(s): ${stops.map((s) => anchorLabel(s.target)).join(' → ')}`)
    if (tabs === 0) out('no review tab is open (gr open), so nobody saw it')
  },
  async say(pos, opt) {
    const text = opt.text || pos.join(' ')
    if (!text) fail('usage: gr say "status line shown in the review UI"')
    const { tabs } = await rpc('uiAction', await currentSession(opt), { kind: 'status', text }); out(`shown in ${tabs} tab(s)`)
  },
  /** Record something said in the terminal in the review's conversation. */
  async note(pos, opt) { await runAndPrint('note', { ...opt, text: opt.text || pos.join(' ') }, opt) },
  async artifact(pos, opt) {
    const sessionId = await currentSession(opt)
    const [verb, p] = pos
    const cur = (await rpc('loadSession', sessionId)).state.artifacts
    if (verb === 'list' || !verb) {
      if (opt.json) return printJson(cur)
      if (!cur.length) out('no spec/plan files attached')
      for (const a of cur) out(`${a.role}  ${a.path}`)
      return
    }
    if (!p || !['add', 'remove'].includes(verb)) fail('usage: gr artifact add PATH --role spec|plan · gr artifact remove PATH · gr artifact list')
    if (verb === 'add') {
      if (!['spec', 'plan'].includes(opt.role)) fail('--role must be spec or plan')
      await rpc('setArtifacts', sessionId, [...cur.filter((a) => a.path !== p), { role: opt.role, path: p }])
      out(`attached ${p} as the ${opt.role}`)
    } else {
      if (!cur.some((a) => a.path === p)) fail(`${p} is not attached. Attached: ${cur.map((a) => a.path).join(', ') || '(none)'}`)
      await rpc('setArtifacts', sessionId, cur.filter((a) => a.path !== p)); out(`detached ${p}`)
    }
  },

  async viewed(pos, opt) { await runAndPrint('viewed', { file: opt.file || pos[0], unset: opt.unset }, opt) },
  async 'section-reviewed'(pos, opt) {
    const sessionId = await currentSession(opt)
    const loaded = await rpc('loadSession', sessionId)
    const id = pos[0]
    if (!loaded.state.walkthrough?.sections.some((s) => s.id === id)) fail(`no section ${id}. Sections: ${(loaded.state.walkthrough?.sections ?? []).map((s) => s.id).join(', ') || '(no walkthrough yet)'}`)
    const set = new Set(loaded.state.reviewedSections); if (opt.unset) set.delete(id); else set.add(id)
    await rpc('saveUiState', sessionId, { reviewedSections: [...set] })
    out(`section ${id}: ${opt.unset ? 'not reviewed' : 'reviewed'}`)
  },
  async approve(pos, opt) {
    if (!opt['confirmed-by-user']) fail('refused: approval is the human reviewer\'s decision. Only run this when the user explicitly asked to approve this review, and then pass --confirmed-by-user. Finishing a walkthrough is not a reason to approve.')
    const sessionId = await currentSession(opt)
    await rpc('approve', sessionId)
    const loaded = await rpc('loadSession', sessionId)
    out(`review #${sessionId} approved at ${short(loaded.headSha)}${loaded.dirty ? ' including the current uncommitted changes' : ''}. Any later change needs a new approval.`)
    out(`an approval given here makes no request: post the summary of the review yourself (gr note "…" --session ${sessionId}) and, for a branch, ask about its pull request in the terminal: ${path.join(SKILL, 'SKILL.md')}, "When the reviewer approves"`)
  },
  async unapprove(pos, opt) {
    const sessionId = await currentSession(opt)
    await rpc('unapprove', sessionId); out(`approval withdrawn for review #${sessionId}`)
  },

  // ── requests from the reviewer ──
  /** The persistent listener: run it as a background Monitor. It never exits on its
   *  own. One line of compact JSON per event on stdout — ready, request, cancelled,
   *  changed (with --on-change), error — and nothing else; diagnostics go to stderr.
   *  It covers every review of this repository, and while it runs the UI shows Claude
   *  Code as listening. Requests it prints are claimed: they are this session's to finish. */
  async listen(pos, opt) {
    const { repo } = locate(opt)
    const emit = (ev) => process.stdout.write(JSON.stringify(ev) + '\n')
    const log = (s) => process.stderr.write(`gr listen: ${s}\n`)
    process.stdout.on('error', () => process.exit(0)) // the reader went away
    const delivered = new Set()
    const deliver = async (port, includeRunning) => {
      const items = await rpcAt(port, 'requestTakeAll', [repo, includeRunning, OWNER || undefined])
      const loaded = new Map()
      for (const item of items) {
        const key = `${item.sessionId}:${item.request.id}`
        // on a reconnect, a request this process already handed over is not news
        // (one that went to another session and came back is: it is printed again)
        if (item.resumed && (item.yours || !OWNER) && delivered.has(key)) continue
        delivered.add(key)
        // (a follow-up question needs the review too: its thread so far is read from it)
        // (and an approval: what the review holds is counted from it)
        if ((item.request.kind === 'apply' || item.request.kind === 'decisions' || item.request.kind === 'approved' || item.request.follows) && !loaded.has(item.sessionId)) {
          const load = () => rpcAt(port, 'loadSession', [item.sessionId]).catch(() => null)
          loaded.set(item.sessionId, await load() ?? await sleep(300).then(load))      // once more: the request is claimed and will not be printed again
        }
        emit(requestEvent(item, loaded.get(item.sessionId)))
      }
    }
    let ready = false; let down = false; let backoff = 500
    for (;;) {
      const ac = new AbortController()
      try {
        PORT = null
        const port = await ensureServer(opt)
        const events = await openEvents(port, `bridge=1&listen=1&repo=${encodeURIComponent(repo)}${ownerQuery()}${opt['on-change'] ? '&changes=1' : ''}`, ac.signal)
        const reviews = (await rpcAt(port, 'listSessions', [repo])).map((s) => s.id)
        if (!ready) emit({ type: 'ready', repo, url: `${baseUrl(port)}/#/repo?path=${encodeURIComponent(repo)}`, reviews })
        else log(`reconnected to ${baseUrl(port)}`)
        ready = true; down = false; backoff = 500
        await deliver(port, true) // includes requests an earlier session claimed and never finished
        for await (const { channel, msg } of events) {
          try {
            // a presence change can mean another session went away and left a request claimed
            if (channel === 'session:changed' || channel === 'presence') await deliver(port, false)
            else if (channel === 'request:cancelled') emit({ type: 'cancelled', session: msg.sessionId, id: msg.requestId })
            else if (channel === 'repo:changed' && opt['on-change']) {
              const loaded = await rpcAt(port, 'loadSession', [msg.sessionId])
              // counted from the approved or reviewed state; a review with neither has
              // no baseline, so the counts then describe the whole comparison
              const since = loaded.since?.sha ?? loaded.state.reviewedAtSha ?? loaded.diffBase
              const d = await rpcAt(port, 'driftSince', [msg.sessionId, since])
              emit({ type: 'changed', session: msg.sessionId, commits: d.commits, files: d.files, add: d.add, del: d.del, dirty: d.dirty, head: short(d.headSha), since: loaded.since?.kind ?? (loaded.state.reviewedAtSha ? 'reviewed' : 'start of the comparison') })
            }
          } catch (e) {
            if (e instanceof Fail && e.code === 3) throw e // the server is gone: reconnect
            emit({ type: 'error', message: e.message })
          }
        }
        throw new Fail('the review server closed the connection', 3)
      } catch (e) {
        ac.abort()
        // before the first connection a refusal is a setup problem (UI not built, port
        // owned by another data directory): say so and stop instead of retrying forever
        if (!ready && e instanceof Fail && e.code !== 3) throw e
        const message = e instanceof Fail ? e.message : e.cause?.code || e.message
        if (!down) emit({ type: 'error', message: `${message} — reconnecting (requests made meanwhile are delivered once connected)` })
        else log(message)
        down = true
        await sleep(backoff); backoff = Math.min(backoff * 2, 10_000)
      }
    }
  },
  /** The fallback when a persistent listener is not available: block until the
   *  reviewer asks for something in the UI (any review of this repository), or, with
   *  --on-change, until the code of the current review changes. Requests it returns
   *  are claimed; ones claimed earlier and never finished are returned again. */
  async wait(pos, opt) {
    const sessionId = await currentSession(opt)
    const port = await ensureServer()
    const repo = (await rpcAt(port, 'loadSession', [sessionId])).session.repo // also fails early on an unknown review
    const ac = new AbortController()
    const events = await openEvents(port, `bridge=1&repo=${encodeURIComponent(repo)}&session=${sessionId}${ownerQuery()}`, ac.signal)
    let result = null
    const timer = opt.timeout ? setTimeout(() => { result ??= { type: 'timeout' }; ac.abort() }, Number(opt.timeout) * 1000) : null
    const take = async (includeRunning) => {
      if (result) return
      const items = await rpcAt(port, 'requestTakeAll', [repo, includeRunning, OWNER || undefined])
      if (items.length) result ??= { type: 'requests', items }
    }
    try {
      await take(true)
      if (!result) {
        for await (const { channel, msg } of events) {
          if (channel === 'session:changed' || channel === 'presence') await take(false)
          else if (channel === 'repo:changed' && opt['on-change'] && msg.sessionId === sessionId) result ??= { type: 'change', signature: msg.signature, headSha: msg.headSha, dirty: msg.dirty }
          if (result) break
        }
      }
    } catch (e) {
      if (e instanceof Fail) throw e
      if (!result) fail(`lost the connection to the review server while waiting (${e.cause?.code || e.message}). Run gr wait again; it restarts the server if needed.`, 3)
    } finally { if (timer) clearTimeout(timer) }
    // the stream ending on its own (not our timeout, not a result) means the server went away
    if (!result) fail('the review server closed the connection while waiting. Run gr wait again; it restarts the server if needed.', 3)
    ac.abort()
    if (result.type === 'timeout') { if (opt.json) printJson(result); else out('no requests'); return }
    if (result.type === 'change') {
      const loaded = await rpcAt(port, 'loadSession', [sessionId])
      result.since = loaded.since?.sha ?? loaded.state.reviewedAtSha ?? loaded.diffBase
      result.drift = await rpcAt(port, 'driftSince', [sessionId, result.since])
      if (opt.json) return printJson(result)
      const d = result.drift
      out(`the code under review changed: ${d.commits} new commit(s), ${d.files} file(s) +${d.add} −${d.del} since ${short(result.since)}${d.dirty ? ', with uncommitted edits' : ''} — see: gr drift`)
      return
    }
    const loaded = new Map()
    for (const item of result.items) if (!loaded.has(item.sessionId)) loaded.set(item.sessionId, await rpcAt(port, 'loadSession', [item.sessionId]).catch(() => null))
    if (opt.json) return printJson({ type: 'requests', requests: result.items.map((item) => requestEvent(item, loaded.get(item.sessionId))) })
    out(`the reviewer made ${result.items.length} request(s) in the UI. They are now yours; the UI shows them as running.`)
    for (const item of result.items) { out(); printRequest(item, loaded.get(item.sessionId)) }
    out('\nwhen finished, run "gr wait" again to keep listening')
  },
  async requests(pos, opt) {
    const st = (await rpc('loadSession', await currentSession(opt))).state
    const list = st.requests.filter((r) => opt.all || r.status === 'pending' || r.status === 'running')
    if (opt.json) return printJson(list)
    if (!list.length) out(opt.all ? 'no requests' : 'no pending or running requests')
    for (const r of list) out(fmtRequest(r))
  },
  async answer(pos, opt) { await runAndPrint('answer', { ...opt, request: pos[0], text: opt.text || pos.slice(1).join(' '), stops: opt.stop }, opt) },
  async progress(pos, opt) { await runAndPrint('progress', { request: pos[0], text: opt.text || pos.slice(1).join(' ') }, opt) },
  async done(pos, opt) { await runAndPrint('done', { request: pos[0], text: opt.text || pos.slice(1).join(' ') }, opt) },
  async fail(pos, opt) { await runAndPrint('fail', { request: pos[0], text: opt.text || pos.slice(1).join(' ') }, opt) },

  /** Many writes in one call, applied as one atomic update (one refresh of the page):
   *  a JSON array of operations in the vocabulary of the commands above. */
  async batch(pos, opt) {
    const usage = `usage: gr batch --file ops.json | -    a JSON array such as [{"op":"reply","id":"c3","text":"…"},{"op":"resolve","id":"c3","verdict":"addressed","note":"…"},{"op":"done","request":"r5"}]; ops: ${Object.keys(builders).join(', ')}`
    const src = opt.file || pos[0]
    if (!src) fail(usage)
    let list
    try { list = JSON.parse(src === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(src), 'utf8')) } catch (e) { fail(`cannot read the batch JSON: ${e.message}`) }
    if (!Array.isArray(list) || !list.length) fail(`a batch is a non-empty JSON array of operations. ${usage}`)
    const sessionId = await currentSession(opt)
    const ctx = { repo: once(async () => (await rpc('loadSession', sessionId)).session.repo) }
    const built = []
    for (const [i, o] of list.entries()) {
      const name = o?.op
      if (typeof name !== 'string' || !Object.hasOwn(builders, name)) fail(`operation ${i + 1}: unknown op ${JSON.stringify(name)} — nothing was applied. Known ops: ${Object.keys(builders).join(', ')}`)
      try { built.push(await builders[name](o, ctx)) } catch (e) {
        if (!(e instanceof Fail)) throw e
        fail(`operation ${i + 1} (${name}): ${e.message.replace(/^usage: gr \S+ /, 'needs ')} — nothing was applied`)
      }
    }
    await ensureServer(opt); if (list.some((o) => storesEffort(o.op, o))) needEffort()
    let results
    try { ({ results } = await rpc('batch', sessionId, built.map(({ channel, args }) => ({ channel, args })))) } catch (e) {
      const m = /^operation (\d+) \([^)]*\) failed: (cancelled|displaced)/.exec(e.server ?? '')
      if (!m) throw e
      const rid = built[Number(m[1]) - 1]?.request
      process.stderr.write(`${m[2] === 'cancelled' ? `CANCELLED: the reviewer cancelled request ${rid}` : `DISPLACED: another Claude Code session now holds request ${rid}`} — stop working on it\n(operation ${m[1]} of the batch; nothing in the batch was applied)\n`)
      throw Object.assign(new Fail('', 130), { quiet: true })
    }
    if (opt.json) return printJson({ applied: built.length, results })
    const comments = built.some((op, i) => op.needsComments && results[i]?.commentIds?.length) ? (await rpc('loadSession', sessionId)).state.comments : null
    built.forEach((op, i) => { for (const l of op.lines(results[i], comments)) out(l) })
    out(`batch: ${built.length} operation(s) applied`)
  },

  async rpc(pos) {
    if (!pos[0]) fail("usage: gr rpc <channel> '[json args]'")
    let args = []
    if (pos[1]) { try { args = JSON.parse(pos[1]) } catch (e) { fail(`arguments must be a JSON array: ${e.message}`) } }
    printJson(await rpc(pos[0], ...(Array.isArray(args) ? args : [args])))
  },
  async help() {
    out(`gr — guided-review bridge. Full reference: ${path.join(SKILL, 'references', 'cli.md')}

  review <commit | A..B | branch> [--base REF] [--freeze] [--direct] [--new]   open a comparison
         [--effort read | check | bugs]  how far the review goes; each level includes the ones before it:
                                         read = the walkthrough only (on Sonnet) · check = also a fact check
                                         (on Sonnet; the default) · bugs = also a bug hunt (on the session's model)
  review --working-tree [--base REF]     uncommitted changes (staged, unstaged, untracked)
  review --resume [SPEC] [--list] [--effort LEVEL]     reopen a saved review; --effort raises or lowers its level
  diff [--file P] [--stat]   state   drift   sessions   open   archive [N]   unarchive N
  effort [read | check | bugs]           show or change the level of the current review
  effort --done bugs --model M           record that the bug hunt was done at this state
  annotate --file walkthrough.json [--request ID] [--model M]   store the walkthrough you wrote
  factcheck --file factcheck.json [--model M]          store the fact check on its own
  visualize --file visual.json [--request ID]          store diagrams of the whole change (architecture, data flow, calls)
  comment <anchor> --text T [--finding bug]   comments   reply   resolve   reopen   delete-comment
  focus <anchor>   tour --stop "path:line | note" …   say "text"   note "text" [<anchor>]
  listen [--on-change]                   persistent listener for a background Monitor: one JSON line
                                         per request the reviewer makes in the UI (any review of the repo)
  wait [--timeout S] [--on-change]       fallback without a Monitor: block until the next request
  requests [--all]   answer REQ --text T   progress REQ "text"   done REQ   fail REQ --text T
  batch --file ops.json | -              many writes in one atomic call (comment, reply, resolve, answer, done, …)
  artifact add PATH --role spec|plan | remove PATH | list
  viewed --file P   section-reviewed ID   approve --confirmed-by-user   unapprove
  serve / stop [--force] / status / doctor / rpc <channel> '[json]'

  <anchor>: --file P [--line N [--side new|old] [--expect TEXT]] | --section ID | --summary
            | --title | --question ID | --artifact PATH --line N | --step N
  common:   --repo DIR  --session N  --json  --owner ID (the Claude Code session a call is made for)`)
  }
}
for (const name of ['generate', 'chat', 'apply', 'permit', 'cancel']) commands[name] = async () => fail(`gr ${name}: ${REMOVED}`)

async function main() {
  const [cmd, ...rest] = process.argv.slice(2)
  if (!cmd || cmd === '--help' || cmd === '-h') return commands.help()
  const fn = Object.hasOwn(commands, cmd) ? commands[cmd] : null
  if (!fn) fail(`unknown command: ${cmd}. Run: gr help`)
  const { pos, opt } = parseArgs(rest)
  if (opt.help) return commands.help()
  if (opt.owner) OWNER = ownerId(opt.owner)
  await fn(pos, opt)
}
// exit only once stdout has drained — a piped reader would otherwise lose the tail
const quit = (code) => process.stdout.write('', () => process.exit(code))
main().then(() => quit(process.exitCode ?? 0), (e) => {
  if (e?.quiet) return quit(e.code)
  process.stderr.write(`gr: ${e instanceof Fail ? e.message : e.stack || e.message}\n`, () => quit(e instanceof Fail ? e.code : 1))
})
