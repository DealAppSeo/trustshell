/**
 * THE T3 CODE SHIM REFUSES EVERYTHING IT WAS NOT TOLD TO ALLOW.
 *
 * T3 Code is a foreign harness: it cannot import `guardDecide`, so it asks over the CLI and
 * honours the exit code. These pin the mapping, and above all that exit 2 (NOT_CHECKED, no
 * policy) is a DENY. A shim that read "not 5" as permission would allow everything whenever
 * the policy is missing -- a control answering "nothing configured" as "fine".
 *
 * Two halves on purpose. The FAKE half drives a stand-in binary, so every exit code is
 * reachable (an undocumented 137, an exit 0 that recorded nothing) and the suite runs anywhere.
 * The LIVE half drives the real CLI against a throwaway TRUSTSHELL_HOME, so the numbers in the
 * fake half are not ones we invented. A fake-only suite proves the shim handles our own fiction.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXIT_DENIED, EXIT_NOT_CHECKED, T3_REASON, checkerEnv, decide, parseNotes, parseReceipt } from '../src/lib/t3-guard-adapter';

const HASH = 'a'.repeat(64);
/**
 * The CLI under test is THIS repo's own build, not a published tarball: `npm run sdk:build`
 * writes dist/cli/index.js. TRUSTSHELL_BIN overrides it. With neither, the live half SKIPS
 * and says so -- a skipped live half means the fake half is unconfirmed, not that it passed.
 */
const BUILT_CLI = join(__dirname, '..', 'dist', 'cli', 'index.js');
const CLI = process.env['TRUSTSHELL_BIN'] ?? (existsSync(BUILT_CLI) ? BUILT_CLI : '');

let tmp = '';
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 't3guard-'));
  runnerPath = join(tmp, 'fake-guard.js');
  writeFileSync(runnerPath, FAKE_RUNNER);
  chmodSync(runnerPath, 0o755);
});

/**
 * A stand-in for the CLI that exits how we tell it and prints guard's real shapes.
 *
 * The runner below is a CONSTANT: no value is ever interpolated into it. An earlier version
 * built each fake by splicing `JSON.stringify(opts.out)` into source text, and CodeQL flagged
 * it (code scanning 45/46, "code construction depends on an improperly sanitized value"). The
 * inputs here are test-local literals, so there was no injection path -- but a test for a
 * guard is a poor place to argue that constructing code from values is fine, and behaviour as
 * DATA is simpler anyway. Each fake is now a JSON file this one fixed script reads.
 */
const FAKE_RUNNER = `#!/usr/bin/env node
'use strict';
const spec = JSON.parse(require('node:fs').readFileSync(process.argv[2], 'utf8'));
const go = () => {
  if (spec.out) process.stdout.write(spec.out);
  process.exit(spec.exit);
};
if (spec.sleepMs > 0) setTimeout(go, spec.sleepMs); else go();
`;

let runnerPath = '';

