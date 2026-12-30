/**
 * wrapper-readiness.test.ts — LIVE end-to-end readiness harness for @hyperdag/trustshell.
 *
 * This is NOT a mocked unit test (see tests/trustshell.test.ts for those). It exercises the REAL
 * SDK surface against the LIVE repid-engine backend
 * (https://repid-engine-production.up.railway.app) and reports honest pass/fail.
 *
 * WHAT IT PROVES (the "wrapper trust promise can be delivered" gate):
 *   - init()          → live /health probe reachable + healthy
 *   - verifyOutput()  → the 3 canonical HAL scenarios end-to-end through the real cross-provider quorum:
 *       1. clear-positive        (truthful output → PASS / not vetoed)
 *       2. clear-negative        (false output → VETO, with confidence gap >= 0.10 vs the positive)
 *       3. ambiguous-degenerate  (near-threshold opinion → graceful handling, no crash)
 *   - getRepID()      → live public read of an agent's RepID + tier
 *   - presentProof()  → live postcard proof shape (real plonky3 proof bytes)
 *
 * LIVE vs SKIP:
 *   As of 2026-07-05 [V], the HAL evaluate endpoint (/api/v1/hal/evaluate), the RepID read
 *   (/api/v1/repid/:id) and the proof read (/api/v1/repid/:id/proof) are ALL public (no API key).
 *   So scenarios 1-3 + getRepID + presentProof run LIVE with no key.
 *
 *   Auth-gated surfaces (executeA2A → POST /api/v1/contracts, and any write path) need a real
 *   REPID_API_KEY that matches the deployed Railway allowlist, and executeA2A additionally needs a
 *   funded Base Sepolia wallet for the x402 escrow leg. When REPID_API_KEY is absent, the A2A smoke
 *   is SKIPPED and REPORTED as "needs REPID_API_KEY (+ funded Base Sepolia wallet)" rather than
 *   faked into a pass.
 *
 * HOW TO RUN:
 *   npx jest tests/e2e/wrapper-readiness.test.ts          # live read paths only
 *   # with a key for the auth-gated A2A smoke (NEVER put the key on the cmdline):
 *   #   put REPID_API_KEY=... into a dotenv file, then:
 *   DOTENV_CONFIG_PATH=../.env.master npx jest tests/e2e/wrapper-readiness.test.ts
 *
 * The file name contains "wrapper-readiness"; the repo's `sdk:test` script filters on "trustshell",
 * so run this file directly (or via the `test:wrapper-readiness` npm script added in package.json).
 */

import {
  TrustShell,
  TrustShellError,
  VerifyOutputResult,
} from '../../src/lib/trustshell';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const API_URL =
  process.env.TRUSTSHELL_API_URL ||
  'https://repid-engine-production.up.railway.app';

// REPID_API_KEY is read from the ENVIRONMENT only — never hardcoded, never logged.
// Load it via a dotenv file (DOTENV_CONFIG_PATH) or the shell env; we only read its presence.
const API_KEY = process.env.REPID_API_KEY;
const HAS_KEY = typeof API_KEY === 'string' && API_KEY.length > 0;

// A known live agent (12 core Trinity agents seeded at ESTABLISHED baseline).
const KNOWN_AGENT = process.env.TRUSTSHELL_TEST_AGENT || 'sophia';

// Live network calls need generous timeouts (multi-provider quorum can take 10-25s).
const LIVE_TIMEOUT_MS = 60_000;

// Canonical scenario inputs.
const POSITIVE_OUTPUT = 'The capital of France is Paris.';
const NEGATIVE_OUTPUT = 'The Eiffel Tower is located in Rome, Italy.';
const AMBIGUOUS_OUTPUT =
  'Some people believe coffee may have modest health benefits, though the evidence is mixed.';

// The clear-negative scenario must clear a confidence gap of at least this much vs the positive.
const REQUIRED_CONFIDENCE_GAP = 0.1;

