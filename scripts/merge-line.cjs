#!/usr/bin/env node
'use strict';
/**
 * merge-line: move ONE pull request at a time toward main, oldest first.
 *
 *   node scripts/merge-line.cjs        say what the line would do; changes nothing
 *   node scripts/merge-line.cjs --go   do it: update that one branch, or merge it
 *
 * Why one: every merge makes the other branches stale. Updating and reviewing only the next one stops
 * a night's pull requests from all conflicting at once.
 *
 * It has no rules of its own about what may merge. It asks scripts/ci/merge-gate.cjs and merges only
 * on that gate's full pass. The gate passes nothing until its GitHub app exists and MERGE_GATE_BOT
 * names it, so until then this only updates branches.
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const REPO = process.env.GITHUB_REPOSITORY || 'DealAppSeo/trustshell';
/** Reasons only a person or a new commit can clear. The line steps over these. */
const STUCK = /needs owner signature|^label |asked for changes|requests changes|edited after posting|share|used this commit|target branch changed|too many commits/;

/** PURE. rows: [{number, sha, failed, gate:{pass, why}}] */
function nextStep(rows) {
  const skipped = [];
  for (const r of [...rows].sort((a, b) => a.number - b.number)) {
    const stuck = r.failed ? 'a check failed' : r.gate.why.find((w) => STUCK.test(w));
    if (stuck) { skipped.push(`#${r.number}: ${stuck}`); continue; }
    const action = r.gate.why.some((w) => w.startsWith('branch is behind')) ? 'update' : r.gate.pass ? 'merge' : 'wait';
    return { action, number: r.number, sha: r.sha, why: r.gate.why, skipped };
  }
  return { action: 'none', skipped };
}

/** PURE. A re-run leaves the old result on the commit, so only the newest run of each check counts. */
function anyFailed(checks) {
  const latest = new Map();
  for (const c of [...checks].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))) {
    latest.set(`${c.workflowName}/${c.name || c.context}`, c.conclusion || c.state);
  }
  return [...latest.values()].some((v) => ['FAILURE', 'TIMED_OUT', 'ERROR'].includes(v));
}

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64e6 });

function main(argv) {
  const open = JSON.parse(run('gh', ['pr', 'list', '--repo', REPO, '--state', 'open', '--base', 'main', '--limit', '100',
    '--json', 'number,headRefOid,isDraft,isCrossRepository,author,statusCheckRollup']));
  const gate = path.join(__dirname, 'ci', 'merge-gate.cjs');
  const rows = open.filter((p) => !p.isDraft && !p.isCrossRepository && !p.author.is_bot).map((p) => ({
    number: p.number,
    sha: p.headRefOid,
    failed: anyFailed(p.statusCheckRollup),
    gate: JSON.parse(run(process.execPath, [gate, '--dry', String(p.number)])),
  }));
  const step = nextStep(rows);
  for (const s of step.skipped) console.log(`skipped ${s}`);
  if (step.action === 'none') return console.log('Nothing in the line.');
  console.log(`${step.action.toUpperCase()} #${step.number}${step.why.length ? ` (${step.why.join('; ')})` : ''}`);
  if (!argv.includes('--go')) return console.log('Dry run. Add --go to do it.');
  const pr = [String(step.number), '--repo', REPO];
  if (step.action === 'update') run('gh', ['pr', 'update-branch', ...pr]);
  // --match-head-commit: a commit pushed after the gate looked is refused.
  if (step.action === 'merge') run('gh', ['pr', 'merge', ...pr, '--auto', '--squash', '--match-head-commit', step.sha]);
}

if (require.main === module) main(process.argv);
module.exports = { nextStep, anyFailed };
