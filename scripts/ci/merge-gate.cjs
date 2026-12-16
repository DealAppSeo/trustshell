#!/usr/bin/env node
'use strict';
/**
 * merge-gate: may this exact commit go live? Posts the commit status `merge-gate` for every open PR.
 *
 * Owner policy (2026-12-15): two model families each put a PASS report on the record, whoever wrote the change. A
 * report counts only with its checklist: every item OK, each saying what was checked. A family the commits name as
 * author never counts. Strix and all CI are green, the owner is told,
 * 12 minutes pass, and only then may LOW or MEDIUM merge. MAJOR, or any PR judged here that was ever labelled private, health,
 * finance or needs-owner, also needs the owner's passphrase-protected signature over that commit.
 *
 * Runs from the DEFAULT branch only (workflow_run, schedule), so a PR cannot edit its judge, and no PR code is
 * ever checked out. It posts as its own GitHub App: a status or notice from any other login is ignored.
 * Approval is for a COMMIT. PRs from forks are never approved on their own; move the change to a branch of this
 * repository. While an approved PR here is open, a fork PR at that same commit shares its green, because merging
 * either one merges the same approved, signed code. A `hold` or owner label on the fork PR ends that. Anything unreadable is a refusal, never a pass.
 *
 *   node scripts/ci/merge-gate.cjs            evaluate every open PR and post statuses (needs GH_TOKEN and MERGE_GATE_BOT)
 *   node scripts/ci/merge-gate.cjs --dry N    print the decision for PR N; posts nothing
 *   node scripts/ci/merge-gate.cjs --sign N   the owner, at a terminal: show PR N, ask for the passphrase, post the signature
 *
 * Limits, stated plainly:
 * - Agents share the owner's GitHub login, so a family review is evidence, not proof, at every class, and
 *   that login can remove this check. The signature cannot be forged. Closing this needs a separate
 *   non-admin account for agents.
 * - A commit status does not expire. If GitHub refuses both the read and the write, an earlier green stays
 *   until the next run. So the ruleset must also require Strix, check, gitleaks and release-hold directly.
 * ponytail: polls all open PRs each run; switch to per-PR events if open PRs ever pass a few dozen.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadRules, classify, pkgFieldsChanged } = require('./risk-class.cjs');

const CONTEXT = 'merge-gate';
const HOLD_MS = 12 * 60e3;
const STRIX = { name: 'Strix Security Review', app: 2749804 };
const ACTIONS_APP = 15368;
/** Jobs that must exist and be green, by workflow file, so a same-named job elsewhere does not count. Nothing else may be red. */
const REQUIRED_CI = { check: 'check.yml', gitleaks: 'secret-scan.yml', 'release-hold': 'release-hold.yml' };
const OWNER = 'DealAppSeo';
/** The login of the gate's own app, like `some-app[bot]`. Never github-actions[bot]: every PR workflow can write as that. */
const BOT = process.env.MERGE_GATE_BOT || '';
const SIGNERS = path.join(__dirname, '..', '..', '.github', 'owner_signers');
const OWNER_LABELS = new Set(['private', 'health', 'finance', 'needs-owner']);
const HOLD_LABELS = new Set(['hold', 'do-not-merge', 'do not merge', 'wip']);
const CLASSES = ['LOW', 'MEDIUM', 'MAJOR'];
/** Always two, whoever wrote it: commits can hide or fake their author, but one hidden family can fill only one of the two. */
const FAMILIES_NEEDED = 2;
/** The checklist of grok-review.v5. */
const REPORT_ITEMS = ['tests_ran', 'tautological_tests', 'swallowed_errors', 'unexplained_files', 'claims', 'secrets'];
const FAMILIES = [[/claude|anthropic/i, 'anthropic'], [/codex|gpt|openai/i, 'openai'], [/grok|xai/i, 'xai'],
  [/gemini|gemma|google/i, 'google'], [/qwen|alibaba/i, 'alibaba'], [/nemotron|nvidia/i, 'nvidia'], [/mistral/i, 'mistral']];

