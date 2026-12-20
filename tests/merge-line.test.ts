/** The line moves one pull request, and merges only on the merge gate's full pass. */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { nextStep, anyFailed } = require('../scripts/merge-line.cjs');

const row = (number: number, why: string[] = [], failed = false) =>
  ({ number, sha: `sha${number}`, failed, gate: { pass: why.length === 0, why } });

describe('merge-line', () => {
  it('takes the oldest first and merges it on a full pass', () => {
    expect(nextStep([row(9), row(4)])).toMatchObject({ action: 'merge', number: 4, sha: 'sha4' });
  });
  it('updates a stale branch before anything else', () => {
    expect(nextStep([row(1, ['branch is behind its target, update it', 'needs PASS reports from 2 families, has 0'])]).action).toBe('update');
  });
  it('waits on the head instead of touching the next one', () => {
    expect(nextStep([row(1, ['12-minute hold']), row(2)])).toMatchObject({ action: 'wait', number: 1 });
  });
  it('never merges short of a full pass', () => {
    expect(nextStep([row(1, ['Strix not green on every run of this commit'])]).action).toBe('wait');
  });
  it('steps over what only a person or a new commit can clear', () => {
    const step = nextStep([row(1, ['needs owner signature']), row(2, ['label hold']), row(3, [], true), row(4)]);
    expect(step).toMatchObject({ action: 'merge', number: 4 });
    expect(step.skipped).toHaveLength(3);
  });
  it('counts only the newest run of each check', () => {
    const c = (conclusion: string, startedAt: string) => ({ name: 'release-hold', workflowName: 'release-hold', conclusion, startedAt });
    expect(anyFailed([c('SUCCESS', '2026-12-19T03:00:00Z'), c('FAILURE', '2026-12-19T02:00:00Z')])).toBe(false);
    expect(anyFailed([c('SUCCESS', '2026-12-19T02:00:00Z'), c('FAILURE', '2026-12-19T03:00:00Z')])).toBe(true);
  });
  it('has nothing to do with an empty line', () => {
    expect(nextStep([]).action).toBe('none');
  });
});
