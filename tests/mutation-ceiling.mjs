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
const original = readFileSync(TARGET, 'utf8');
const originalSha = sha(original);
const fails = [];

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

  // 2. The named spec must now FAIL.
  const r = spawnSync('npx', ['jest', '--config', 'jest.config.js', SPEC], { encoding: 'utf8' });
  const caught = r.status !== 0;

  // 3. RESTORE, and prove it restored.
  writeFileSync(TARGET, original);
  const restored = sha(readFileSync(TARGET, 'utf8')) === originalSha;

  console.log(`  ${caught ? 'CAUGHT ' : 'MISSED '} ${m.name}`);
  if (!caught) fails.push(`${m.name}: ${SPEC} still PASSED with the defect in place`);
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