const familiesIn = (s) => FAMILIES.filter(([re]) => re.test(String(s || ''))).map(([, f]) => f);
/** The one family a reviewer names, or null when it names none or several. */
const familyOf = (s) => { const f = familiesIn(s); return f.length === 1 ? f[0] : null; };
/** What the owner signs. A signature is good for one repository, PR, commit and class. */
const payload = (repo, pr, sha, cls) => `merge-gate-v1\n${repo}#${pr}\n${sha}\n${cls}\n`;
const readyMarker = (sha) => `<!-- merge-gate:ready sha=${sha} -->`;

/** Families that wrote the commits, from co-author trailers and author names. */
function authorFamilies(commits) {
  const out = new Set();
  for (const c of commits) {
    for (const m of String(c.message || '').matchAll(/^(?:co-authored-by|agent-family):\s*(.+)$/gim)) for (const f of familiesIn(m[1])) out.add(f);
    for (const f of familiesIn(c.author)) out.add(f);
  }
  return out;
}

/** A report says what was checked: every checklist item is OK, each with its own note of 4 words or more. */
const fullReport = (body) => {
  // The checklist is the report's first table, with no fence or HTML before it: an example further down is a quote.
  const [, intro, table] = String(body).match(/^([\s\S]*?)^((?:\|.*(?:\n|$))+)/m) || [];
  if (!table || /```|~~~|<[a-z!/]/i.test(intro) || /<!--|<\/?(pre|code|details)/i.test(table)) return false;
  if (!/^\| *item *\| *status *\|.*\r?\n\|[ :|-]+\r?\n/i.test(table)) return false;
  const rows = [...table.matchAll(/^\| *(\w+) *\| *(\w+) *\| *(.*?) *\|\s*$/gm)];
  const found = REPORT_ITEMS.map((i) => rows.filter((m) => m[1] === i));
  return found.every((r) => r.length === 1 && r[0][2] === 'OK' && (r[0][3].match(/[A-Za-z0-9_]{2,}/g) || []).length >= 4)
    && new Set(found.map((r) => r[0][3])).size === REPORT_ITEMS.length;
};

/** Latest verdict of each family on this exact commit, from the reviews grok-review-loop posts. */
function familyVerdicts(reviews, sha) {
  const out = new Map();
  for (const r of [...reviews].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (r.login !== OWNER || r.sha !== sha) continue;
    // The verdict is the first line. A heading further down is a quote: it decides nothing, and two headings approve nothing.
    const body = String(r.body || '').trimStart(), m = body.match(/^### ([^#\n]+?) review of `([0-9a-f]{7,40})`: (PASS|CHANGES_REQUESTED|NOT_CHECKED)[ \t\r]*(?:\n|$)/);
    if (!m || !sha.startsWith(m[2])) continue;
    const heads = body.match(/### .+ review of `[0-9a-f]{7,40}`: (?:PASS|CHANGES_REQUESTED|NOT_CHECKED)/g);
    // An unclear reviewer can object but never approve.
    const known = familyOf(m[1]), f = known || `unclear reviewer ${m[1]}`, v = r.state === 'DISMISSED' ? 'DISMISSED' : m[3] === 'PASS' && !(known && heads.length === 1 && fullReport(body)) ? 'NO_REPORT' : m[3];
    // An objection stands until that family files a full PASS, or the objection itself is dismissed.
    if (!(out.get(f) === 'CHANGES_REQUESTED' && v !== 'PASS')) out.set(f, v);
  }
  return out;
}

/**
 * Drops only what a newer run replaced. Actions: the newest run of each workflow and event counts, with all its
 * jobs (GitHub already lists only the latest attempt). Other apps: the newest check of each name.
 */
function latestChecks(runs) {
  const key = (r) => (r.app !== ACTIONS_APP ? `${r.app}/${r.name}` : r.workflow ? `${r.workflow}/${r.event}` : `suite ${r.suite}`);
  const rank = (r) => (r.app !== ACTIONS_APP ? r.id : r.suite);
  const top = new Map();
  for (const r of runs) top.set(key(r), Math.max(top.get(key(r)) || 0, rank(r)));
  return runs.filter((r) => rank(r) === top.get(key(r)));
}

/** The checks that count, and when the replaced ones finished: a late finish still restarts the hold. */
function splitChecks(runs) {
  const checks = latestChecks(runs);
  return { checks, replacedAt: runs.filter((r) => !checks.includes(r) && r.at).map((r) => r.at) };
}

/**
 * True when a PR run on this commit could belong to another PR, whose green could hide this PR's red: it came from
 * another branch, or another PR from this branch was open when it started. `siblings`: PRs, any state.
 */
const sharedCommit = (pr, runs, siblings) => runs.filter((w) => /^pull_request/.test(w.event)).some((w) =>
  w.head_branch !== pr.head.ref
  || siblings.some((p) => p.number !== pr.number && p.created_at <= w.created_at && !(p.closed_at < w.created_at)));

/** Runs started from a fork prove nothing about this PR and must not block it. `foreign`: their check suites. */
function ownRuns(pr, all) {
  const own = (w) => (w.head_repository || {}).id === pr.head.repo.id;
  return { runs: all.filter(own), foreign: new Set(all.filter((w) => !own(w)).map((w) => w.check_suite_id)) };
}

/** PURE. Every missing condition is listed. `ready` = all but the hold; `pass` = the hold is over too. */
function decide(x, now = Date.now()) {
  const why = [];
  // A public repo: only the owner login's submitted reviews of this commit count, for the verdict or for the clock.
  const reviews = x.reviews.filter((r) => r.login === OWNER && r.sha === x.sha && r.state !== 'PENDING');
  const cls = x.labelsEver.some((l) => OWNER_LABELS.has(l.toLowerCase())) ? 'MAJOR' : (CLASSES.includes(x.cls) ? x.cls : 'MAJOR');
  if (x.draft) why.push('draft');
  if (x.shared) why.push('another PR used this commit, push a new one');
  // When the target moves on, the diff can change under the same commit. Updating the branch makes a new commit.
  if (x.behind !== 0) why.push('branch is behind its target, update it');
  // Retargeting keeps the commit but changes what merging it adds. So a review, check or
  // signature may be about the old diff, even one finished later. GitHub does not say when a commit was pushed; its
  // first run starts seconds later, so the target must have settled 5 minutes before that run.
  if (x.retargetedAt.some((t) => !x.startedAt.length || x.startedAt.some((s) => !(Date.parse(s) - Date.parse(t) > 5 * 60e3)))) why.push('target branch changed: push a new commit 5 minutes after the change');
  if (x.partial) why.push('too many commits to read, squash them');
  for (const l of x.labels) if (HOLD_LABELS.has(l.toLowerCase())) why.push(`label ${l}`);
  const authors = authorFamilies(x.commits), verdicts = familyVerdicts(reviews, x.sha);
  const passes = [...verdicts].filter(([f, v]) => v === 'PASS' && !authors.has(f)).map(([f]) => f);
  if (passes.length < FAMILIES_NEEDED) why.push(`needs PASS reports from ${FAMILIES_NEEDED} families, has ${passes.length}`);
  // GitHub's own "request changes" blocks whatever its text says, until it is dismissed.
  if (reviews.some((r) => r.state === 'CHANGES_REQUESTED')) why.push('a review requests changes');
  // The record must stay as posted: an edit could turn an objection into a pass and leave no trace here.
  if (reviews.some((r) => r.edited && r.state !== 'DISMISSED')) why.push('a review was edited after posting, push a new commit');
  for (const [f, v] of verdicts) if (v === 'CHANGES_REQUESTED') why.push(`${f} asked for changes`);
  // Every Strix run on this commit counts. They carry no PR number, so a newer green could be another PR's.
  if (!x.strixRuns.length || x.strixRuns.some((c) => c.conclusion !== 'success')) why.push('Strix not green on every run of this commit');
  const job = (c, n) => c.name === n && c.app === ACTIONS_APP && c.workflow === `.github/workflows/${REQUIRED_CI[n]}`;
  for (const n of Object.keys(REQUIRED_CI)) { const runs = x.checks.filter((c) => job(c, n)); if (!runs.some((c) => c.event === 'pull_request') || runs.some((c) => c.conclusion !== 'success')) why.push(`no green ${n}`); }
  const red = x.checks.filter((c) => !Object.keys(REQUIRED_CI).some((n) => job(c, n)) && !['success', 'neutral', 'skipped'].includes(c.conclusion));
  if (red.length) why.push(`CI not green: ${[...new Set(red.map((c) => c.name))].slice(0, 3).join(', ')}`);
  for (const s of x.statuses) if (s.context !== CONTEXT && s.state !== 'success') why.push(`status ${s.context}`);
  const signedAt = cls === 'MAJOR' ? x.signed(cls) : null;
  if (cls === 'MAJOR' && !signedAt) why.push('needs owner signature');
  const ready = why.length === 0;
  // The clock starts at the notice, and starts again at any later review, check, status, signature, label or draft change.
  // One unreadable time makes `start` NaN, and then the hold never ends.
  const start = Math.max(...[x.readyAt, ...reviews.map((r) => r.at), ...[...x.checks, ...x.strixRuns].map((c) => c.at), ...x.replacedAt, ...x.statuses.filter((s) => s.context !== CONTEXT).map((s) => s.at), ...x.changedAt, ...(signedAt ? [signedAt] : [])].map((t) => Date.parse(t || '')));
  if (ready && !(now - start >= HOLD_MS)) why.push(`12-minute hold`);
  return { cls, ready, pass: why.length === 0, why, passes, authors: [...authors] };
}

/** The latest time of any comment by the owner login with the owner's signature over this payload, or null. `signers` is the base branch's file. */
function signedBy(comments, text, signers = SIGNERS) {
  if (!fs.existsSync(signers)) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-gate-'));
  let last = null;
  try {
    for (const c of comments) {
      if (!c.user || c.user.login !== OWNER) continue; // a stranger could repost the signature to restart the clock
      const sig = String(c.body || '').replace(/\r/g, '').match(/-----BEGIN SSH SIGNATURE-----\n[A-Za-z0-9+/=\n]+-----END SSH SIGNATURE-----/);
      if (!sig) continue;
      const f = path.join(dir, 'sig'); fs.writeFileSync(f, sig[0] + '\n');
      try { execFileSync('ssh-keygen', ['-Y', 'verify', '-f', signers, '-I', 'owner', '-n', CONTEXT, '-s', f], { input: text, stdio: ['pipe', 'ignore', 'ignore'] }); if (!last || c.updated_at > last) last = c.updated_at; } catch { /* not this one */ }
    }
    return last;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ── GitHub ─────────────────────────────────────────────────────────────────────────────────────
const gh = (args) => execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'pipe'] });
const one = (p) => JSON.parse(gh([p]));
/** The target branch as it is now. GitHub's own `pr.base.sha` can lag behind it. */
const tip = (repo, pr) => one(`repos/${repo}/git/ref/heads/${pr.base.ref}`).object.sha;
const all = (p) => JSON.parse(gh([p, '--paginate', '--slurp'])).flat();

/** Only GraphQL says when a review was edited. */
function readReviews(repo, n) {
  const [owner, name] = repo.split('/');
  const q = 'query($owner:String!,$name:String!,$n:Int!,$endCursor:String){repository(owner:$owner,name:$name){pullRequest(number:$n){reviews(first:100,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{author{login} commit{oid} state body submittedAt lastEditedAt}}}}}';
  return JSON.parse(gh(['graphql', '--paginate', '--slurp', '-f', `query=${q}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `n=${n}`]))
    .flatMap((p) => p.data.repository.pullRequest.reviews.nodes).map(toReview);
}
const toReview = (v) => ({ login: v.author && v.author.login, sha: v.commit && v.commit.oid, state: v.state, body: v.body, at: v.submittedAt, edited: !!v.lastEditedAt });

