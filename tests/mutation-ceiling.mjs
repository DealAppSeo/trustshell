/**
 * A negative control that cannot lie about itself.
 *
 * Why this exists: on #819 I ran a negative control twice by hand and it was VACUOUS both times.
 * String.replace no-ops silently when it does not match, so the "defect reintroduced" step changed
 * nothing, the suite ran against the FIXED code, and passing read as proof the test bites. Codex
 * asked for mutation tests that assert the intended defect was actually introduced. That assertion
 * is the whole point: a mutation harness without it is the same trap one level up.
 *
 * Each mutation must: apply (file content provably changed), make the named test FAIL, and restore
 * (file content provably back). Any of those not happening is itself a failure.
 *
 * AND IT FELL INTO ITS OWN TRAP ANYWAY, which the paragraph above should have caught [FIXED
 * 2026-12-30, found by Codex on #820 in this file's sibling]. The verdict was
 * `const caught = r.status !== 0`, and a non-zero exit is also what a jest config error gives, or a
 * missing binary (status null), or any crash before a test body runs. So a broken invocation would
 * have printed CAUGHT for every mutation and VERIFIED at the end -- this harness asserting that a
 * test bites without ever having run it. "Make the named test FAIL" was the stated requirement; what
 * was implemented was "exit non-zero", and those are not the same claim.
 *
 * A run must now prove it RAN: jest's own `Tests:` summary line is that proof, and the counts in it
 * say whether anything failed. No summary is NOT_RUN -- a harness failure, never a catch. A baseline
 * run on unmutated code must pass first, because otherwise no result below means anything.
 *
 * Run: node tests/mutation-ceiling.mjs
 * Exit 0 = every mutation was applied and every one was caught. Exit 1 = a test does not bite.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const TARGET = 'lib/paid-consent.ts';
const SPEC = 'tests/ceiling-usd.test.ts';

const MUTATIONS = [
  {
    name: 'round DOWN with toFixed(2) — the original understating defect',
    from: '  const cents = maxUsd * 100;\n  const nearest = Math.round(cents);\n  const useCents = Math.abs(cents - nearest) < 1e-9 ? nearest : Math.ceil(cents);\n  return (useCents / 100).toFixed(2);',
    to: '  return maxUsd.toFixed(2);',
  },
  {
    name: 'ceil without the whole-cent snap — the float-error defect',
    from: '  const nearest = Math.round(cents);\n  const useCents = Math.abs(cents - nearest) < 1e-9 ? nearest : Math.ceil(cents);',
    to: '  const useCents = Math.ceil(cents);',
  },
];

const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);

function runSpec() {
  const r = spawnSync('npx', ['jest', '--config', 'jest.config.js', SPEC], { encoding: 'utf8' });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const summary = out.match(/^Tests:\s+(.*)$/m);
  return {
    status: r.status,
    ran: Boolean(summary),
    failed: /\d+ failed/.test(summary?.[1] ?? ''),
    tail: out.trim().split('\n').slice(-3).join(' | '),
  };
}
const original = readFileSync(TARGET, 'utf8');
const originalSha = sha(original);
const fails = [];

const baseline = runSpec();
if (!baseline.ran || baseline.status !== 0 || baseline.failed) {
  console.error(`FAILED: ${SPEC} does not pass on UNMUTATED code, so no mutation result below would`);
  console.error('        mean anything. Fix the spec first.');
  console.error(`        ran=${baseline.ran} status=${baseline.status} failed=${baseline.failed}`);
  console.error(`        ${baseline.tail}`);
  process.exit(1);
}
console.log('  BASELINE passed unmutated — every CAUGHT below is attributable to its mutation.');

for (const m of MUTATIONS) {
  // 1. APPLY, and prove it applied. This is the assertion the hand-run control lacked.
  const occurrences = original.split(m.from).length - 1;
  if (occurrences !== 1) {
    fails.push(`${m.name}: anchor matched ${occurrences} times, so the mutation could not be applied`);
    continue;
  }
  const mutated = original.replace(m.from, m.to);
  if (sha(mutated) === originalSha) {
    fails.push(`${m.name}: file content did not change — the control would have been vacuous`);
    continue;
  }
  writeFileSync(TARGET, mutated);
  if (sha(readFileSync(TARGET, 'utf8')) !== sha(mutated)) {
    writeFileSync(TARGET, original);
    fails.push(`${m.name}: the mutation did not reach disk`);
    continue;
  }

  // 2. The named spec must now FAIL -- and must have RUN in order to fail. Three outcomes, not two.
  const r = runSpec();
  const caught = r.ran && r.status !== 0 && r.failed;
  const broken = !r.ran;

  // 3. RESTORE, and prove it restored.
  writeFileSync(TARGET, original);
  const restored = sha(readFileSync(TARGET, 'utf8')) === originalSha;

  console.log(`  ${broken ? 'NOT_RUN' : caught ? 'CAUGHT ' : 'MISSED '} ${m.name}`);
  if (broken) {
    fails.push(`${m.name}: jest produced no Tests: summary (status ${r.status}) — the run never reached a test body, so this is NOT a catch. ${r.tail}`);
  } else if (!caught) {
    fails.push(`${m.name}: ${SPEC} still PASSED with the defect in place`);
  }
  if (!restored) fails.push(`${m.name}: ${TARGET} was NOT restored — working tree is dirty`);
}

if (sha(readFileSync(TARGET, 'utf8')) !== originalSha) {
  console.error(`FAILED: ${TARGET} does not match its original content.`);
  process.exit(1);
}
if (fails.length) {
  console.error(`FAILED: ${fails.length} mutation(s) not caught:`);
  for (const f of fails) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`VERIFIED: ${MUTATIONS.length} mutation(s) applied, each proven to land, each caught by ${SPEC}.`);
process.exit(0);
