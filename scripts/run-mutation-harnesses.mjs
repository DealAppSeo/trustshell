/**
 * Run every mutation harness, and fail the build if any of them stops biting.
 *
 * WHY THIS EXISTS. Three harnesses were written to stop vacuous negative controls, and NONE of them
 * ran in CI: check.yml runs `npx jest --testPathIgnorePatterns '/node_modules/' 'tests/e2e/'`, which
 * never reaches a .mjs script. So the things guarding the tests were themselves unguarded, and could
 * rot without a single red build. Three independent model families (Grok, Codex, qwen-3.8-27b)
 * reviewing #823 each reported the same NOT_CHECKED for exactly that reason -- none of them could
 * see the harness execute, because nothing in CI executed it.
 *
 * WHY A DISCOVERY RULE AND NOT A LIST. Naming the harnesses here would be wrong within the hour:
 * a third harness sat on an unmerged branch when this was written, and a list that does not know
 * about it fails SILENTLY and in the safe-looking direction -- the new harness is simply never run,
 * every build stays green, and the gap is invisible exactly where a harness is most likely to be
 * added. Same lesson as the hand-maintained jest `roots` list in the sibling repo. So this globs
 * tests/mutation-*.mjs: a new harness enrols itself and nobody has to remember. MEASURED: when that
 * branch merged, the runner found three harnesses and 17 mutations with no change to this file.
 *
 * AND DO NOT NAME A HARNESS EVEN IN PROSE. This paragraph used to cite that third one by filename as
 * the example, and the guard in tests/mutation-harnesses-in-ci.test.ts went red the moment the branch
 * merged: it forbids ANY harness filename in this file, comments included, because it cannot tell a
 * comment from a list. It is right to be that blunt -- a filename in a comment is one careless edit
 * away from being the list -- so the example is described here instead of named.
 *
 * FINDING NONE IS A FAILURE, NOT A PASS. A rename or a moved directory would otherwise disable the
 * whole gate while the step still exited 0 -- NOT_CHECKED scored as VERIFIED, which is the one
 * defect this repository keeps paying for. An EMPTY version of this very file would do the same:
 * an empty .mjs is valid JavaScript and exits 0, so tests/mutation-harnesses-in-ci.test.ts checks
 * this runner's behaviour rather than its presence. That is not hypothetical -- this file was
 * truncated to 0 bytes once while being written, and exited 0.
 *
 * Run: npm run test:mutations          (--list names what discovery found and runs nothing)
 * Exit 0 = every harness found and every one still catches its mutations.
 * Exit 1 = a harness failed, left the tree dirty, none was found, or git could not read the tree.
 */
import { readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const DIR = 'tests';
const PATTERN = /^mutation-.*\.mjs$/;

if (!existsSync(DIR)) {
  console.error(`FAILED: ${DIR}/ does not exist, so no mutation harness could be found.`);
  process.exit(1);
}

const harnesses = readdirSync(DIR).filter((f) => PATTERN.test(f)).sort();

if (harnesses.length === 0) {
  console.error('FAILED: no mutation harness matched tests/mutation-*.mjs.');
  console.error('        Finding none is a FAILURE, not a pass: a rename would otherwise disable');
  console.error('        this gate while the step still exited 0.');
  process.exit(1);
}

console.log(`  ${harnesses.length} mutation harness(es) found by tests/mutation-*.mjs\n`);

// --list names what discovery found and runs nothing, so a test can check the rule without paying
// for every harness a second time. It still fails on none, above, for the same reason.
if (process.argv.includes('--list')) {
  for (const f of harnesses) console.log(`    ${DIR}/${f}`);
  process.exit(0);
}

/**
 * What was already dirty before we started, so a dirty checkout does not read as our fault.
 *
 * A FAILING git IS NOT A CLEAN TREE. This used to read `r.stdout ?? ''` and ignore the exit
 * status, so when git could not run -- missing, or a cwd that is not a repository -- BOTH
 * snapshots came back empty, nothing was ever "newly dirty", and the tree guard quietly stopped
 * guarding while this runner still printed VERIFIED. That is NOT_CHECKED scored as a pass, in
 * the one file whose entire argument is that such a check is worthless. Found by Grok on #826,
 * labelled low; the label is low, the class is the one this repository keeps paying for.
 */
const dirty = (when) => {
  const r = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    const why = (r.error?.message ?? r.stderr ?? '').toString().trim().split('\n')[0];
    console.error(`FAILED: could not read the working tree with git status ${when}, so whether a`);
    console.error('        harness left the tree dirty was NOT CHECKED. A guard that cannot run');
    console.error('        must not report VERIFIED.');
    console.error(`        ${why || `git exited ${r.status}`}`);
    process.exit(1);
  }
  return new Set(r.stdout.split('\n').map((l) => l.slice(3).trim()).filter(Boolean));
};
const before = dirty('before the harnesses ran');

const failed = [];
for (const f of harnesses) {
  const path = `${DIR}/${f}`;
  const started = Date.now();
  const r = spawnSync('node', [path], { encoding: 'utf8' });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const secs = ((Date.now() - started) / 1000).toFixed(0);

  // A harness that cannot even start is NOT a pass. Every one of them prints either a VERIFIED
  // line or a FAILED line; anything else means it did not get far enough to have an opinion.
  const spoke = /^\s*(VERIFIED|FAILED)/m.test(out);
  if (!spoke) {
    console.error(`  NOT_RUN  ${f}  (${secs}s, exit ${r.status})`);
    console.error(`           it printed neither VERIFIED nor FAILED, so it reached no verdict:`);
    console.error(`           ${out.trim().split('\n').slice(-3).join(' | ') || '(no output)'}`);
    failed.push(`${f}: produced no verdict`);
    continue;
  }
  if (r.status !== 0) {
    console.error(`  FAILED   ${f}  (${secs}s)`);
    for (const line of out.trim().split('\n').slice(-12)) console.error(`           ${line}`);
    failed.push(`${f}: exit ${r.status}`);
    continue;
  }
  const verdict = /^\s*VERIFIED.*$/m.exec(out)?.[0]?.trim() ?? '';
  console.log(`  ok       ${f}  (${secs}s)  ${verdict}`);
}

// Every harness restores what it mutated and says so, but trust the tree over the claim.
const after = dirty('after the harnesses ran');
const left = [...after].filter((f) => !before.has(f));
if (left.length) {
  console.error(`\nFAILED: a harness left ${left.length} file(s) changed: ${left.join(', ')}`);
  process.exit(1);
}

if (failed.length) {
  console.error(`\nFAILED: ${failed.length} of ${harnesses.length} harness(es) did not pass:`);
  for (const f of failed) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`\n  VERIFIED: ${harnesses.length} mutation harness(es) ran and every one still catches its mutations.`);
