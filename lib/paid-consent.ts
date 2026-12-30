/**
 * The browser half of D-216 per-question paid consent.
 *
 * THE ENGINE BINDS A DECISION TO THE EXACT QUESTION THAT PRODUCED THE OFFER, so the
 * redemption must repeat that request byte for byte. `questionBinding` on the engine
 * (src/billing/paid-consent.ts) is sha256 over the consent session plus
 *
 *     authorization header · x-agent-gate-token header · agent_id · prompt · task_hint
 *     tier_preference · model · max_tokens · temperature · idempotency_key · paid_provider
 *
 * and `takeDecision` refuses any decision whose binding does not match. That is the
 * feature — a changed question cannot reuse an old approval — and it is also the easiest
 * thing for a caller to get wrong: rebuild the body from component state at approval
 * time, and a value that moved in between (a refreshed gate token, a re-rolled
 * idempotency key, a default filled in late) silently turns into 403 paid_consent_invalid
 * that looks like a consent bug rather than a mismatched hash.
 *
 * So this module does NOT expose "ask" and "approve" as two calls over shared state.
 * `askPaid` captures the request it sent — body AND headers — and hands back closures
 * that resend that captured copy. The caller cannot accidentally send a different
 * question, because it never gets the chance to build one.
 *
 * WHAT THIS MODULE DELIBERATELY NEVER DOES:
 *   - send a provider key, in any request, approved or not. A paid BYOK retry is a
 *     separate decision; the engine discards keys sent up front anyway, and sending
 *     them would hand a credential over before anyone agreed to spend.
 *   - treat an offer's provider or model as the one that was asked for. The engine mints
 *     the offer with its own default model for that provider, so the offer's terms are
 *     the terms — show those, not the request's.
 *   - approve anything by itself. `approve()` exists only to be called from a click.
 */
import { ENGINE_URL, tokenHeader } from './agent-gate';

/** The engine's offer, exactly as it serves it. max_usd is a bound at our rate card, not a quote. */
/**
 * What to print for an offer's ceiling, in dollars.
 *
 * Two rules, in this order:
 *   1. NEVER display less than max_usd. The screen says "at most", so understating the ceiling
 *      misstates the user's exposure. toFixed(2) rounds DOWN and fails this: 0.015 -> "0.01".
 *   2. Be exact on a whole cent. Math.ceil alone fails this, because 0.07 * 100 is
 *      7.000000000000001 in IEEE 754, so a 7c ceiling printed as $0.08. It is value-dependent --
 *      0.29 * 100 is 28.999999999999996 and ceils correctly -- which is the worst kind of wrong.
 *
 * So: snap to the nearest cent when the value already IS one (within float slop), else round up.
 * Found by Codex on #819, which asked for the exact-cent and floating-point cases specifically.
 */
export function ceilingUsd(maxUsd: number): string {
  if (!Number.isFinite(maxUsd) || maxUsd < 0) return '0.00';
  const cents = maxUsd * 100;
  const nearest = Math.round(cents);
  const useCents = Math.abs(cents - nearest) < 1e-9 ? nearest : Math.ceil(cents);
  return (useCents / 100).toFixed(2);
}

export type Offer = {
  id: string;
  provider: string;
  model: string;
  payer: 'user' | 'host';
  max_usd: number;
  max_tokens: number;
  expires_at: number;
};

export type Question = {
  prompt: string;
  agent_id?: string;
  task_hint?: string;
  tier_preference?: string;
  model?: string;
  max_tokens?: number;
  temperature?: number;
  idempotency_key?: string;
  paid_provider?: string;
};

export type Answered = { kind: 'answered'; body: unknown };
export type Offered = {
  kind: 'offered';
  offer: Offer;
  /** Spend. Resends the captured question with approval. */
  approve: () => Promise<Settled>;
  /** Refuse. Resends the captured question with a decline, which also burns the offer. */
  decline: () => Promise<Settled>;
};
export type Failed = { kind: 'failed'; status: number; error: string };
export type Settled = Answered | Failed | { kind: 'declined' };
export type Asked = Answered | Offered | Failed;

/**
 * A consent session the engine will accept: it validates /^[a-f0-9]{32,128}$/ and nothing
 * more, so this is an opaque correlator for one question, not proof of anything.
 */
export function newConsentSession(): string {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function errorOf(body: unknown, fallback: string): string {
  return typeof (body as { error?: unknown })?.error === 'string'
    ? (body as { error: string }).error
    : fallback;
}

/**
 * Ask the engine one question. Free routes answer directly; a paid fallback answers 402
 * with an offer, and nothing is spent until a human clicks.
 */
export async function askPaid(q: Question, session = newConsentSession()): Promise<Asked> {
  // Captured once. Every later request reuses these two objects unchanged — see the note
  // at the top of the file. Reading tokenHeader() again at approval time is the bug.
  const headers: Record<string, string> = { 'content-type': 'application/json', ...tokenHeader() };
  const body: Record<string, unknown> = { ...q, consent_session: session };

  const send = async (extra?: Record<string, unknown>) => {
    const res = await fetch(`${ENGINE_URL}/api/v1/llm/complete`, {
      method: 'POST',
      headers,
      body: JSON.stringify(extra ? { ...body, ...extra } : body),
    });
    let parsed: unknown = null;
    try { parsed = await res.json(); } catch { parsed = null; }
    return { res, parsed };
  };

  const { res, parsed } = await send();
  if (res.ok) return { kind: 'answered', body: parsed };
  if (res.status !== 402) {
    return { kind: 'failed', status: res.status, error: errorOf(parsed, `http_${res.status}`) };
  }

  const offer = (parsed as { offer?: Offer } | null)?.offer;
  if (!offer?.id) {
    return { kind: 'failed', status: 402, error: 'offer_missing' };
  }

  const settle = async (approved: boolean): Promise<Settled> => {
    const { res: r, parsed: p } = await send({ paid_consent: { id: offer.id, approved } });
    if (r.ok) return { kind: 'answered', body: p };
    if (!approved && r.status === 403 && errorOf(p, '') === 'paid_declined') {
      return { kind: 'declined' };
    }
    return { kind: 'failed', status: r.status, error: errorOf(p, `http_${r.status}`) };
  };

  return {
    kind: 'offered',
    offer,
    approve: () => settle(true),
    decline: () => settle(false),
  };
}
