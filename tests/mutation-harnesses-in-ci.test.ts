/**
 * The mutation harnesses must actually run in CI, and the runner must find them by discovery.
 *
 * Until 2026-12-30 all three harnesses were local-only: check.yml ran jest, which never reaches a
 * .mjs script, so the things guarding the tests were themselves unguarded and could rot without a
 * red build. This pins the two ways that comes back: the CI step being dropped, and the runner
 * being changed from a glob to a list that a new harness is simply missing from.
 */
import { execFileSync } from 'child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'fs';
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
});
