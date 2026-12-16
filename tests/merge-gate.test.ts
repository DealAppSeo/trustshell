import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const gate = require('../scripts/ci/merge-gate.cjs');
const { classify, loadRules } = require('../scripts/ci/risk-class.cjs');

const SHA = 'a'.repeat(40);
const NOW = Date.parse('2026-12-16T12:00:00Z');
const ITEMS = ['tests_ran', 'tautological_tests', 'swallowed_errors', 'unexplained_files', 'claims', 'secrets'];
const review = (who: string, verdict = 'PASS', sha = SHA, at = '2026-12-16T11:00:00Z', login = 'DealAppSeo') =>
  ({ login, sha, at, state: 'COMMENTED', body: `### ${who} review of \`${sha.slice(0, 8)}\`: ${verdict}\n\n| item | status | note |\n|---|---|---|\n${ITEMS.map((i) => `| ${i} | OK | Read the diff and checked ${i}. |`).join('\n')}\n` });
const AT = '2026-12-16T11:00:00Z';
const FLOW: Record<string, string> = { check: 'check.yml', gitleaks: 'secret-scan.yml', 'release-hold': 'release-hold.yml' };
const ci = (name: string, o = {}) => ({ name, app: 15368, conclusion: 'success', at: AT, event: 'pull_request', workflow: `.github/workflows/${FLOW[name] || 'other.yml'}`, ...o });
const base = (o = {}) => ({
  sha: SHA, base: 'base', behind: 0, partial: false, replacedAt: [], strixRuns: [{ conclusion: 'success', at: AT }], changedAt: [], retargetedAt: [], startedAt: ['2026-12-16T10:50:00Z', '2026-12-16T11:00:00Z'], cls: 'LOW', draft: false, labels: [], labelsEver: [], readyAt: '2026-12-16T11:47:00Z',
  commits: [{ message: 'x\n\nCo-Authored-By: Claude Opus <noreply@anthropic.com>', author: 'Sean' }],
  reviews: [review('Codex (ChatGPT plan)'), review('Grok')],
  checks: [{ name: 'Strix Security Review', app: 2749804, conclusion: 'success', at: AT }, ...Object.keys(FLOW).map((n) => ci(n))],
  statuses: [], signed: () => null, ...o,
});
const run = (o = {}, now = NOW) => gate.decide(base(o), now);

