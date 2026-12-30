/**
 * A negative control that cannot lie about itself.
 *
 * Built with the baseline and proof-of-run from the start, because the two harnesses before it
 * both shipped without them: tests/mutation-ceiling.mjs and tests/mutation-memory-choice.mjs each
 * decided `caught = status !== 0`, which a jest config error or a missing binary also satisfies.
 * Here a mutation counts as caught only when jest RAN (it printed its own `Tests:` summary) and
 * reported a failure, and a run that never reached a test body is NOT_RUN -- a harness failure.
 *
 * Run: node tests/mutation-ikigai-venn.mjs
 * Exit 0 = every mutation was applied, proven to land, and caught. Exit 1 = a test does not bite.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const SPEC = 'tests/ikigai-venn.test.ts';
const LIB = 'lib/ikigai-venn.ts';
const FIG = 'components/ikigai/venn.tsx';

const MUTATIONS = [
  {
    file: LIB,
    name: 'the middle claims an ikigai with parts still open',
    from: "  if (open === 0) return { found: true, label: 'ikigai', open: 0 };",
    to: "  if (open >= 0) return { found: true, label: 'ikigai', open: 0 };",
  },
  {
    file: LIB,
    name: 'one open part is reported in the plural',
    from: "label: open === 1 ? '1 part still open' : `${open} parts still open`",
    to: "label: `${open} parts still open`",
  },
  {
    file: LIB,
    name: 'an open lobe borrows the words of an answered one',
    from: '      lines: wrap(c.words, c.known ? 22 : 20, c.known ? 3 : 3),',
    to: '      lines: wrap(c.known ? c.words : (parts[0]?.words ?? c.words), 22, 3),',
  },
  {
    file: LIB,
    name: 'every lobe collapses to the same place, so position stops identifying it',
    from: '      cx: Math.round(MID + Math.cos(rad) * AWAY),\n      cy: Math.round(MID + Math.sin(rad) * AWAY),',
    to: '      cx: MID,\n      cy: MID,',
  },
  {
    file: LIB,
    name: 'the share sentence is offered before every part is answered',
    from: "  return middle(parts).found\n    ? `All four parts are answered. ${SHARE_LINE}`",
    to: "  return true\n    ? `All four parts are answered. ${SHARE_LINE}`",
  },
  {
    file: LIB,
    name: 'the spoken description claims more than the written one',
    from: "  return `Your ikigai so far. ${said}. ${m.found ? 'All four parts are answered.' : m.label}.`;",
    to: "  return `Your ikigai so far. ${said}. All four parts are answered.`;",
  },
  {
    file: FIG,
    name: 'the figure writes its own caption instead of reading the rule',
    from: '        {caption(parts)}',
    to: "        {'All four parts are answered. I found my ikigai at TrustShell.dev'}",
  },
  {
    file: FIG,
    name: 'an open lobe stops being drawn as open',
    from: "            strokeDasharray={l.known ? undefined : '6 7'}",
    to: '            strokeDasharray={undefined}',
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

const originals = new Map([LIB, FIG].map((f) => [f, readFileSync(f, 'utf8')]));
const fails = [];

const baseline = runSpec();
if (!baseline.ran || baseline.status !== 0 || baseline.failed) {
  console.error(`FAILED: ${SPEC} does not pass on UNMUTATED code, so no mutation result below`);
  console.error('        would mean anything. Fix the spec first.');
  console.error(`        ran=${baseline.ran} status=${baseline.status} failed=${baseline.failed}`);
  console.error(`        ${baseline.tail}`);
  process.exit(1);
}
console.log('  BASELINE passed unmutated — every CAUGHT below is attributable to its mutation.');

for (const m of MUTATIONS) {
  const original = originals.get(m.file);
  const originalSha = sha(original);

  // 1. APPLY, and prove it applied.
  const hits = original.split(m.from).length - 1;
  if (hits !== 1) {
    fails.push(`${m.name}: anchor matched ${hits} times in ${m.file}, so it could not be applied`);
    continue;
  }
  const mutated = original.replace(m.from, m.to);
  if (sha(mutated) === originalSha) {
    fails.push(`${m.name}: ${m.file} did not change — the control would have been vacuous`);
    continue;
  }
  writeFileSync(m.file, mutated);
  if (sha(readFileSync(m.file, 'utf8')) !== sha(mutated)) {
    writeFileSync(m.file, original);
    fails.push(`${m.name}: the mutation did not reach disk`);
    continue;
  }

  // 2. The spec must now FAIL -- and must have RUN in order to fail.
  const r = runSpec();
  const caught = r.ran && r.status !== 0 && r.failed;
  const broken = !r.ran;

  // 3. RESTORE, and prove it restored.
  writeFileSync(m.file, original);
  const restored = sha(readFileSync(m.file, 'utf8')) === originalSha;

  console.log(`  ${broken ? 'NOT_RUN' : caught ? 'CAUGHT ' : 'MISSED '} ${m.name}`);
  if (broken) {
    fails.push(`${m.name}: jest produced no Tests: summary (status ${r.status}) — the run never reached a test body, so this is NOT a catch. ${r.tail}`);
  } else if (!caught) {
    fails.push(`${m.name}: ${SPEC} still PASSED with the defect in place`);
  }
  if (!restored) fails.push(`${m.name}: ${m.file} was NOT restored — the working tree is dirty`);
}

for (const [f, original] of originals) {
  if (sha(readFileSync(f, 'utf8')) !== sha(original)) {
    console.error(`FAILED: ${f} does not match its original content.`);
    process.exit(1);
  }
}
if (fails.length) {
  console.error(`FAILED: ${fails.length} mutation(s) not caught:`);
  for (const f of fails) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`  VERIFIED: ${MUTATIONS.length} mutation(s) applied, each proven to land, each caught by ${SPEC}.`);