function gather(repo, n) {
  const r = `repos/${repo}`, pr = one(`${r}/pulls/${n}`), sha = pr.head.sha, baseSha = tip(repo, pr);
  // Both ends are commit ids, so a push during this read cannot swap the files being classified.
  const cmp = one(`${r}/compare/${baseSha}...${sha}`), files = cmp.files || [];
  let cls = 'MAJOR';
  if (files.length > 0 && files.length < 300 && cmp.total_commits === cmp.commits.length) {
    const rules = loadRules(path.join(__dirname, 'risk-class-rules.json'));
    const names = files.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));
    let pkgChanged;
    if (names.some((f) => f.toLowerCase() === rules.packageJson.path)) {
      const pkg = (ref) => JSON.parse(gh([`${r}/contents/package.json?ref=${ref}`, '-H', 'Accept: application/vnd.github.raw']));
      try { pkgChanged = pkgFieldsChanged(pkg(baseSha), pkg(sha), rules.packageJson.majorFields); } catch { pkgChanged = undefined; }
    }
    cls = classify(names, rules, { pkgChanged }).class;
  }
  const comments = all(`${r}/issues/${n}/comments?per_page=100`);
  const told = comments.find((c) => BOT && c.user.login === BOT && c.body.includes(readyMarker(sha)));
  const events = all(`${r}/issues/${n}/events?per_page=100`), labelled = events.filter((e) => e.event === 'labeled' || e.event === 'unlabeled');
  const allRuns = all(`${r}/actions/runs?head_sha=${sha}&per_page=100`).flatMap((p) => p.workflow_runs);
  // GitHub silently stops at 1000 runs or check suites, so a red one could be missing.
  const suites = one(`${r}/commits/${sha}/check-suites?per_page=1`).total_count;
  if (allRuns.length >= 1000 || !Number.isInteger(suites) || suites < 0 || suites >= 1000) throw new Error('too many runs to read, push a new commit');
  const { runs, foreign } = ownRuns(pr, allRuns), flows = new Map(runs.map((w) => [w.check_suite_id, w]));
  return {
    repo, n, sha, base: baseSha, cls, shared: sharedCommit(pr, runs, all(`${r}/pulls?state=all&head=${encodeURIComponent(pr.head.label)}&per_page=100`)), behind: cmp.behind_by, partial: cmp.total_commits !== cmp.commits.length, draft: pr.draft, readyAt: told && told.created_at, noticeId: told && told.id,
    labels: pr.labels.map((l) => l.name),
    labelsEver: labelled.map((e) => e.label.name).concat(pr.labels.map((l) => l.name)),
    startedAt: runs.map((w) => w.created_at),
    retargetedAt: events.filter((e) => ['base_ref_changed', 'automatic_base_change_succeeded'].includes(e.event)).map((e) => e.created_at),
    changedAt: events.filter((e) => labelled.includes(e) || ['convert_to_draft', 'ready_for_review', 'reopened', 'review_dismissed'].includes(e.event)).map((e) => e.created_at),
    commits: cmp.commits.map((c) => ({ message: c.commit.message, author: c.commit.author && c.commit.author.name })),
    reviews: readReviews(repo, n),
    ...splitChecks(all(`${r}/commits/${sha}/check-runs?per_page=100`).flatMap((p) => p.check_runs).filter((c) => !foreign.has(c.check_suite && c.check_suite.id)).map((c) => {
      const w = flows.get(c.check_suite && c.check_suite.id) || {};
      return { id: c.id, name: c.name, app: c.app && c.app.id, conclusion: c.conclusion, at: c.completed_at, suite: c.check_suite && c.check_suite.id, workflow: w.path, event: w.event };
    })),
    strixRuns: all(`${r}/commits/${sha}/check-runs?check_name=${encodeURIComponent(STRIX.name)}&app_id=${STRIX.app}&filter=all&per_page=100`).flatMap((p) => p.check_runs).map((c) => ({ conclusion: c.conclusion, at: c.completed_at })),
    statuses: all(`${r}/commits/${sha}/status?per_page=100`).flatMap((p) => p.statuses).map((s) => ({ context: s.context, state: s.state, at: s.updated_at })),
    signed: (c) => signedBy(comments, payload(repo, n, sha, c)),
  };
}