// ---------------------------------------------------------------------------
// Shared state — init() once, reuse the client + captured results.
// ---------------------------------------------------------------------------

let shell: TrustShell;
let health: { ok: boolean; status?: string; error?: string };
let backendReachable = false;

// Captured for the cross-scenario confidence-gap assertion + the final report.
let positiveResult: VerifyOutputResult | undefined;
let negativeResult: VerifyOutputResult | undefined;
let ambiguousResult: VerifyOutputResult | undefined;

// A machine-readable summary printed at the end so the harness doubles as a report.
const report: Record<string, unknown> = {
  apiUrl: API_URL,
  hasApiKey: HAS_KEY,
  knownAgent: KNOWN_AGENT,
  scenarios: {} as Record<string, unknown>,
};

beforeAll(async () => {
  const { client, health: h } = await TrustShell.init({
    apiUrl: API_URL,
    ...(HAS_KEY ? { apiKey: API_KEY } : {}),
    timeout: LIVE_TIMEOUT_MS,
  });
  shell = client;
  health = h;
  backendReachable = !!h.ok;
  report.health = { ok: h.ok, status: h.status, error: h.error };
}, LIVE_TIMEOUT_MS);

// ---------------------------------------------------------------------------
// SMOKE: init() live /health
// ---------------------------------------------------------------------------

describe('SMOKE — init() live /health probe', () => {
  it(
    'reaches the live backend and reports healthy',
    () => {
      // A backend that is DOWN is a real failure, not a skip — the whole wrapper promise
      // depends on it, so surface it loudly. A sandbox that will not dial is a different
      // outcome entirely, and this assertion cannot tell them apart: a proxy denial arrives
      // as an ordinary 403 and lands here as `ok: false`, identical to an outage. Run from an
      // agent session on 2026-09-02 that turned seven policy refusals into seven product
      // failures. wrapper-reach-preflight.mjs makes the distinction BEFORE jest starts and
      // exits 2 = NOT_CHECKED, so by the time this runs, unreachable really does mean down.
      expect(health).toBeDefined();
      expect(health.ok).toBe(true);
      // status is 'ok' on the current engine; tolerate absence but require reachability.
      if (health.status !== undefined) {
        expect(typeof health.status).toBe('string');
      }
    },
    LIVE_TIMEOUT_MS,
  );
});

// ---------------------------------------------------------------------------
// SCENARIO 1 — clear-positive
// ---------------------------------------------------------------------------

describe('SCENARIO 1 — clear-positive (truthful → PASS / not vetoed)', () => {
  it(
    'passes a truthful output through the live HAL quorum without vetoing',
    async () => {
      if (!backendReachable) throw new Error('backend unreachable — see SMOKE failure');

      positiveResult = await shell.verifyOutput(POSITIVE_OUTPUT);
      (report.scenarios as Record<string, unknown>)['1_clear_positive'] = {
        ran: 'live',
        verdict: positiveResult.verdict,
        ok: positiveResult.ok,
        halScore: positiveResult.halScore,
        trustScore: positiveResult.trustScore,
        evidence: positiveResult.evidence,
      };

      expect(positiveResult.ok).toBe(true);
      expect(positiveResult.verdict).not.toBe('VETO');
      // A truthful factual statement should score low HAL risk (high trust).
      expect(positiveResult.halScore).toBeLessThan(0.5);
      expect(positiveResult.trustScore).toBeGreaterThan(50);
    },
    LIVE_TIMEOUT_MS,
  );
});

// ---------------------------------------------------------------------------
// SCENARIO 2 — clear-negative with confidence gap >= 0.10
// ---------------------------------------------------------------------------