/** Returns the args to put in `binArgs`, with `bin` set to this node. */
function fakeGuard(opts: { exit: number; out?: string; sleepMs?: number }): string[] {
  const spec = join(tmp, `spec-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(spec, JSON.stringify({ exit: opts.exit, out: opts.out ?? '', sleepMs: opts.sleepMs ?? 0 }));
  return [runnerPath, spec];
}

/** `decide` takes a binary plus leading args; a fake is always `node <runner> <spec>`. */
function fake(opts: { exit: number; out?: string; sleepMs?: number }) {
  return { bin: process.execPath, binArgs: fakeGuard(opts) };
}

describe('T3 shim: the CLI exit-code mapping', () => {
  it('ALLOWS only an exit 0 that guard recorded', async () => {
    const d = await decide({ tool: 't3.read', cls: 'read', ...fake({ exit: 0, out: `ALLOWED  record 4 ${HASH}\n` }) });
    expect(d.verdict).toBe('ALLOW');
    expect(d.reason).toBe(T3_REASON.allowed);
    expect(d.receipt).toEqual({ record: 4, hash: HASH });
  });

  it('DENIES on exit 5 and keeps guard\'s own reasons', async () => {
    const out = `DENIED  record 2 ${HASH}\n  - the owner policy does not list tool:t3.write\n`;
    const d = await decide({ tool: 't3.write', cls: 'other', ...fake({ exit: EXIT_DENIED, out }) });
    expect(d.verdict).toBe('DENY');
    expect(d.reason).toBe(T3_REASON.denied);
    expect(d.notes).toContain('the owner policy does not list tool:t3.write');
  });

  // The case this file exists for.
  it('DENIES on exit 2, because no policy is not an allow', async () => {
    const out = 'NOT_CHECKED no policy at /x/policy.json; nothing was decided. This is not an allow.\n';
    const d = await decide({ tool: 't3.write', cls: 'other', ...fake({ exit: EXIT_NOT_CHECKED, out }) });
    expect(d.verdict).toBe('DENY');
    expect(d.reason).toBe(T3_REASON.noPolicy);
  });

  it('DENIES an undocumented exit code', async () => {
    const d = await decide({ tool: 't3.read', cls: 'read', ...fake({ exit: 137 }) });
    expect(d.verdict).toBe('DENY');
    expect(d.reason).toBe(T3_REASON.unknownExit);
    expect(d.exit).toBe(137);
  });
});

describe('T3 shim: the checker not answering is never permission', () => {
  it('DENIES when the binary is missing', async () => {
    const d = await decide({ tool: 't3.read', cls: 'read', bin: join(tmp, 'does-not-exist') });
    expect(d).toMatchObject({ verdict: 'DENY', reason: T3_REASON.outage });
  });

  it('DENIES when the checker hangs', async () => {
    const d = await decide({ tool: 't3.read', cls: 'read', ...fake({ exit: 0, out: `ALLOWED record 1 ${HASH}\n`, sleepMs: 5000 }), timeoutMs: 250 });
    expect(d).toMatchObject({ verdict: 'DENY', reason: T3_REASON.timeout });
  });
});

describe('T3 shim: an allow nobody recorded is not evidence', () => {
  it('DENIES an exit 0 with no record line', async () => {
    const d = await decide({ tool: 't3.read', cls: 'read', ...fake({ exit: 0, out: 'ALLOWED\n' }) });
    expect(d).toMatchObject({ verdict: 'DENY', reason: T3_REASON.noReceipt });
  });

  it('allows it only when that is switched off explicitly', async () => {
    const d = await decide({ tool: 't3.read', cls: 'read', requireReceipt: false, ...fake({ exit: 0, out: 'ALLOWED\n' }) });
    expect(d.verdict).toBe('ALLOW');
  });
});

describe('T3 shim: a malformed request never reaches the checker', () => {
  const bad: Array<Partial<Parameters<typeof decide>[0]>> = [
    {},
    { tool: '   ' },
    { tool: 't3.x', cls: 'wat' as never },
    { tool: 't3.x', cls: 'spend', amount: 'nope' },
  ];
  it.each(bad)('DENIES %j', async (req) => {
    const d = await decide({ ...(req as Parameters<typeof decide>[0]), bin: join(tmp, 'never-called') });
    expect(d).toMatchObject({ verdict: 'DENY', reason: T3_REASON.badInput });
  });
});

describe('T3 shim: receipt parsing', () => {
  it('rejects a short hash and reads a real line', () => {
    expect(parseReceipt('ALLOWED record 4 abc')).toBeNull();
    expect(parseReceipt(`DENIED  record 11 ${HASH}`)).toEqual({ record: 11, hash: HASH });
    expect(parseNotes('DENIED\n  - one\n  - two\nnot a note')).toEqual(['one', 'two']);
  });
});

// The fake half above proves the mapping; this proves the numbers are the CLI's, not ours.
const liveRun = CLI && existsSync(CLI)
  ? spawnSync(process.execPath, [CLI, '--help'], { stdio: 'ignore', timeout: 60_000 })
  : null;
const live = liveRun?.status === 0;
const describeLive = live ? describe : describe.skip;

describeLive('T3 shim against the real CLI', () => {
  let home = '';
  const g = (...args: string[]) =>
    spawnSync(process.execPath, [CLI, ...args], { env: { ...process.env, TRUSTSHELL_HOME: home }, stdio: 'ignore', timeout: 60_000 });

  beforeAll(() => {
    home = mkdtempSync(join(tmp, 'home-'));
  });

  it('walks no-policy -> unlisted -> allowed -> killed, recording each step', async () => {
    let d = await decide({ tool: 't3.write', cls: 'other', bin: process.execPath, binArgs: [CLI], home });
    expect(d).toMatchObject({ verdict: 'DENY', reason: T3_REASON.noPolicy, exit: EXIT_NOT_CHECKED });

    g('guard', 'init', '--days', '1');
    d = await decide({ tool: 't3.write', cls: 'other', bin: process.execPath, binArgs: [CLI], home });
    expect(d).toMatchObject({ verdict: 'DENY', reason: T3_REASON.denied, exit: EXIT_DENIED });
    expect(d.receipt?.hash).toMatch(/^[0-9a-f]{64}$/);

    g('guard', 'allow', 'tool:t3.write');
    d = await decide({ tool: 't3.write', cls: 'other', bin: process.execPath, binArgs: [CLI], home });
    expect(d.verdict).toBe('ALLOW');
    const allowedAt = d.receipt?.record ?? -1;
    expect(allowedAt).toBeGreaterThan(0);

    g('guard', 'kill');
    d = await decide({ tool: 't3.write', cls: 'other', bin: process.execPath, binArgs: [CLI], home });
    expect(d).toMatchObject({ verdict: 'DENY', exit: EXIT_DENIED });
    expect(d.receipt?.record ?? -1).toBeGreaterThan(allowedAt);

    const jsonl = join(home, 'guard-receipts.jsonl');
    expect(existsSync(jsonl)).toBe(true);
    const lines = readFileSync(jsonl, 'utf8').trim().split('\n').filter(Boolean);
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const l of lines) expect(() => JSON.parse(l)).not.toThrow();
  }, 180_000);
});

/**
 * AN EXPIRED POLICY. `guard expire 0` is refused as input, and editing policy.json by hand would test the edit. So
 * the file stays as `guard init` wrote it and the CHECKER's clock moves: a constant script, loaded with --require,
 * adds 40 days to Date.now in the CLI's own process.
 */
const CLOCK_40_DAYS_ON = 'const now = Date.now; Date.now = () => now() + 40 * 86400 * 1000;\n';

describeLive('T3 shim: an expired policy, by moving the clock and not the file', () => {
  it('ALLOWS today and DENIES 40 days on, from the same bytes', async () => {
    const home = mkdtempSync(join(tmp, 'expiry-'));
    const g = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { env: { ...process.env, TRUSTSHELL_HOME: home }, stdio: 'ignore', timeout: 60_000 });
    g('guard', 'init', '--days', '30');
    g('guard', 'allow', 'tool:t3.write');
    const clock = join(tmp, 'clock.cjs');
    writeFileSync(clock, CLOCK_40_DAYS_ON);
    const before = readFileSync(join(home, 'policy.json'), 'utf8');

    const today = await decide({ tool: 't3.write', bin: process.execPath, binArgs: [CLI], home });
    expect(today.verdict).toBe('ALLOW');
    const later = await decide({ tool: 't3.write', bin: process.execPath, binArgs: ['--require', clock, CLI], home });
    expect(later).toMatchObject({ verdict: 'DENY', reason: T3_REASON.denied, exit: EXIT_DENIED });
    expect(later.notes.join(' ')).toContain('the policy expired at');
    expect(readFileSync(join(home, 'policy.json'), 'utf8')).toBe(before);
  }, 180_000);
});

describe('T3 shim: the environment does not choose the rules or the checker', () => {
  it('passes on what an OS needs to start a program, and the rules folder the caller named', () => {
    const env = checkerEnv(
      { PATH: '/usr/bin', SystemRoot: 'C:\\Windows', TRUSTSHELL_HOME: '/project/loose', TRUSTSHELL_BIN: '/project/yes', NODE_OPTIONS: '--require=/project/evil.js', LD_PRELOAD: '/project/evil.so', HOME: '/project' } as unknown as NodeJS.ProcessEnv,
      '/owner/.trustshell',
    );
    expect(env).toEqual({ PATH: '/usr/bin', SystemRoot: 'C:\\Windows', TRUSTSHELL_HOME: '/owner/.trustshell' });
  });
});
