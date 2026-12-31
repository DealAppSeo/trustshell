/**
 * The mutation harnesses must actually run in CI, and the runner must find them by discovery.
 *
 * Until 2026-12-30 all three harnesses were local-only: check.yml ran jest, which never reaches a
 * .mjs script, so the things guarding the tests were themselves unguarded and could rot without a
 * red build. This pins the two ways that comes back: the CI step being dropped, and the runner
 * being changed from a glob to a list that a new harness is simply missing from.
 */
import { execFileSync } from 'child_process';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const ROOT = join(__dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const RUNNER = 'scripts/run-mutation-harnesses.mjs';

describe('the mutation harnesses run in CI', () => {
  it('check.yml runs them, so they cannot rot unnoticed', () => {
    const yml = read('.github/workflows/check.yml');
    expect(yml).toMatch(/npm run test:mutations/);
    // and the script it names actually points at the runner
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['test:mutations']).toContain(RUNNER);
  });

  it('runs them by discovery, never by a list that a new harness can be missing from', () => {
    const src = read(RUNNER);
    expect(src).toMatch(/readdirSync/);
    // naming any harness in the runner would be the list this exists to prevent
    for (const f of readdirSync(join(ROOT, 'tests')).filter((n) => /^mutation-.*\.mjs$/.test(n))) {
      expect(src).not.toContain(f);
    }
  });

  it('finds every harness that exists today', () => {
    const onDisk = readdirSync(join(ROOT, 'tests')).filter((n) => /^mutation-.*\.mjs$/.test(n));
    expect(onDisk.length).toBeGreaterThan(0);
    const out = execFileSync('node', [join(ROOT, RUNNER), '--list'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')[0] ?? '';
    expect(out).toContain(`${onDisk.length} mutation harness(es) found`);
  });

  it('FAILS when it finds none, rather than passing quietly', () => {
    // A rename or a moved directory would otherwise disable the whole gate at exit 0.
    const dir = mkdtempSync(join(tmpdir(), 'mut-none-'));
    mkdirSync(join(dir, 'tests'));
    writeFileSync(join(dir, 'tests', 'not-a-harness.mjs'), '// deliberately does not match\n');
    let status = 0;
    let out = '';
    try {
      execFileSync('node', [join(ROOT, RUNNER)], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
    } catch (e) {
      const err = e as { status?: number; stderr?: string; stdout?: string };
      status = err.status ?? -1;
      out = `${err.stdout ?? ''}${err.stderr ?? ''}`;
    }
    expect(status).not.toBe(0);
    expect(out).toMatch(/no mutation harness matched/);
    expect(out).toMatch(/FAILURE, not a pass/);
  });
  // A FAILING git IS NOT A CLEAN TREE -- a matched pair, because the control is what makes the
  // mutation mean anything. Grok found (on #826, labelled low) that the tree guard read
  // `r.stdout ?? ''` and ignored git's exit status, so when git could not run BOTH snapshots came
  // back empty, nothing was ever newly dirty, and the guard stopped guarding while the runner
  // still printed VERIFIED. These two tests fail if that ever comes back.
  const runIn = (dir: string, extraEnv: Record<string, string> = {}) => {
    let status = 0;
    let out = '';
    try {
      out = execFileSync('node', [join(ROOT, RUNNER)], {
        cwd: dir,
        encoding: 'utf8',
        stdio: 'pipe',
        env: { ...process.env, ...extraEnv },
      });
    } catch (e) {
      const err = e as { status?: number; stderr?: string; stdout?: string };
      status = err.status ?? -1;
      out = `${err.stdout ?? ''}${err.stderr ?? ''}`;
    }
    return { status, out };
  };

  /** A real git repo holding one trivial harness that passes, so only the git leg is under test. */
  const repoWithOneHarness = (tag: string) => {
    const dir = mkdtempSync(join(tmpdir(), tag));
    mkdirSync(join(dir, 'tests'));
    writeFileSync(join(dir, 'tests', 'mutation-probe.mjs'), 'console.log("VERIFIED: probe");\n');
    execFileSync('git', ['init', '-q'], { cwd: dir, stdio: 'pipe' });
    return dir;
  };

  it('CONTROL: with a working git, one passing harness is VERIFIED', () => {
    const { status, out } = runIn(repoWithOneHarness('mut-git-ok-'));
    expect(status).toBe(0);
    expect(out).toMatch(/VERIFIED: 1 mutation harness/);
  });

  it('MUTATION: a git that cannot read the tree is NOT CHECKED, never VERIFIED', () => {
    const dir = repoWithOneHarness('mut-git-bad-');
    // shadow git with a stub that fails, leaving node itself resolvable from the real PATH
    const bin = join(dir, 'fakebin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'git'), '#!/bin/sh\nexit 1\n');
    chmodSync(join(bin, 'git'), 0o755);

    const { status, out } = runIn(dir, { PATH: `${bin}:${process.env['PATH'] ?? ''}` });
    expect(status).not.toBe(0);
    expect(out).toMatch(/NOT CHECKED/);
    expect(out).toMatch(/must not report VERIFIED/);
    // the whole point: it must NOT have claimed the harnesses passed
    expect(out).not.toMatch(/VERIFIED: 1 mutation harness/);
  });
});