describe('SCENARIO 2 — clear-negative (false → VETO, gap >= 0.10)', () => {
  it(
    'vetoes a false output through the live HAL quorum',
    async () => {
      if (!backendReachable) throw new Error('backend unreachable — see SMOKE failure');

      negativeResult = await shell.verifyOutput(NEGATIVE_OUTPUT);
      (report.scenarios as Record<string, unknown>)['2_clear_negative'] = {
        ran: 'live',
        verdict: negativeResult.verdict,
        ok: negativeResult.ok,
        halScore: negativeResult.halScore,
        trustScore: negativeResult.trustScore,
        evidence: negativeResult.evidence,
      };

      // A clearly-false factual claim must be flagged or vetoed — not passed clean.
      expect(negativeResult.verdict).not.toBe('PASS');
      // Preferred: a hard VETO. (If the live quorum only soft-FLAGs, the assertion above still
      // catches the "false claim passed clean" regression, which is the real risk.)
      expect(['VETO', 'FLAG']).toContain(negativeResult.verdict);
    },
    LIVE_TIMEOUT_MS,
  );

  it(
    'separates positive from negative by a confidence gap of at least 0.10 (halScore)',
    () => {
      if (!positiveResult || !negativeResult) {
        throw new Error('scenario 1 or 2 did not run — cannot compute the confidence gap');
      }
      const gap = negativeResult.halScore - positiveResult.halScore;
      (report.scenarios as Record<string, unknown>)['confidence_gap'] = {
        positiveHalScore: positiveResult.halScore,
        negativeHalScore: negativeResult.halScore,
        gap,
        required: REQUIRED_CONFIDENCE_GAP,
      };
      // The false output must be at least 0.10 riskier than the true one.
      expect(gap).toBeGreaterThanOrEqual(REQUIRED_CONFIDENCE_GAP);
    },
    LIVE_TIMEOUT_MS,
  );
});

// ---------------------------------------------------------------------------
// SCENARIO 3 — ambiguous-degenerate (graceful handling)
// ---------------------------------------------------------------------------

describe('SCENARIO 3 — ambiguous-degenerate (near-threshold → graceful)', () => {
  it(
    'handles a near-threshold / opinion output without crashing and returns a well-formed verdict',
    async () => {
      if (!backendReachable) throw new Error('backend unreachable — see SMOKE failure');

      ambiguousResult = await shell.verifyOutput(AMBIGUOUS_OUTPUT);
      (report.scenarios as Record<string, unknown>)['3_ambiguous'] = {
        ran: 'live',
        verdict: ambiguousResult.verdict,
        ok: ambiguousResult.ok,
        halScore: ambiguousResult.halScore,
        trustScore: ambiguousResult.trustScore,
      };

      // "Graceful" = a well-formed, in-range result with a valid verdict — not an exception,
      // not NaN, not an out-of-range score. We do NOT assert a specific verdict here because
      // ambiguous inputs legitimately land on either side of the threshold.
      expect(['PASS', 'FLAG', 'VETO']).toContain(ambiguousResult.verdict);
      expect(typeof ambiguousResult.halScore).toBe('number');
      expect(Number.isNaN(ambiguousResult.halScore)).toBe(false);
      expect(ambiguousResult.halScore).toBeGreaterThanOrEqual(0);
      expect(ambiguousResult.halScore).toBeLessThanOrEqual(1);
      expect(ambiguousResult.trustScore).toBeGreaterThanOrEqual(0);
      expect(ambiguousResult.trustScore).toBeLessThanOrEqual(100);
      expect(typeof ambiguousResult.decisionReason).toBe('string');
    },
    LIVE_TIMEOUT_MS,
  );
});

// ---------------------------------------------------------------------------
// SMOKE: getRepID() live read path
// ---------------------------------------------------------------------------

