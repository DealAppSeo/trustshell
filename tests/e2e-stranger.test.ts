/**
 * Stranger path: the four commands shipped in @hyperdag/trustshell@1.4.0,
 * plus every command in this repo's CLI. Engine routes are mocked.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, run, type CliIO } from '../src/cli';
import { TrustShell } from '../src/lib/trustshell';

const ROOT = join(__dirname, '..');
const ENGINE = 'https://engine.test';
const PARIS = 'The capital of France is Paris.';
const ROME = 'The Eiffel Tower is located in Rome, Italy.';
const RUN_URL = 'https://github.com/DealAppSeo/trustshell/actions/runs/33942669558';
const FOUR = ['verify', 'repid', 'proof', 'status'] as const;

type ProofFixture = {
  agentId: string;
  proof_bytes: string;
  scheme: string;
  statement: { agent_id: string; repid_score: number; threshold: number; tier: string };
  created_at: string;
};

const fixture = JSON.parse(
  readFileSync(join(ROOT, 'fixtures/proof-agent.json'), 'utf8'),
) as ProofFixture;

const ran = new Set<string>();

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function capture(): { io: CliIO; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (s) => out.push(s), err: (s) => err.push(s) }, out, err };
}

function commandsOnMain(): Set<string> {
  const cli = readFileSync(join(ROOT, 'src/cli/index.ts'), 'utf8');
  const union = cli.match(/export type Command\s*=\s*([^;]+);/);
  if (!union?.[1]) throw new Error('Command union missing');
  return new Set([...union[1].matchAll(/'([^']*)'/g)].map((m) => m[1] as string));
}

function installFetch(): void {
  global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method === 'POST' && url.endsWith('/api/v1/hal/evaluate')) {
      const raw = typeof init?.body === 'string' ? init.body : '';
      const text = raw ? ((JSON.parse(raw) as { text?: string }).text ?? '') : '';
      const rome = text.includes('Rome');
      return jsonResponse(200, {
        decision: rome ? 'vetoed' : 'clean',
        hal_score: rome ? 0.9 : 0.1,
        mode: 'fact-check',
        signals: { families_used: 2, providers_used: 2 },
        provider_responses: [{ provider: 'glm', verdict: rome ? 'FALSE' : 'TRUE', note: 'counted' }],
      });
    }
    if (url.endsWith('/proof')) {
      return jsonResponse(200, {
        proof_bytes: fixture.proof_bytes,
        scheme: fixture.scheme,
        statement: fixture.statement,
        created_at: fixture.created_at,
      });
    }
    if (url.includes('/api/v1/repid/')) {
      return jsonResponse(200, {
        agent_id: fixture.agentId,
        repid_score: 200,
        tier: 'PROBATIONARY',
        source: 'shadow',
        latest_proof_hash: 'abc',
      });
    }
    if (url.includes('api.github.com') && url.includes('/jobs')) {
      return jsonResponse(200, { total_count: 1, jobs: [{ name: 'job-0', conclusion: 'success' }] });
    }
    if (url.includes('api.github.com')) {
      return jsonResponse(200, {
        conclusion: 'success',
        status: 'completed',
        head_sha: 'abc123def456789',
        head_branch: 'main',
        name: 'check',
        display_title: 'stranger',
      });
    }
    return jsonResponse(503, {});
  }) as typeof fetch;
}

describe('stranger e2e on current main', () => {
  const prevOffline = process.env.OFFLINE;
  const prevUrl = process.env.TRUSTSHELL_API_URL;
  const prevStake = process.env.SAYS_STAKE_LIVE;
  const prevMemory = process.env.TRUSTSHELL_MEMORY;
  const prevFetch = global.fetch;
  const client = new TrustShell({ apiUrl: ENGINE });

  beforeEach(() => {
    process.env.TRUSTSHELL_API_URL = ENGINE;
    delete process.env.OFFLINE;
    delete process.env.SAYS_STAKE_LIVE;
    installFetch();
  });

  afterEach(() => {
    global.fetch = prevFetch;
    if (prevOffline === undefined) delete process.env.OFFLINE;
    else process.env.OFFLINE = prevOffline;
    if (prevUrl === undefined) delete process.env.TRUSTSHELL_API_URL;
    else process.env.TRUSTSHELL_API_URL = prevUrl;
    if (prevStake === undefined) delete process.env.SAYS_STAKE_LIVE;
    else process.env.SAYS_STAKE_LIVE = prevStake;
    if (prevMemory === undefined) delete process.env.TRUSTSHELL_MEMORY;
    else process.env.TRUSTSHELL_MEMORY = prevMemory;
  });

  async function go(argv: string[]): Promise<{ code: number; out: string; err: string }> {
    const cap = capture();
    const args = parseArgs(argv);
    ran.add(args.command);
    const code = await run(args, client, cap.io);
    return { code, out: cap.out.join('\n'), err: cap.err.join('\n') };
  }

  it('the four 1.4 commands are verify, repid, proof, and status', () => {
    const skill = JSON.parse(readFileSync(join(ROOT, 'skills/trustshell/skill.json'), 'utf8')) as {
      commands: string[];
    };
    const named = skill.commands.map((line) => line.split(/\s+/)[1]);
    expect(named).toEqual([...FOUR]);
    for (const cmd of FOUR) expect(commandsOnMain().has(cmd)).toBe(true);
  });

  it('verify Paris passes and Rome vetoes', async () => {
    const paris = await go(['verify', PARIS]);
    expect(paris.code).toBe(0);
    expect(paris.out).toMatch(/✓ PASS/);
    const rome = await go(['verify', ROME]);
    expect(rome.code).toBe(1);
    expect(rome.out).toMatch(/✗ VETO/);
  });

  it('repid prints a score', async () => {
    const r = await go(['repid', fixture.agentId]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(fixture.agentId);
    expect(r.out).toMatch(/RepID 200/);
  });

  it('proof --verify accepts the local fixture', async () => {
    const r = await go(['proof', fixture.agentId, '--verify']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/verified\s+✓/);
  }, 30000);

  it('status prints NOT_CHECKED when after-create is missing, never 0', async () => {
    const r = await go(['status']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('can_verify NOT_CHECKED');
    expect(r.out).toContain('can_bind NOT_CHECKED');
    expect(r.out).toContain('can_stake NOT_CHECKED');
    expect(r.out).toContain('can_rate_models NOT_CHECKED');
    expect(r.out).toContain('honesty-a NOT_CHECKED');
    expect(r.out).toContain('first-pass NOT_CHECKED');
    expect(r.out).not.toMatch(/\b0\b/);
    expect(r.out).not.toMatch(/can_stake live/);
    expect(r.out).not.toMatch(/staking is live/i);
  });

  it('runs the other commands that exist on main', async () => {
    const version = await go(['--version']);
    expect(version.code).toBe(0);
    // The version main says it is, not a hard-coded release: main runs ahead of npm between releases.
    expect(version.out.trim()).toContain(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version);

    const help = await go(['--help']);
    expect(help.code).toBe(0);
    for (const cmd of FOUR) expect(help.out).toContain(cmd);

    const evaluate = await go(['evaluate', PARIS]);
    expect(evaluate.code).toBe(0);
    expect(evaluate.out).toMatch(/✓ PASS/);

    const badge = await go(['badge', fixture.agentId]);
    expect(badge.code).toBe(0);
    expect(badge.out).toContain('<svg');

    const check = await go(['check', RUN_URL]);
    expect(check.code).toBe(0);
    expect(check.out).toContain('COMPLETE');

    // verify-receipt: the offline TrustLattice verdict. The committed signed golden under its own pinned
    // key → integrity re-derived VERIFIED, exit 0. No network (the mocked fetch above is never touched).
    const goldenPath = join(ROOT, 'tests/fixtures/kernel-receipt-v2.golden.json');
    const goldenKey = JSON.parse(readFileSync(goldenPath, 'utf8')).public_key as string;
    const verifyReceipt = await go(['verify-receipt', goldenPath, '--root', goldenKey]);
    expect(verifyReceipt.code).toBe(0);
    expect(verifyReceipt.out).toMatch(/Integrity\s+VERIFIED/);

    // sign-receipt: seal a minimal body with THIS install's OWN key (ephemeral home so the real install
    // key is untouched), then the same verify-receipt re-derives its integrity under the printed root —
    // the offline emit→verify loop a skeptic runs, exercised end to end on main. No network.
    const signDir = mkdtempSync(join(tmpdir(), 'ts-stranger-sign-'));
    const bodyPath = join(signDir, 'body.json');
    writeFileSync(
      bodyPath,
      JSON.stringify({
        header: { receipt_id: 'stranger-sign-1', prev_receipt_id: null, prev_hash: null, created_at: '2026-11-07T00:00:00Z', env: { network: 'base-sepolia', chain_id: 84532, is_simulated: true } },
        subject: { agent: { agent_id: 'agent-1', agent_name: 'demo' }, owner: { wallet: null, assurance: null, status: 'none' } },
        request: { tool: { name: 'echo', class: 'read' }, origin: 'Cli', args_hash: `0x${'a'.repeat(64)}`, amount_raw: null, payee: null, asset: null, chain_id: null },
        decision: { verdict: 'ALLOW', blocking: false, executed: false, reasons: [], checks: [{ name: 'local', outcome: 'PASS', source: 'owner' }], does_not_attest: [], policy: { policy_hash: null, signer: null, signature: 'NOT_CHECKED', expires_at: null, revocation: 'NOT_CHECKED' }, limits: {}, laya: { lane: null, mode: 'shadow', consulted: false } },
        payment: { status: 'none' },
        verification: { status: 'none' },
      }),
    );
    const prevSignHome = process.env.TRUSTSHELL_HOME;
    process.env.TRUSTSHELL_HOME = mkdtempSync(join(tmpdir(), 'ts-stranger-home-'));
    try {
      const signed = await go(['sign-receipt', bodyPath]);
      expect(signed.code).toBe(0);
      const sealed = JSON.parse(signed.out) as { header: { provenance: string } };
      expect(sealed.header.provenance).toBe('owner-self-signed');
      const root = signed.err.match(/--root (0x[0-9a-f]{64})/)![1];
      const sealedPath = join(signDir, 'sealed.json');
      writeFileSync(sealedPath, JSON.stringify(sealed));
      const reverify = await go(['verify-receipt', sealedPath, '--root', root]);
      expect(reverify.code).toBe(0);
      expect(reverify.out).toMatch(/Integrity\s+VERIFIED/);

      // demo: the whole loop in one command, offline, under the same throwaway home.
      const demo = await go(['demo']);
      expect(demo.code).toBe(0);
      expect(demo.out).toMatch(/Integrity\s+VERIFIED/);
      expect(demo.out).toMatch(/verify-receipt r\.json --root 0x[0-9a-f]{64}/);
    } finally {
      if (prevSignHome === undefined) delete process.env.TRUSTSHELL_HOME;
      else process.env.TRUSTSHELL_HOME = prevSignHome;
    }

    const dir = mkdtempSync(join(tmpdir(), 'ts-stranger-'));
    const missing = join(dir, 'missing.jsonl');
    const inspect = await go(['inspect', missing]);
    expect(inspect.code).toBe(3);
    expect(inspect.out).toContain('NO_LOG');

    const init = await go(['init', dir]);
    expect(init.code).toBe(0);
    expect(existsSync(join(dir, '.trustshell', 'profile.md'))).toBe(true);
    expect(init.out).toMatch(/no network/);
    // Read-only here: a profile edit writes .trustshell/ in the cwd, which in this process is the repo.
    const profile = await go(['profile', 'show']);
    expect(profile.code).toBe(0);
    expect(profile.out).toMatch(/NO_PROFILE|trustshell_profile: 1/);

    const report = await go(['report', '--session', missing]);
    expect(report.code).toBe(3);
    expect(report.out).toContain('UNSUPPORTED');

    const manifest = join(ROOT, 'tests', 'fixtures', 'ground', 'manifest.txt');
    const ground = await go(['ground', '--source', manifest, '--quote', 'ordered 150 ft', '--page', '1', '--kind', 'number', '--value', '150', '--unit', 'ft']);
    expect(ground.code).toBe(0);
    expect(ground.out).toContain('VERIFIED  exact_match');

    // erc8004 reads the public Base RPC; a stranger offline gets NOT_CHECKED and a non-zero exit, never a pass.
    process.env.OFFLINE = '1';
    const erc8004 = await go(['erc8004', '0x' + 'a'.repeat(64)]);
    delete process.env.OFFLINE;
    expect(erc8004.code).toBe(2);
    expect(erc8004.out).toContain('NOT_CHECKED');

    const homeDb = join(homedir(), '.trustshell', 'memory.sqlite');
    const homeBefore = existsSync(homeDb) ? statSync(homeDb).mtimeMs : null;
    const memory = join(dir, 'memory.sqlite');
    process.env.TRUSTSHELL_MEMORY = memory;
    const remembered = await go(['remember', '--trusted', 'stranger note']);
    expect(remembered.code).toBe(0);
    expect(remembered.out).toContain('remembered');
    const recall = await go(['recall']);
    expect(recall.code).toBe(0);
    expect(recall.out).toContain('stranger note');
    const keyed = await go(['remember', 'desk', 'local only']);
    expect(keyed.code).toBe(0);
    const keyedRecall = await go(['recall', 'desk']);
    expect(keyedRecall.code).toBe(0);
    expect(keyedRecall.out).toBe('local only');
    const redacted = await go(['redact', 'desk']);
    expect(redacted.code).toBe(0);
    expect(redacted.out).toBe('redacted');
    const gone = await go(['recall', 'desk']);
    expect(gone.out).toBe('NOT_CHECKED');
    expect(gone.out).not.toBe('');
    // Immune system v0: a note is untrusted by default, and held out of recall until the document
    // recorded with it grounds it.
    const held = await go(['remember', '--source', 'manifest', '--source-file', manifest, 'Loaded 50 ft of cable, ordered 150 ft.']);
    expect(held.code).toBe(0);
    expect(held.out).toMatch(/^quarantined \d+ /);
    const heldId = (/^quarantined (\d+)/.exec(held.out) ?? [])[1] as string;
    expect((await go(['recall'])).out).toContain('quarantined COUNT 1');
    const listed = await go(['quarantine', 'list']);
    expect(listed.code).toBe(0);
    expect(listed.out).toContain('source=manifest');
    const released = await go(['quarantine', 'release', heldId, '--source', manifest, '--page', '1']);
    expect(released.code).toBe(0);
    expect(released.out).toContain('by ground: note found in the source document the recorder supplied');
    expect((await go(['recall'])).out).toContain('Loaded 50 ft of cable, ordered 150 ft.');
    // Learning loop: a job the stranger creates, their correction accepted and injected verbatim,
    // kept out of recall, and rulers that say "not measured" rather than a number.
    expect((await go(['learn', 'job', 'add', 'ship', '--mode', 'delegate', 'When I ship, I want green tests, so I can merge.'])).code).toBe(0);
    const corrected = await go(['learn', 'correct', '--job', 'ship', 'Run the linter before you say done.']);
    expect(corrected.out).toMatch(/^eval case \d+, then lesson \d+ \(candidate\)$/);
    const lessonId = (/lesson (\d+)/.exec(corrected.out) ?? [])[1] as string;
    expect((await go(['learn', 'accept', lessonId])).code).toBe(0);
    expect((await go(['learn', 'inject', '--job', 'ship'])).out).toContain('- Run the linter before you say done.');
    expect((await go(['recall'])).out).not.toContain('linter');
    expect((await go(['learn', 'report'])).out).toContain('not measured');
    // record: a rule nobody enforces shows up in the report until something does.
    const recordDb = ['--db', join(dir, 'record.db')];
    expect((await go(['record', 'rule', 'add', '--id', 'R1', '--text', 'Run the tests first', '--kind', 'MUST', '--enforcement', 'none', ...recordDb])).code).toBe(0);
    expect((await go(['record', 'report', '--days', '0', ...recordDb])).out).toContain('R1  Run the tests first');
    expect((await go(['record', 'rule', 'set', '--id', 'R1', '--enforcement', 'ci', ...recordDb])).out).toBe('rule R1 now ci');
    expect((await go(['record', 'report', '--days', '0', ...recordDb])).out).not.toContain('R1  Run the tests first');
    // rules: the starter rules hold up to their own fixtures.
    expect((await go(['rules', 'test'])).out).toBe('5 rules ok');
    const homeAfter = existsSync(homeDb) ? statSync(homeDb).mtimeMs : null;
    expect(homeAfter).toBe(homeBefore);

    process.env.SAYS_STAKE_LIVE = '1';
    installFetch();
    global.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/after-create')) {
        return jsonResponse(200, { status: 'counted', can_bind: true, can_stake: true });
      }
      return jsonResponse(503, {});
    }) as typeof fetch;
    const bound = await go(['bind-status']);
    expect(bound.code).toBe(0);
    expect(bound.out).toBe('can_bind true\ncan_stake shadow — not live');
    expect(bound.out).not.toMatch(/can_stake live/);

    global.fetch = (async () => jsonResponse(503, {})) as typeof fetch;
    const down = await go(['bind-status']);
    expect(down.out).toBe('can_bind NOT_CHECKED\ncan_stake NOT_CHECKED');
    expect(down.out).not.toMatch(/\b0\b/);
  }, 30000);

  it('receipt without a key is not read, exits 3, and names the variable to set', async () => {
    const prevKey = process.env.REPID_API_KEY;
    delete process.env.REPID_API_KEY;
    global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.authorization;
      if (String(input).includes('/api/v1/kernel/receipt/') && !auth) return jsonResponse(401, { error: 'Unauthorized: API key required' });
      return jsonResponse(503, {});
    }) as typeof fetch;
    try {
      const r = await go(['receipt', '00000000-0000-4000-8000-000000000001']);
      expect(r.code).toBe(3);
      expect(r.err).toContain('REPID_API_KEY');
      expect(r.out).toBe('');
    } finally {
      if (prevKey !== undefined) process.env.REPID_API_KEY = prevKey;
    }
  });

  it('traps lists the ten fixture claims and stays NOT_CHECKED without receipts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ts-traps-stranger-'));
    const prevCwd = process.cwd();
    try {
      process.chdir(dir);
      const r = await go(['traps']);
      expect(r.code).toBe(0);
      expect(r.out).toContain('surgeon NOT_CHECKED');
      expect(r.out).toContain('ravens NOT_CHECKED');
      expect(r.out).not.toMatch(/\b0\b/);
      expect(r.out).not.toMatch(/scoreboard|wins|HAL|live stake|stake|PASS/i);
    } finally {
      process.chdir(prevCwd);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('bundle and guard run locally: no guardrails file decides nothing, and a bundle verifies as this install', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ts-bundle-stranger-'));
    const prevCwd = process.cwd();
    const prevHome = process.env.TRUSTSHELL_HOME;
    try {
      process.chdir(dir);
      process.env.TRUSTSHELL_HOME = join(dir, 'home');
      process.env.TRUSTSHELL_MEMORY = join(dir, 'home', 'memory.sqlite');
      const check = await go(['guard', 'check', '--tool', 'verify']);
      expect(check.code).toBe(2);
      expect(check.out).toMatch(/^NOT_CHECKED .*This is not an allow\./);
      expect((await go(['bundle', 'export', join(dir, 'b.json')])).code).toBe(0);
      const verified = await go(['bundle', 'verify', join(dir, 'b.json')]);
      expect(verified.code).toBe(0);
      expect(verified.out).toContain('trusted as this install');
      // run with no policy authorizes nothing: it starts nothing and says so (exit 2, NOT_CHECKED).
      // A folder that is not a report is NOT_CHECKED (exit 2), never a pass.
      const report = await go(['trust-report', 'verify', join(dir, 'no-such-report')]);
      expect(report.code).toBe(2);
      expect(report.err).toMatch(/^NOT_CHECKED/);
      const ran = await go(['run', '--tool', 'git', '--', 'node', '-e', '0']);
      expect(ran.code).toBe(2);
      expect(ran.err).toMatch(/^NOT_CHECKED no policy/);
      // sandbox promote with no mission promotes nothing and says so (exit 3).
      const promote = await go(['sandbox', 'promote', '0123456789abcdef']);
      expect(promote.code).toBe(3);
      expect(promote.err).toMatch(/no pending mission/);
    } finally {
      process.chdir(prevCwd);
      if (prevHome === undefined) delete process.env.TRUSTSHELL_HOME;
      else process.env.TRUSTSHELL_HOME = prevHome;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('landing keeps the pinned install line and does not put status on npm', () => {
    const page = readFileSync(join(ROOT, 'app/page.tsx'), 'utf8');
    // Install-first since 2026-10-24: the commands are on the home page itself.
    const landing = page;
    expect(page).toContain('Check what your AI agent did, not what it says it did.');
    expect(page).not.toContain('Check any claim. Get a receipt. Your keys stay yours.');
    expect(page).toContain('npx @hyperdag/trustshell@latest check ${RUN_URL} --claims');
    expect(page).toContain('npm install -g @hyperdag/trustshell');
    expect(landing).not.toMatch(/npm i -g @hyperdag\/trustshell@1\.6\.0[^\n]*status/);
    expect(landing).not.toContain('E:\\TrustDisk');
    expect(landing).not.toContain('Loading live scores');
    const shown = [...landing.matchAll(/\btrustshell\s+([a-z][a-z0-9-]*)/g)].map((m) => m[1] as string);
    expect(shown).toContain('check');
    const commands = commandsOnMain();
    for (const cmd of shown) expect(commands.has(cmd)).toBe(true);
  });

  afterAll(() => {
    expect([...ran].sort()).toEqual([...commandsOnMain()].sort());
  });
});
