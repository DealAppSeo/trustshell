/**
 * Negative controls for the memory-choice comparison suite, built so they cannot lie about
 * themselves. Each mutation must be PROVEN to land (anchor count, content hash before and after,
 * write reached disk) before the spec is required to fail, and the file must be restored
 * byte-for-byte afterwards.
 *
 * That assertion is the point. On #819 I ran two hand-written negative controls that were vacuous,
 * because replace() no-ops silently when it does not match: the "defect" never landed, the suite
 * ran against unmodified code, and passing read as proof the test bites.
 *
 * Run: node tests/mutation-memory-choice.mjs   (npm run test:mutation-memory-choice)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const TARGET = 'lib/memory-choice.ts';
const SPEC = 'tests/memory-choice-vs-plainfile.test.ts';

const MUTATIONS = [
  {
    name: 'switches default ON — opt-out instead of opt-in',
    from: "{ input: false, query: false, answer: false, output: false }",
    to: "{ input: true, query: true, answer: true, output: true }",
  },
  {
    name: 'stop quoting saved lines — saved text could forge a heading',
    from: "const body = text.split(/\\r\\n|\\r|\\n/).map((line) => `> ${line}`);",
    to: "const body = text.split(/\\r\\n|\\r|\\n/);",
  },
  {
    name: 'download stops deriving from preview — shown text could differ from written',
    from: "      const content = preview(format);",
    to: "      const content = preview(format).replace(/^> /gm, '');",
  },
  {
    name: 'a credential is trimmed instead of refused',
    from: "      if (containsSecret(turn.text)) return 'refused';",
    to: "      // containsSecret check removed",
  },
  {
    name: 'the off switch is ignored — add() keeps records with the flag off',
    from: "      if (!enabled) return 'off';",
    to: "      // off check removed",
  },
];

const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const original = readFileSync(TARGET, 'utf8');
const originalSha = sha(original);
const fails = [];

for (const m of MUTATIONS) {
  const occurrences = original.split(m.from).length - 1;
  if (occurrences !== 1) {
    fails.push(`${m.name}: anchor matched ${occurrences} times — the mutation could not be applied`);
    continue;
  }
  const mutated = original.replace(m.from, m.to);
  if (sha(mutated) === originalSha) {
    fails.push(`${m.name}: content did not change — this control would have been vacuous`);
    continue;
  }
  writeFileSync(TARGET, mutated);
  if (sha(readFileSync(TARGET, 'utf8')) !== sha(mutated)) {
    writeFileSync(TARGET, original);
    fails.push(`${m.name}: the mutation did not reach disk`);
    continue;
  }

  const r = spawnSync('npx', ['jest', '--config', 'jest.config.js', SPEC], { encoding: 'utf8' });
  const caught = r.status !== 0;

  writeFileSync(TARGET, original);
  const restored = sha(readFileSync(TARGET, 'utf8')) === originalSha;

  console.log(`  ${caught ? 'CAUGHT ' : 'MISSED '} ${m.name}`);
  if (!caught) fails.push(`${m.name}: ${SPEC} still PASSED with the defect in place`);
  if (!restored) fails.push(`${m.name}: ${TARGET} was NOT restored — the working tree is dirty`);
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