function post(repo, sha, state, description) {
  gh(['-X', 'POST', `repos/${repo}/statuses/${sha}`, '-f', `state=${state}`, '-f', `context=${CONTEXT}`, '-f', `description=${description}`]);
}
/** The gate's own latest status on this commit, newest first in the list; {} when there is none. */
function current(repo, sha) {
  const s = all(`repos/${repo}/commits/${sha}/statuses?per_page=100`).find((v) => v.context === CONTEXT && v.creator && v.creator.login === BOT);
  return s ? { state: s.state, description: s.description } : {};
}

/** The owner's approval. ssh-keygen asks for the passphrase itself; this script never sees it. */
function sign(repo, n, env) {
  const key = env.MERGE_GATE_KEY || path.join(os.homedir(), '.ssh', 'merge_gate_owner');
  try { execFileSync('ssh-keygen', ['-y', '-P', '', '-f', key], { stdio: 'ignore' }); throw new Error('OPEN'); } catch (e) {
    if (e.message === 'OPEN') throw new Error(`${key} has no passphrase, so it proves nothing. Make a new one with a passphrase.`);
  }
  if (!fs.existsSync(key)) throw new Error(`no key at ${key}`);
  const x = gather(repo, n), d = decide(x), text = payload(repo, n, x.sha, d.cls);
  const pr = one(`repos/${repo}/pulls/${n}`);
  if (pr.head.sha !== x.sha || tip(repo, pr) !== x.base) throw new Error('the PR changed while it was being read; run this again');
  console.log(`${pr.html_url}\n${pr.title}\n${pr.changed_files} files, +${pr.additions} -${pr.deletions}\nStill open: ${d.why.join('; ') || 'nothing'}\n\nYou are signing:\n${text}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-gate-'));
  try {
    const f = path.join(dir, 'approval'); fs.writeFileSync(f, text);
    // No key agent: an unlocked one would sign without asking.
    execFileSync('ssh-keygen', ['-Y', 'sign', '-f', key, '-n', CONTEXT, f], { stdio: 'inherit', env: { ...env, SSH_AUTH_SOCK: path.join(dir, 'none'), SSH_ASKPASS_REQUIRE: 'never' } });
    gh(['-X', 'POST', `repos/${repo}/issues/${n}/comments`, '-f', `body=Owner approval of \`${x.sha}\` (${d.cls}).\n\n\`\`\`\n${fs.readFileSync(`${f}.sig`, 'utf8')}\`\`\``]);
    console.log('Approval posted. A new commit cancels it.');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function main(argv, env) {
  const repo = env.GITHUB_REPOSITORY || 'DealAppSeo/trustshell';
  if (argv[2] === '--dry') { console.log(JSON.stringify(decide(gather(repo, Number(argv[3]))), null, 2)); return 0; }
  if (argv[2] === '--sign') { sign(repo, Number(argv[3]), env); return 0; }
  if (!BOT || BOT === '[bot]' || BOT === 'github-actions[bot]') throw new Error('MERGE_GATE_BOT must name the gate\'s own app');
  return judgeAll(repo, { prs: all(`repos/${repo}/pulls?state=open&per_page=100`), gather, post, current, gh, ends: (n) => { const p = one(`repos/${repo}/pulls/${n}`); return `${tip(repo, p)} ${p.head.sha}`; } });
}