describe('merge-gate', () => {
  it('passes a LOW change with two family reports after the hold', () => expect(run()).toMatchObject({ pass: true, cls: 'LOW' }));

  it.each([
    ['no review', { reviews: [] }],
    ['only one family reviewed', { reviews: [review('Grok')] }],
    ['the second report is from the named author family', { reviews: [review('Claude'), review('Grok')] }],
    ['the author is hidden and only one family reports', { commits: [{ message: 'x', author: 'Sean' }], reviews: [review('Claude')] }],
    ['one trailer names both authors', { commits: [{ message: 'x\n\nAgent-Family: Claude, Codex', author: 'Sean' }] }],
    ['a PASS report was never submitted', { reviews: [review('Grok'), { ...review('Codex'), state: 'PENDING' }] }],
    ['a comment quotes a PASS', { reviews: [review('Grok'), { ...review('Codex'), body: `This verdict is wrong:\n\`\`\`md\n${review('Codex').body}\`\`\`\n` }] }],
    ['a comment opens with the quote', { reviews: [review('Grok'), { ...review('Codex'), body: `\`\`\`md\n${review('Codex').body}\`\`\`\n` }] }],
    ['a PASS also quotes another verdict', { reviews: [review('Grok'), { ...review('Codex'), body: `${review('Codex').body}\n> ${review('Qwen').body}` }] }],
    ['a PASS whose checklist is in a nested quote', { reviews: [review('Grok'), { ...review('Codex'), body: review('Codex').body.replace('\n\n', '\n\n````\n```\n') + '````\n' }] }],
    ...['<pre>', '<pre><code>', '<!--', '<details>'].map((tag) => [`a PASS whose checklist is inside ${tag}`, { reviews: [review('Grok'), { ...review('Codex'), body: review('Codex').body.replace('\n\n', `\n\n${tag}\n`) }] }] as [string, object]),
    ['a PASS whose checklist is commented out inside the table', { reviews: [review('Grok'), { ...review('Codex'), body: review('Codex').body.replace('| note |', '| note <!-- |') }] }],
    ['a PASS whose table has no checklist heading', { reviews: [review('Grok'), { ...review('Codex'), body: review('Codex').body.replace('| item |', '| example |') }] }],
    ['the target branch changed after the reviews', { retargetedAt: ['2026-12-16T11:30:00Z'] }],
    ['the target branch changed while checks and reviews were running', { retargetedAt: ['2026-12-16T10:55:00Z'] }],
    ['the target branch changed between the push and its first run', { retargetedAt: ['2026-12-16T10:49:50Z'] }],
    ['main moved on after the reviews', { behind: 1 }],
    ['GitHub does not say whether main moved on', { behind: undefined }],
    ['a signature from before the target branch changed', { cls: 'MAJOR', signed: () => '2026-12-16T10:52:00Z', retargetedAt: ['2026-12-16T10:55:00Z'] }],
    ['a heading with two reviewers', { reviews: [review('Grok'), review('Grok ### Codex')] }],
    ['a PASS whose checklist is only a quote', { reviews: [review('Grok'), { ...review('Codex'), body: review('Codex').body.replace('\n\n', '\n\n~~~\n') }] }],
    ['one family reports twice, once naming another', { reviews: [review('Grok'), review('Grok (OpenAI-compatible API)')] }],
    ['an unclear reviewer objects', { reviews: [...base().reviews, review('Some Model', 'CHANGES_REQUESTED')] }],
    ['one family reports twice', { reviews: [review('Codex'), review('OpenAI GPT')] }],
    ...([['has no checklist', (b: string) => b.split('\n')[0]], ['leaves an item out', (b: string) => b.replace(/^\| claims.*\n/m, '')], ['has an item not checked', (b: string) => b.replace('| claims | OK', '| claims | NOT_CHECKED')],
      ['has an item with no note', (b: string) => b.replace('Read the diff and checked claims.', ' ')], ['has placeholder notes', (b: string) => b.replace(/Read the diff and checked \w+\./g, 'x')],
      ['repeats one note', (b: string) => b.replace(/checked \w+\./g, 'found nothing.')]] as [string, (b: string) => string][])
      .map(([n, f]) => [`a PASS report ${n}`, { reviews: [review('Grok'), { ...review('Codex'), body: f(review('Codex').body) }] }] as [string, object]),
    ['the review is for another commit', { reviews: [review('Grok', 'PASS', 'b'.repeat(40))] }],
    ['the review was posted by someone else', { reviews: [review('Grok', 'PASS', SHA, '2026-12-16T11:00:00Z', 'stranger')] }],
    ['a reviewer did not answer', { reviews: [review('Grok', 'NOT_CHECKED')] }],
    ['a second family asked for changes', { reviews: [review('Grok'), review('Codex', 'CHANGES_REQUESTED')] }],
    ['a later review withdraws the PASS', { reviews: [review('Codex'), review('Codex', 'CHANGES_REQUESTED', SHA, '2026-12-16T11:30:00Z')] }],
    ['an unknown class', { cls: 'WHATEVER' }],
    ['Strix is missing', { strixRuns: [] }],
    ['a required job never ran', { checks: base().checks.filter((c: { name: string }) => c.name !== 'check') }],
    ['a required job was skipped', { checks: base().checks.map((c: { name: string }) => (c.name === 'check' ? { ...c, conclusion: 'skipped' } : c)) }],
    ['a required job name comes from another workflow', { checks: base().checks.map((c: { name: string }) => (c.name === 'check' ? ci('check', { workflow: '.github/workflows/fake.yml' }) : c)) }],
    ['the same required job is red for another event', { checks: [...base().checks, ci('gitleaks', { event: 'push', conclusion: 'failure' })] }],
    ['a required job ran only for another event', { checks: base().checks.map((c: { name: string }) => (c.name === 'check' ? ci('check', { event: 'workflow_dispatch' }) : c)) }],
    ...['failure', 'cancelled', 'timed_out', null].map((c) => [`an older Strix run is ${c}, though a newer one passed`, { strixRuns: [{ conclusion: 'success', at: AT }, { conclusion: c, at: AT }] }] as [string, object]),
    ['another PR used this commit', { shared: true }],
    ['the commit list is cut short', { partial: true }],
    ['another app has a failed check with the Strix name', { checks: [...base().checks, { name: 'Strix Security Review', app: 1, conclusion: 'failure' }] }],
    ['the text says PASS but the review asks for changes', { reviews: [{ ...review('Codex'), state: 'CHANGES_REQUESTED' }] }],
    ['a plain-text review asks for changes', { reviews: [review('Codex'), { ...review('Grok'), state: 'CHANGES_REQUESTED', body: 'Do not merge.' }] }],
    ['the PASS was dismissed', { reviews: [review('Codex'), { ...review('Codex', 'PASS', SHA, '2026-12-16T11:30:00Z'), state: 'DISMISSED' }] }],
    ['a check is still running', { checks: [...base().checks, { name: 'e2e', app: 15368, conclusion: null }] }],
    ['a status is red', { statuses: [{ context: 'Vercel', state: 'failure' }] }],
    ['it is a draft', { draft: true }],
    ['the hold label is on', { labels: ['hold'] }],
    ['it was once labelled private', { labelsEver: ['private'], reviews: [review('Codex'), review('Grok')] }],
  ])('blocks when %s', (_n, o) => expect(run(o).ready).toBe(false));

  it('holds for 12 minutes from the notice, and forever with no notice', () => {
    const at = '2026-12-16T12:00:00Z';
    expect(run({ readyAt: at }, NOW + 11 * 60e3)).toMatchObject({ ready: true, pass: false });
    expect(run({ readyAt: at }, NOW + 12 * 60e3).pass).toBe(true);
    expect(run({ readyAt: undefined }, NOW + 1e9).pass).toBe(false);
  });

  it('the hold starts again after a later review, check result, label or draft change, and never ends on a bad time', () => {
    const late = '2026-12-16T11:55:00Z';
    expect(run({ reviews: [review('Grok'), review('Codex'), review('Codex', 'PASS', SHA, late)] })).toMatchObject({ ready: true, pass: false });
    expect(run({ reviews: [review('Codex'), review('Grok'), review('Grok', 'PASS', SHA, late, 'stranger'), review('Grok', 'PASS', 'b'.repeat(40), late)] }).pass).toBe(true);
    expect(run({ changedAt: [late] })).toMatchObject({ ready: true, pass: false });
    expect(run({ checks: [...base().checks, ci('e2e', { at: late })] })).toMatchObject({ ready: true, pass: false });
    expect(run({ statuses: [{ context: 'Vercel', state: 'success', at: late }] })).toMatchObject({ ready: true, pass: false });
    expect(run({ strixRuns: [{ conclusion: 'success', at: AT }, { conclusion: 'success', at: late }] })).toMatchObject({ ready: true, pass: false });
    expect(run({ replacedAt: [late] })).toMatchObject({ ready: true, pass: false });
    expect(run({ changedAt: ['garbage'] }, NOW + 1e9)).toMatchObject({ ready: true, pass: false });
  });

  const pr = (number: number) => ({ number, head: { sha: SHA, repo: { id: number < 90 ? 7 : 8 } }, base: { ref: 'main', repo: { id: 7, default_branch: 'main' } } });
  const judge = (prs: number[], gather: (r: string, n: number) => unknown, shown: object = { state: 'success', description: 'old' }, ends = `base ${SHA}`, forkLabels: object[] = []) => {
    const posts: string[] = [], calls: string[][] = [];
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const bad = gate.judgeAll('o/r', { prs: prs.map((n) => ({ ...pr(n), labels: n < 90 ? [] : forkLabels })), gather, current: () => shown, ends: () => ends, post: (_r: string, _s: string, state: string) => posts.push(state), gh: (a: string[]) => calls.push(a) }, NOW);
    jest.restoreAllMocks();
    return { posts, calls, bad };
  };

  it('two open PRs on one commit: neither passes, whatever their checks say', () => {
    expect(judge([1], () => base()).posts).toEqual(['success']);
    expect(judge([1, 2], () => base()).posts).toEqual(['pending', 'pending']);
  });

  it('a target branch changed before this commit was pushed is fine', () => {
    expect(run({ retargetedAt: ['2026-12-16T10:00:00Z'] }).pass).toBe(true);
  });

  it('a fork PR on the same commit changes nothing, and alone on it is never green', () => {
    expect(judge([1, 91], () => base()).posts).toEqual(['success']);
    expect(judge([91], () => base()).posts).toEqual(['pending']);
    expect(judge([91], () => base(), { state: 'pending' }).posts).toEqual([]);
    for (const name of ['private', 'hold']) expect(judge([1, 91], () => base(), undefined, undefined, [{ name }]).posts).toEqual(['pending']);
    const stacked = { ...pr(2), base: { ref: 'dev', repo: { id: 7, default_branch: 'main' } } }, posts: string[] = [];
    const post = (_r: string, _s: string, state: string) => posts.push(state);
    gate.judgeAll('o/r', { prs: [stacked, pr(91)], current: () => ({ state: 'success' }), post }, NOW);
    gate.judgeAll('o/r', { prs: [pr(91)], current: () => { throw new Error('down'); }, post }, NOW);
    expect(posts).toEqual(['pending', 'pending']);
    const own = { head_repository: { id: 7 }, check_suite_id: 1 }, fork = { head_repository: { id: 8 }, check_suite_id: 2 }, lost = { head_repository: null, check_suite_id: 3 };
    expect(gate.ownRuns({ head: { repo: { id: 7 } } }, [own, fork, lost])).toEqual({ runs: [own], foreign: new Set([2, 3]) });
  });

  it('speaks only as its own app, and only from the default branch', () => {
    const yml = readFileSync('.github/workflows/merge-gate.yml', 'utf8');
    expect(yml).not.toMatch(/^  issue_comment|^  statuses: write|github\.token/m);
    expect(yml).toMatch(/^    environment: merge-gate$/m);
    expect(yml).toMatch(/GH_TOKEN: \$\{\{ steps\.app\.outputs\.token \}\}/);
    for (const bot of ['', '[bot]', 'github-actions[bot]'])
      expect(() => execFileSync(process.execPath, ['scripts/ci/merge-gate.cjs'], { env: { ...process.env, MERGE_GATE_BOT: bot }, stdio: 'pipe' })).toThrow(/must name the gate/);
  });

  it('a PR cannot bring its own secret-scan allowlist', () => {
    const yml = readFileSync('.github/workflows/secret-scan.yml', 'utf8');
    expect(yml).toMatch(/rm -rf \.gitleaks\.toml \.gitleaksignore[\s\S]*gitleaks" git \./);
    expect(yml).toContain('--ignore-gitleaks-allow');
    expect(yml).toContain('--min-parents=3');
    expect(yml).toContain('--log-opts="--diff-merges=remerge ${range[*]}"');
    const line = yml.match(/echo '(.+)' > \.git\/info\/attributes/)![1]!;
    const d = mkdtempSync(join(tmpdir(), 'mg-'));
    const git = (...a: string[]) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=none', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    git('init', '-q');
    writeFileSync(join(d, '.gitattributes'), 'a.txt -diff\nb.txt binary\n');
    for (const f of ['a.txt', 'b.txt', 'c.txt']) writeFileSync(join(d, f), `${f === 'c.txt' ? '\0\n' : ''}hidden-${f}\n`);
    git('add', '.'); git('commit', '-qm', 'x');
    expect(git('log', '-p')).not.toContain('+hidden-');
    writeFileSync(join(d, '.git/info/attributes'), `${line}\n`);
    expect(git('log', '-p')).toMatch(/\+hidden-a\.txt[\s\S]*\+hidden-b\.txt[\s\S]*\+hidden-c\.txt/);
  });

  it('a run that could belong to another PR counts as shared, even if that PR moved on and closed', () => {
    const p = { number: 1, created_at: '2026-12-16T09:00:00Z', closed_at: null, head: { sha: SHA, ref: 'b1', repo: { id: 7 } } };
    const w = (o = {}) => ({ event: 'pull_request', head_branch: 'b1', head_repository: { id: 7 }, created_at: '2026-12-16T10:00:00Z', ...o });
    const sib = (created_at: string, closed_at: string | null) => ({ number: 2, created_at, closed_at, head: { sha: 'b'.repeat(40) } });
    expect(gate.sharedCommit(p, [w(), w({ event: 'push', head_branch: 'x' })], [p])).toBe(false);
    expect(gate.sharedCommit(p, [w(), w({ head_branch: 'b2' })], [p])).toBe(true);
    expect(gate.sharedCommit(p, [w()], [p, sib('2026-12-16T09:30:00Z', null)])).toBe(true);
    expect(gate.sharedCommit(p, [w()], [p, sib('2026-12-16T09:30:00Z', '2026-12-16T11:00:00Z')])).toBe(true);
    // The branch name was used before by a PR that had already closed: normal reuse, not shared.
    expect(gate.sharedCommit(p, [w()], [p, sib('2026-12-15T09:30:00Z', '2026-12-15T11:00:00Z')])).toBe(false);
  });

  it('withdraws an old green when reading fails, or the head or base moved', () => {
    expect(judge([1], () => { throw new Error('down'); })).toMatchObject({ posts: ['error'], bad: 1 });
    expect(judge([1], () => base({ sha: 'b'.repeat(40) })).posts).toEqual(['error']);
    expect(judge([1], () => base(), {}, `newbase ${SHA}`).posts).toEqual(['error']);
  });

  it('posts nothing when nothing changed, red or green', () => {
    const red = () => base({ labels: ['hold'] });
    expect(judge([1], red, { state: 'pending', description: 'LOW: label hold' }).posts).toEqual([]);
    expect(judge([1], () => base(), { state: 'success', description: 'LOW: reviewed by openai, xai' }).posts).toEqual([]);
    expect(judge([1], red, {}).posts).toEqual(['pending']);
    expect(judge([1], () => { throw new Error('down'); }, {}).posts).toEqual(['error']);
  });

  it('tells the owner once when ready, and removes the notice when it stops being ready', () => {
    expect(judge([1], () => base({ readyAt: undefined })).calls[0]!.join(' ')).toContain('can merge in 12 minutes');
    expect(judge([1], () => base({ noticeId: 9 })).calls).toEqual([]);
    expect(judge([1], () => base({ noticeId: 9, labels: ['hold'] })).calls[0]).toEqual(['-X', 'DELETE', 'repos/o/r/issues/comments/9']);
  });

  it('an unsent review neither erases an objection nor stops the clock', () => {
    const unsent = { ...review('Qwen'), state: 'PENDING', at: null };
    expect(run({ reviews: [...base().reviews, unsent] }).pass).toBe(true);
    expect(run({ reviews: [...base().reviews, review('Qwen', 'CHANGES_REQUESTED'), { ...unsent, at: '2026-12-16T11:30:00Z' }] }).ready).toBe(false);
  });

  it('an objection stands until that family files a full PASS or the objection is dismissed', () => {
    const no = review('Qwen', 'CHANGES_REQUESTED'), later = review('Qwen', 'PASS', SHA, '2026-12-16T11:30:00Z');
    const ready = (...r: object[]) => run({ reviews: [...base().reviews, ...r] }).ready;
    for (const r of [{ ...later, body: later.body.split('\n')[0] }, review('Qwen', 'NOT_CHECKED', SHA, later.at), { ...later, state: 'DISMISSED' }]) expect(ready(no, r)).toBe(false);
    expect(ready(no, later)).toBe(true);
    expect(ready({ ...no, state: 'DISMISSED' })).toBe(true);
  });

  it('an edited review blocks, whatever it says now', () => {
    const v = { author: { login: 'DealAppSeo' }, commit: { oid: SHA }, state: 'COMMENTED', body: review('Qwen').body, submittedAt: AT, lastEditedAt: null };
    const ready = (o = {}) => run({ reviews: [...base().reviews, gate.toReview({ ...v, ...o })] }).ready;
    expect(ready()).toBe(true);
    expect(ready({ lastEditedAt: AT })).toBe(false);
    expect(ready({ lastEditedAt: AT, body: 'nothing to see' })).toBe(false);
  });

  it('a newer run replaces the older one; another workflow, event or job never does', () => {
    const c = (id: number, suite: number, o = {}) => ({ ...ci('check', o), id, suite });
    const old = c(1, 1, { conclusion: 'failure' });
    expect(gate.latestChecks([c(2, 2), old])).toEqual([c(2, 2)]);
    for (const other of [c(2, 2, { workflow: 'b' }), c(2, 2, { event: 'push' }), c(2, 1)]) expect(gate.latestChecks([old, other])).toHaveLength(2);
    expect(gate.splitChecks([{ ...old, at: 'late' }, c(2, 2)])).toEqual({ checks: [c(2, 2)], replacedAt: ['late'] });
    const lost = { workflow: undefined, event: undefined };
    expect(gate.latestChecks([c(1, 1, lost), c(2, 2, lost)])).toHaveLength(2);
    expect(gate.latestChecks([{ ...old, app: 9 }, { ...c(2, 2), app: 9 }])).toHaveLength(1);
  });

  it('MAJOR needs two families and the signature', () => {
    const two = { cls: 'MAJOR', reviews: [review('Codex'), review('Grok')] };
    expect(run(two).why).toEqual(['needs owner signature']);
    expect(run({ ...two, signed: () => AT }).pass).toBe(true);
    expect(run({ ...two, signed: () => '2026-12-16T11:55:00Z' })).toMatchObject({ ready: true, pass: false });
    expect(run({ ...two, reviews: [review('Codex')], signed: () => AT }).pass).toBe(false);
  });

  it('accepts only the owner key, over this exact repo, PR, commit and class', () => {
    const d = mkdtempSync(join(tmpdir(), 'mg-'));
    const key = (n: string) => { execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', 'test-only', '-C', n, '-f', join(d, n)]); return readFileSync(join(d, `${n}.pub`), 'utf8'); };
    const signers = join(d, 'signers');
    writeFileSync(signers, `owner ${key('owner')}`); key('thief');
    const ask = join(d, process.platform === 'win32' ? 'ask.cmd' : 'ask.sh');
    writeFileSync(ask, process.platform === 'win32' ? '@echo test-only\r\n' : '#!/bin/sh\necho test-only\n', { mode: 0o755 });
    const sign = (k: string, text: string) => ({ user: { login: 'DealAppSeo' }, updated_at: AT, body: 'ok\n' + execFileSync('ssh-keygen', ['-Y', 'sign', '-f', join(d, k), '-n', 'merge-gate'],
      { input: text, encoding: 'utf8', env: { ...process.env, SSH_AUTH_SOCK: '', SSH_ASKPASS: ask, SSH_ASKPASS_REQUIRE: 'force', DISPLAY: ':0' } }) });
    const text = gate.payload('o/r', 1, SHA, 'MAJOR');
    expect(gate.signedBy([sign('owner', text)], text, signers)).toBe(AT);
    expect(gate.signedBy([sign('owner', text), { ...sign('owner', text), updated_at: '2026-12-16T11:59:00Z' }, sign('owner', text)], text, signers)).toBe('2026-12-16T11:59:00Z');
    const copy = { ...sign('owner', text), user: { login: 'stranger' }, updated_at: '2026-12-16T11:59:00Z' };
    expect(gate.signedBy([copy], text, signers)).toBeNull();
    expect(gate.signedBy([sign('owner', text), copy], text, signers)).toBe(AT);
    expect(gate.signedBy([sign('thief', text)], text, signers)).toBeNull();
    expect(gate.signedBy([sign('owner', text)], gate.payload('o/r', 1, 'b'.repeat(40), 'MAJOR'), signers)).toBeNull();
    expect(gate.signedBy([sign('owner', text)], gate.payload('o/r', 2, SHA, 'MAJOR'), signers)).toBeNull();
    expect(gate.signedBy([sign('owner', text)], text, join(d, 'missing'))).toBeNull();
  });

  it('the owner key file holds exactly one key, good only for this gate', () => {
    expect(readFileSync('.github/owner_signers', 'utf8')).toMatch(/^owner namespaces="merge-gate" ssh-ed25519 [A-Za-z0-9+/=]+ owner\r?\n$/);
  });

  it('the gate, its keys and health paths are MAJOR to change', () => {
    const rules = loadRules('scripts/ci/risk-class-rules.json');
    for (const f of ['scripts/ci/merge-gate.cjs', '.github/workflows/merge-gate.yml', '.github/workflows/new.yml', '.github/owner_signers', 'app/health-records/page.tsx', 'app/healthcare/page.tsx', 'src/patients/index.ts', 'src/billings/invoice.ts', 'src/healthrecords/x.ts', 'src/patientportal/x.ts', 'src/medicalbilling/x.ts', '.gitleaks.toml', 'a/.gitleaksignore', 'docs/medical/x.md'])
      expect([f, classify([f], rules).class]).toEqual([f, 'MAJOR']);
  });
});