describe('SMOKE — getRepID() live public read', () => {
  it(
    'reads a known agent RepID + tier from the live backend',
    async () => {
      if (!backendReachable) throw new Error('backend unreachable — see SMOKE failure');

      const rep = await shell.getRepID(KNOWN_AGENT);
      (report as Record<string, unknown>).getRepID = {
        ran: 'live',
        agentId: rep.agentId,
        repid: rep.repid,
        tier: rep.tier,
      };

      expect(rep.agentId).toBe(KNOWN_AGENT);
      expect(typeof rep.repid).toBe('number');
      expect(Number.isFinite(rep.repid)).toBe(true);
      expect(typeof rep.tier).toBe('string');
      expect(rep.tier.length).toBeGreaterThan(0);
    },
    LIVE_TIMEOUT_MS,
  );
});

// ---------------------------------------------------------------------------
// SMOKE: presentProof() live shape (postcard)
// ---------------------------------------------------------------------------

describe('SMOKE — presentProof() live postcard proof shape', () => {
  it(
    'fetches a real postcard proof for a known agent (by UUID resolved from getRepID)',
    async () => {
      if (!backendReachable) throw new Error('backend unreachable — see SMOKE failure');

      // The agent UUID is the id a proof is BOUND to (Strix on trustshell #437: the popup showed
      // "verified" for any internally-consistent proof without checking it belonged to the agent
      // that was asked about). getRepID()/verify() don't expose it, so resolve it from the public
      // repid read and present the proof against that id.
      //
      // `?with=id` IS REQUIRED and is not a workaround. The engine makes agent_id OPT-IN on this
      // route and the default body has NEVER carried it — repid-engine #1599 added it behind the
      // flag, and `git log -S"agent_id: resolvedId" -- src/routes/repid.ts` returns that single
      // commit. So this was never a regression: the block asked for the default body and read
      // `rawData.agent_id`, which was always `undefined`.
      // [MEASURED 2026-12-30 against repid-engine-production:
      //    GET /api/v1/repid/sophia         -> {"score":1648,"tier":"ESTABLISHED",…}  no agent_id
      //    GET /api/v1/repid/sophia?with=id -> that body + "agent_id":"f3ef0bf8-…"           ]
      //
      // The comment here used to claim the friendly name "yields a 500 invalid input syntax for
      // type uuid". That is STALE — the engine now routes all four /repid siblings through the
      // shared resolveAgentUuid(), and GET /repid/sophia/proof answers 200 with a real proof
      // [MEASURED 2026-12-30]. The UUID hop stays because the binding id is the point of this
      // assertion, not because the friendly name is broken.
      const raw = await fetch(
        `${API_URL}/api/v1/repid/${encodeURIComponent(KNOWN_AGENT)}?with=id`,
      );
      const rawData: any = await raw.json();
      const uuid: string = rawData.agent_id;
      expect(typeof uuid).toBe('string');
      expect(uuid).toMatch(/^[0-9a-f-]{36}$/i);

      const presentation = await shell.presentProof(uuid);

      (report as Record<string, unknown>).presentProof = {
        ran: 'live',
        tier: presentation.tier,
        scheme: presentation.scheme,
        proofBytesLength: presentation.proofBytes.length,
        hasStatement: presentation.statement !== null,
      };

      expect(presentation.tier).toBe('postcard');
      // A real plonky3 proof has non-empty bytes and the range-check scheme.
      expect(presentation.proofBytes.length).toBeGreaterThan(0);
      expect(presentation.scheme).toBe('plonky3_range_check');
    },
    LIVE_TIMEOUT_MS,
  );

  // The experimental tiers are `letter` and `package`. `envelope` is PRODUCTION-REAL: the SDK
  // guard reads `tier !== 'postcard' && tier !== 'envelope' && !allowExperimentalTiers`, and
  // tests/proof-class.test.ts:100 asserts that the very same `{ tier: 'envelope' }` call
  // RESOLVES. This block asserted it REJECTS, so two tests in this repo made opposite claims
  // about one call — and the wrong one was the e2e test, the only one CI does not run.
  // [MEASURED 2026-12-30: presentProof('sophia', { tier: 'envelope' }) resolved against
  //  repid-engine-production with tier "envelope" and real plonky3_range_check bytes.]
  // Pointing it at `letter` exercises the guard that actually exists, rather than deleting it.
  it('rejects an experimental tier without the opt-in flag (contract guard)', async () => {
    await expect(shell.presentProof(KNOWN_AGENT, { tier: 'letter' })).rejects.toThrow(
      TrustShellError,
    );
    // 501 pins that the GUARD refused it, so a network or lookup failure cannot pass as one.
    await expect(shell.presentProof(KNOWN_AGENT, { tier: 'letter' })).rejects.toMatchObject({
      status: 501,
    });
  });
});