/**
 * Judges every open PR into the default branch. A status and CI runs belong to a COMMIT, not a PR, so two open
 * PRs on one commit could pass on each other's evidence: neither may merge until one is closed.
 */
function judgeAll(repo, io, now = Date.now()) {
  let bad = 0;
  // Anyone can open a fork PR at any commit, so forks are not judged and do not count as a twin. A fork PR that the
  // owner labelled does count: it shares this commit's status, and outsiders cannot add labels.
  const prs = io.prs.filter((v) => v.head.repo && v.head.repo.id === v.base.repo.id);
  const marked = (v) => (v.labels || []).some((l) => OWNER_LABELS.has(l.name.toLowerCase()) || HOLD_LABELS.has(l.name.toLowerCase()));
  const judged = prs.filter((v) => v.base.ref === v.base.repo.default_branch);
  // No PR judged below is on this commit, only forks or PRs into another branch: withdraw any green it once earned.
  for (const sha of new Set(io.prs.map((v) => v.head.sha))) {
    if (judged.some((v) => v.head.sha === sha)) continue;
    let shown; try { shown = io.current(repo, sha); } catch { /* unknown: post anyway */ }
    try { if (!shown || shown.state !== 'pending') io.post(repo, sha, 'pending', 'only a PR from a branch here into the default branch is judged'); }
    catch (e) { bad = 1; console.log(`${sha.slice(0, 8)} ERROR ${String(e.message).split('\n')[0]}`); }
  }
  for (const p of judged) {
    const sha = p.head.sha, twins = io.prs.filter((v) => v.head.sha === sha && (prs.includes(v) || marked(v))).map((v) => `#${v.number}`);
    // GitHub keeps at most 1000 statuses per commit and context, so post only when something changed.
    let shown; try { shown = io.current(repo, sha); } catch { /* unknown: post whatever is decided */ }
    const say = (state, text) => { const t = text.slice(0, 138); if (!shown || shown.state !== state || shown.description !== t) io.post(repo, sha, state, t); };
    try {
      if (twins.length > 1) { say('pending', `${twins.join(', ')} share this commit; close all but one`); continue; }
      const x = io.gather(repo, p.number), d = decide(x, now);
      if (x.sha !== sha) throw new Error('a new commit arrived');
      // A notice is only good while the PR stays ready. Once it is not, the notice goes and the hold starts over.
      if (!d.ready && x.noticeId) io.gh(['-X', 'DELETE', `repos/${repo}/issues/comments/${x.noticeId}`]);
      // The notice goes out before the clock can run. If it cannot be posted, the hold never starts.
      if (d.ready && !x.readyAt) {
        io.gh(['-X', 'POST', `repos/${repo}/issues/${p.number}/comments`, '-f', `body=${readyMarker(sha)}\n@${OWNER} \`${sha.slice(0, 8)}\` (${d.cls}) can merge in 12 minutes. Reviewed by: ${d.passes.join(', ')}. To stop it, add the label \`hold\`.`]);
      }
      // A push or a base change during the read would make this verdict about something else.
      if (d.pass && io.ends(p.number) !== `${x.base} ${x.sha}`) throw new Error('the PR changed while it was being read');
      say(d.pass ? 'success' : 'pending', `${d.cls}: ${d.pass ? `reviewed by ${d.passes.join(', ')}` : d.why.join('; ')}`);
      console.log(`#${p.number} ${d.pass ? 'PASS' : 'WAIT'} ${d.cls} ${d.why.join('; ')}`);
    } catch (e) {
      bad = 1; console.log(`#${p.number} ERROR ${String(e.message).split('\n')[0]}`);
      try { say('error', 'the gate could not read this PR'); } catch { console.log(`#${p.number} could not withdraw the old status`); }
    }
  }
  return bad;
}

if (require.main === module) process.exit(main(process.argv, process.env));
module.exports = { decide, judgeAll, latestChecks, splitChecks, ownRuns, sharedCommit, readReviews, toReview, familyVerdicts, authorFamilies, familyOf, payload, signedBy, CONTEXT };
