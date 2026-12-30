/**
 * A re-run must not leave its own corpse blocking the verdict (2026-12-25).
 *
 * MEASURED, on trustshell#794's head `e8af92a`: `release-hold` appears TWICE — id 158166345192
 * (suite 138356388572) `failure`, started 00:24:31Z while the PR was a draft, and id
 * 158173108939 (suite 138361749018) `success`, started 00:35:46Z after it was marked ready.
 * `evidenceFor` flattened both, so the dead failure blocked VERIFIED permanently: that PR's
 * receipt read `0 verified · 2 not checked` while every check on it was green. Any PR here that
 * was ever a draft carries that shape, which made VERIFIED unreachable for most of them.
 *
 * `?filter=latest` is NOT the fix [MEASURED the same day against the same commit: it returns
 * BOTH runs, `success, failure`] — it is latest-per-SUITE, and a re-run opens a new suite.
 *
 * The direction these pin is the one that matters. Dropping a superseded run makes a verdict
 * reachable; dropping a CURRENT red run would manufacture a pass. So the reducer may only ever
 * drop a run it can prove something newer replaced, and a group it cannot order is kept whole.
 * Four of the seven tests below exist solely to hold that line — the whole second describe
 * block. (It said "three of the five" until 2026-12-30, two tests after that stopped being
 * true: a count in prose beside a list that grows is a claim that rots on its own.)
 */
export {};

type Run = { name: string; status: string; conclusion: string | null; id?: number; started_at?: string };

const core = require('../receipts/core.js') as {
  latestByName: (runs: Run[]) => Run[];
};

/** The two real `release-hold` runs from e8af92a, oldest first, as the API returns them. */
const DRAFT_ERA_FAILURE: Run = { name: 'release-hold', status: 'completed', conclusion: 'failure', id: 158166345192, started_at: '2026-12-23T00:24:31Z' };
const AFTER_READY_SUCCESS: Run = { name: 'release-hold', status: 'completed', conclusion: 'success', id: 158173108939, started_at: '2026-12-23T00:35:46Z' };

const names = (runs: Run[]) => runs.map((r) => `${r.name}:${r.conclusion}`).sort();

describe('a superseded run stops blocking the verdict', () => {
  it('keeps only the newer run of a re-run pair — the real #794 shape', () => {
    const kept = core.latestByName([DRAFT_ERA_FAILURE, AFTER_READY_SUCCESS]);
    expect(kept).toHaveLength(1);
    expect(kept[0]!.id).toBe(158173108939);
    expect(kept[0]!.conclusion).toBe('success');
  });

  it('does not care what order the API returned them in', () => {
    const kept = core.latestByName([AFTER_READY_SUCCESS, DRAFT_ERA_FAILURE]);
    expect(kept).toHaveLength(1);
    expect(kept[0]!.conclusion).toBe('success');
  });

  it('leaves differently-named runs alone', () => {
    const kept = core.latestByName([
      AFTER_READY_SUCCESS,
      { name: 'check', status: 'completed', conclusion: 'success', id: 1, started_at: '2026-12-23T00:30:00Z' },
      { name: 'gitleaks', status: 'completed', conclusion: 'success', id: 2, started_at: '2026-12-23T00:31:00Z' },
    ]);
    expect(names(kept)).toEqual(['check:success', 'gitleaks:success', 'release-hold:success']);
  });
});

describe('it can never manufacture a pass', () => {
  it('KEEPS a failure that is the NEWER run — a genuinely red check still blocks', () => {
    // The same pair with the clock reversed: here the failure is current, so it must survive.
    const redIsNewer: Run = { name: 'release-hold', status: 'completed', conclusion: 'failure', id: 158173108940, started_at: '2026-12-23T00:40:00Z' };
    const kept = core.latestByName([AFTER_READY_SUCCESS, redIsNewer]);
    expect(kept).toHaveLength(1);
    expect(kept[0]!.conclusion).toBe('failure');
  });

  it('KEEPS BOTH when neither run can be ordered — not knowing is not a pass', () => {
    // Hand-built runs carry no id and no started_at, so supersession cannot be shown. Keeping
    // both preserves the behaviour that existed before this change, failure included.
    const kept = core.latestByName([
      { name: 'release-hold', status: 'completed', conclusion: 'failure' },
      { name: 'release-hold', status: 'completed', conclusion: 'success' },
    ]);
    expect(names(kept)).toEqual(['release-hold:failure', 'release-hold:success']);
  });

  it('KEEPS BOTH when only one of the pair can be ordered', () => {
    const kept = core.latestByName([DRAFT_ERA_FAILURE, { name: 'release-hold', status: 'completed', conclusion: 'success' }]);
    expect(kept).toHaveLength(2);
  });

  it('keeps a still-running newer run rather than the older green one', () => {
    const running: Run = { name: 'check', status: 'in_progress', conclusion: null, id: 99, started_at: '2026-12-23T01:00:00Z' };
    const older: Run = { name: 'check', status: 'completed', conclusion: 'success', id: 98, started_at: '2026-12-23T00:50:00Z' };
    const kept = core.latestByName([older, running]);
    expect(kept).toHaveLength(1);
    expect(kept[0]!.status).toBe('in_progress');
  });
});
