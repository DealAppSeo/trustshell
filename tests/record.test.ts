import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runRecord } from '../src/cli/record';

let dir: string;
let db: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'record-')); db = join(dir, 'record.db'); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function rec(...argv: string[]): { code: number; out: string; err: string } {
  let out = '';
  let err = '';
  const code = runRecord([...argv, '--db', db], { out: (s) => { out += `${s}\n`; }, err: (s) => { err += `${s}\n`; } });
  return { code, out, err };
}
const j = (...argv: string[]) => JSON.parse(rec(...argv, '--json').out);

// The inventory line format: rule/enforced_now/enforcer_ref/target/target_detail/duplicates.
const sample = (id: string, enforced: string, extra = '') =>
  JSON.stringify({
    id, source: 'E:\\dev\\living-docs\\CLAUDE_RULES.md:83', rule: `Land only on one head SHA ${extra}`.trim(), kind: 'MUST',
    enforced_now: enforced, enforcer_ref: '', target: 'cli', target_detail: 'a wrapper around the host CLI', duplicates: [],
  });

test('init twice is fine', () => {
  expect(rec('init').code).toBe(0);
  expect(rec('init').code).toBe(0);
});

test('import maps the sample format, rejects a malformed line, and is idempotent', () => {
  const f = join(dir, 'r.jsonl');
  writeFileSync(f, [sample('R038', 'none'), sample('R039', 'hook:guard.js', 'x'), '{not json'].join('\n'));
  const r = j('rule', 'import', f);
  expect([r.inserted, r.updated, r.rejected.length]).toEqual([2, 0, 1]);
  expect(r.rejected[0].line).toBe(3);
  const again = j('rule', 'import', f);
  expect([again.inserted, again.updated]).toEqual([0, 2]);
});

test('report lists the unenforced MUST rule; rule set to hook removes it and sets promoted_at', () => {
  const f = join(dir, 'r.jsonl');
  writeFileSync(f, [sample('R038', 'none'), sample('R039', 'hook:guard.js', 'x')].join('\n'));
  rec('rule', 'import', f);
  const before = j('report', '--days', '0');
  expect(before.unenforced_older_than_days.map((x: { id: string }) => x.id)).toEqual(['R038']);
  expect(before.unenforced_total).toBe(1);
  const set = j('rule', 'set', '--id', 'R038', '--enforcement', 'hook', '--enforcer-ref', 'guard.js');
  expect(set.promoted_at).toEqual(expect.any(String));
  const after = j('report', '--days', '0');
  expect(after.unenforced_older_than_days).toEqual([]);
  expect(after.unenforced_total).toBe(0);
});

test('zod refuses a bad kind with exit 2', () => {
  const r = rec('rule', 'add', '--id', 'X1', '--text', 'a rule', '--kind', 'MAYBE', '--enforcement', 'none');
  expect(r.code).toBe(2);
  expect(r.err).toMatch(/kind/);
});

test('a secret-shaped text is refused, named by field, never echoed', () => {
  const secret = ['sk', 'live', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('_');
  const r = rec('note', '--kind', 'failure', '--text', `leaked ${secret}`);
  expect(r.code).toBe(2);
  expect(r.err).toMatch(/"text"/);
  expect(r.err).not.toContain(secret);
});

test('outcome without --ruler is refused; with it, report shows the latest with its ruler', () => {
  expect(rec('outcome', 'add', '--metric', 'f1', '--value', '0.8').code).toBe(2);
  expect(rec('outcome', 'add', '--metric', 'f1', '--value', '0.8', '--ruler', 'corpus v1').code).toBe(0);
  expect(j('report').latest_outcomes[0]).toMatchObject({ metric: 'f1', value: 0.8, ruler: 'corpus v1' });
});

test('notes and observation import feed the 7-day report', () => {
  const f = join(dir, 'o.jsonl');
  writeFileSync(f, [`{"ts":"${new Date().toISOString()}","kind":"denial","text":"blocked","rule_id":"R1"}`, '{"kind":"nope","text":"x"}'].join('\n'));
  const r = j('import-observations', f);
  expect([r.inserted, r.rejected.length]).toEqual([1, 1]);
  rec('note', '--kind', 'failure', '--text', 'oops', '--rule', 'R1');
  expect(j('report').top_rules_7d[0]).toEqual({ rule_id: 'R1', n: 2 });
});