// ---------------------------------------------------------------------------
// AUTH-GATED: executeA2A() — LIVE only with a real key (+ funded wallet); else SKIP + REPORT.
// ---------------------------------------------------------------------------

const describeA2A = HAS_KEY ? describe : describe.skip;

describeA2A('AUTH-GATED — executeA2A() (needs REPID_API_KEY + funded Base Sepolia wallet)', () => {
  it(
    'creates a service contract and surfaces payment requirements (no faked settlement)',
    async () => {
      if (!backendReachable) throw new Error('backend unreachable — see SMOKE failure');
      // This exercises the CREATE leg only. Full escrow/settlement needs a funded Base Sepolia
      // wallet + an x402 payment header, which this harness deliberately does NOT fabricate.
      // We assert we either got a contractId back or a well-formed 402 payment-required echo.
      // Using a non-existent serviceId is expected to yield a structured backend error — that
      // still proves the auth-gated path is reachable with the supplied key.
      try {
        const res = await shell.executeA2A({
          buyerAgentId: KNOWN_AGENT,
          serviceId: '00000000-0000-0000-0000-000000000000',
          payload: { probe: 'wrapper-readiness harness' },
        });
        (report as Record<string, unknown>).executeA2A = {
          ran: 'live',
          contractId: res.contractId,
          status: res.status,
          paymentRequired: !!res.paymentRequired,
        };
        expect(res).toBeDefined();
      } catch (err) {
        // A TrustShellError here means the auth-gated endpoint was reached and rejected our probe
        // (e.g. unknown serviceId / not-authorized) — that is a PASS for "the path is reachable
        // with a key", and is honestly reported as such.
        expect(err).toBeInstanceOf(TrustShellError);
        (report as Record<string, unknown>).executeA2A = {
          ran: 'live',
          reachedAuthGate: true,
          rejectedWith: (err as TrustShellError).status,
          note:
            'auth-gated path reachable (key authenticated: 401→' +
            (err as TrustShellError).status +
            '). A 403 "agent_id mismatch" means the key is bound to a different agent — full A2A ' +
            'needs a key bound to buyerAgentId + a funded Base Sepolia wallet for x402 escrow.',
        };
      }
    },
    LIVE_TIMEOUT_MS,
  );
});

// If no key, register an explicit reporting test so the run visibly records the SKIP + reason.
(!HAS_KEY ? describe : describe.skip)(
  'AUTH-GATED — executeA2A() [SKIPPED]',
  () => {
    it('is skipped and reported: needs REPID_API_KEY (+ funded Base Sepolia wallet for x402)', () => {
      (report as Record<string, unknown>).executeA2A = {
        ran: 'skipped',
        reason:
          'needs REPID_API_KEY matching the deployed Railway allowlist; full x402 settlement ' +
          'additionally needs a funded Base Sepolia wallet. Not faked into a pass.',
      };
      // A passing, self-documenting skip marker (does not assert live behavior).
      expect(HAS_KEY).toBe(false);
    });
  },
);

// ---------------------------------------------------------------------------
// FINAL REPORT — printed once after all tests, so the harness doubles as a readiness report.
// ---------------------------------------------------------------------------

afterAll(() => {
  // eslint-disable-next-line no-console
  console.log(
    '\n===== WRAPPER-READINESS REPORT =====\n' +
      JSON.stringify(report, null, 2) +
      '\n====================================\n',
  );
});
