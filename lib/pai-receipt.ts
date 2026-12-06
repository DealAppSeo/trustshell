/**
 * Earned trust needs a checker the person does not control. This file is the browser's side of
 * that: it creates the PAI's public ID, reads its public record, and (only when switched on) asks
 * the engine's own checker to repeat a correction and sign a receipt for it.
 *
 * WHAT COUNTS AND WHAT DOES NOT. A check done in this browser, a saved lesson, a check-in or a demo
 * is private progress: the person's own device said so. None of it is sent anywhere and none of it
 * is trust anyone else should rely on. Only a receipt signed by the engine's checker is shown as
 * verified work, and a score is shown as changed only when the engine says it applied a change.
 *
 * THE OUTSIDE CHECKER IS OFF UNLESS THE BUILD TURNS IT ON (NEXT_PUBLIC_PAI_VERIFIER=1). Asking it
 * sends both drafts and the pasted context to the engine, so the button is not drawn at all until
 * the engine side exists and is switched on; a button that sent private text to an endpoint that
 * only answers "disabled" would cost the person something and give them nothing.
 *
 * FAIL CLOSED. A timeout, a limit, a refusal or an answer in a shape this file does not know is
 * `not-checked`: no receipt, no score line, and the person's work stays where it was.
 */
import { REPID_ENGINE_URL, engineFetch } from './repid-engine';

export const VERIFIER_ON = process.env.NEXT_PUBLIC_PAI_VERIFIER === '1';
export const CORRECTIONS_PATH = '/api/v1/pai/corrections';
export const VERIFY_TIMEOUT_MS = 12_000;

// --- the public ID -------------------------------------------------------------------------------

export type Created = { ok: true; id: string; apiKey?: string } | { ok: false; why: 'limit' | 'unreachable' | 'refused' | 'no_engine' };

/**
 * Register a public ID for a new PAI. The name sent is random: the name the person chose, and
 * everything else they said, stays in their browser.
 */
export async function createPaiId(random: () => string = () => crypto.randomUUID(), tries = 2): Promise<Created> {
  if (!REPID_ENGINE_URL) return { ok: false, why: 'no_engine' };
  try {
    const res = await engineFetch(`${REPID_ENGINE_URL}/api/v1/agents/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `pai-${random().replace(/[^a-z0-9]/gi, '').slice(0, 10).toLowerCase()}`,
        description: 'Personal AI created in the browser.',
        constitution_text: 'I advise and draft. I never act for my person. I say when I am unsure.',
        origin: 'Site',
      }),
    }, 15_000);
    if (res.status === 429) return { ok: false, why: 'limit' };
    const data = await res.json().catch(() => ({}));
    if (!res.ok || typeof data.agent_id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(data.agent_id)) return { ok: false, why: 'refused' };
    return { ok: true, id: data.agent_id, ...(typeof data.api_key === 'string' ? { apiKey: data.api_key } : {}) };
  } catch {
    // Seen live on 2026-12-05: the first call failed in the browser and the second, seconds later,
    // worked. One retry, only when no answer arrived at all; an answer of any kind is final.
    return tries > 1 ? createPaiId(random, tries - 1) : { ok: false, why: 'unreachable' };
  }
}

// --- the public record ---------------------------------------------------------------------------

export interface PublicEvent { type: string; at: string; before: number; after: number }
export type PublicRecord =
  // historyRead is false when the score came back but the history did not, or came back in a shape this
  // file does not know. An empty list then means "not read", never "no work".
  | { state: 'read'; score: number; tier: string; events: PublicEvent[]; historyRead: boolean }
  | { state: 'not-checked'; reason: string };

/** Event types that are bookkeeping for a new ID, not work anyone checked. */
const NOT_WORK = new Set(['GENESIS']);
export const earned = (events: readonly PublicEvent[]): PublicEvent[] => events.filter((e) => !NOT_WORK.has(e.type) && e.after !== e.before);
/**
 * Score changes split by whether this file knows who checked them. ONE place decides it, for the record
 * card and the public page: "checked" is claimed only for a type listed in EVENT_WORDS.
 */
export function sortWork(events: readonly PublicEvent[]): { checked: PublicEvent[]; other: number } {
  const moved = earned(events);
  // Own keys only: a type named "toString" must not find the object's inherited property and pass as known.
  const checked = moved.filter((e) => Object.prototype.hasOwnProperty.call(EVENT_WORDS, e.type));
  return { checked, other: moved.length - checked.length };
}

/** The words for an event type a person can read. Unknown types are shown as sent, never guessed at. */
export const EVENT_WORDS: Record<string, { category: string; verifier: string }> = {
  PAI_CORRECTION_VERIFIED: { category: 'Draft correction', verifier: "The engine's date checker" },
  GENESIS: { category: 'ID created', verifier: 'None: this is not checked work' },
};

/**
 * The score and the public history for an ID, read from the engine. Only the engine's own safe
 * fields come back (type, time, score before and after): no claim, draft or answer is in them.
 */
export async function readPublicRecord(id: string): Promise<PublicRecord> {
  if (!REPID_ENGINE_URL) return { state: 'not-checked', reason: 'This copy of the site has no engine address.' };
  const base = `${REPID_ENGINE_URL}/api/v1/repid/${encodeURIComponent(id)}`;
  try {
    const res = await engineFetch(base, { cache: 'no-store' }, 10_000);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || typeof data.score !== 'number') return { state: 'not-checked', reason: res.status === 404 ? 'The engine has no record under this ID.' : 'The engine did not return a score.' };
    let events: PublicEvent[] = [];
    let historyRead = false;
    try {
      const h = await engineFetch(`${base}/history`, { cache: 'no-store' }, 10_000);
      const rows = h.ok ? await h.json() : null;
      const list: unknown[] | null = Array.isArray(rows) ? rows : Array.isArray(rows?.history) ? rows.history : Array.isArray(rows?.events) ? rows.events : null;
      // THE ENGINE'S ROW IS { event_type, recorded_at, repid_score, delta_from_previous } (repid-engine
      // src/repid/repid-service.ts RepIDHistoryEntry; read live 2026-12-06). Until that day this reader knew
      // only { created_at, repid_before, repid_after }, a shape the browser suites' stub sends and the engine
      // never has, so every live row was dropped and real checked work could not have shown. Both are read.
      // A row with no delta has an unknown "before", so whether it moved the score cannot be told: it is
      // an unread row, and one unread row makes the whole history unread (below).
      events = (list ?? []).flatMap((r) => {
        const e = (r ?? {}) as Record<string, unknown>;
        const at = typeof e.created_at === 'string' ? e.created_at : e.recorded_at;
        const after = Number.isFinite(e.repid_after) ? (e.repid_after as number) : e.repid_score;
        if (typeof e.event_type !== 'string' || typeof at !== 'string' || !Number.isFinite(after)) return [];
        const before = Number.isFinite(e.repid_before) ? (e.repid_before as number) : Number.isFinite(e.delta_from_previous) ? (after as number) - (e.delta_from_previous as number) : null;
        return before === null ? [] : [{ type: e.event_type, at, before, after: after as number }];
      });
      // A dropped row is an unread row, and so is a list shorter or longer than the count sent with it.
      const counted = rows && !Array.isArray(rows) && typeof rows.count === 'number' ? rows.count === events.length : true;
      historyRead = list !== null && events.length === list.length && counted;
      if (!historyRead) events = []; // a partial history is not shown: nothing may be claimed from half of one
    } catch { /* the score was read; historyRead stays false and the page says the history was not read */ }
    return { state: 'read', score: data.score, tier: typeof data.tier === 'string' ? data.tier : '', events, historyRead };
  } catch { return { state: 'not-checked', reason: 'Could not reach the engine.' }; }
}

/**
 * The public record in words a person who has never heard of RepID can read. Used at the top of the
 * public page, above the developer detail. PURE. It says only what the engine's history supports:
 * a record that was not read says so and claims nothing about the work.
 */
export function plainRecord(rec: PublicRecord): { headline: string; detail: string; work: PublicEvent[] } {
  if (rec.state !== 'read') return { headline: 'Its history was not read just now.', detail: `${rec.reason} Nothing is said here about its work.`, work: [] };
  if (!rec.historyRead) return { headline: 'Its history was not read just now.', detail: `Its score is ${rec.score}. Nothing is said here about its work.`, work: [] };
  const { checked: work, other } = sortWork(rec.events);
  // Events that are not the ID's creation and left the score where it was (a repeat that was not
  // credited, for one). They are not work that counted, and they also mean "nobody checked anything"
  // would be a guess.
  const quiet = rec.events.filter((e) => !NOT_WORK.has(e.type) && e.after === e.before).length;
  const others = (other ? ` The engine also recorded ${other} other score change${other === 1 ? '' : 's'}; this page does not know who checked ${other === 1 ? 'it' : 'them'}.` : '')
    + (quiet ? ` It recorded ${quiet} event${quiet === 1 ? '' : 's'} that did not change the score.` : '');
  if (work.length === 0) {
    return other || quiet
      ? { headline: 'No work this page can call checked.', detail: `Its score is ${rec.score}.${others}`, work }
      : { headline: 'No verified work yet.', detail: `Nobody else has checked anything this helper did. Its score starts at ${rec.score}, like every new one. That is a starting point, not a grade.`, work };
  }
  return { headline: `${work.length} piece${work.length === 1 ? '' : 's'} of checked work.`, detail: `Its score is ${rec.score}.${others}`, work };
}

// --- the outside checker -------------------------------------------------------------------------

/** What the engine signs. It holds fingerprints of the texts, never the texts. */
export interface Receipt {
  schema: string;
  id: string;
  agent_id: string;
  verifier: { id: string; kind: string };
  category: string;
  lesson: string;
  outcome: 'verified' | 'not-verified' | 'not-checked';
  checked_at: string;
  original_sha256: string;
  revised_sha256: string;
  context_sha256: string;
  evidence: { dates_caught: number; dates_fixed: number; dates_still_unconfirmed: number };
  scope: string;
  /** The key that signed it. The signature covers this field, so it is kept exactly as sent. */
  signer: { alg: string; public_key: string; fingerprint: string } | null;
}
export interface SignedReceipt { receipt: Receipt; signature: string | null; signed: boolean }
export type Verified =
  | { state: 'receipt'; signed: SignedReceipt; score: { applied: boolean; delta: number; reason: string } }
  | { state: 'not-checked'; reason: string };

const HEX64 = /^[0-9a-f]{64}$/;
const KEY_HEX = /^0x[0-9a-f]{64}$/;
const isCount = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;

/** A receipt in the one shape this page knows, bound to this ID, or null. PURE. */
export function receiptOf(body: unknown, agentId: string): SignedReceipt | null {
  const b = body as { receipt?: Receipt; signature?: unknown; signed?: unknown } | null;
  const r = b?.receipt;
  if (!r || typeof r !== 'object') return null;
  const ok =
    r.schema === 'repid.pai-correction-receipt/1' && typeof r.id === 'string' && r.id.length > 0 && r.id.length <= 128 && r.agent_id === agentId &&
    typeof r.verifier?.id === 'string' && r.verifier.id.length <= 128 && typeof r.verifier.kind === 'string' && r.category === 'draft-correction' && typeof r.lesson === 'string' &&
    ['verified', 'not-verified', 'not-checked'].includes(r.outcome) && !Number.isNaN(Date.parse(r.checked_at)) &&
    HEX64.test(r.original_sha256) && HEX64.test(r.revised_sha256) && HEX64.test(r.context_sha256) &&
    isCount(r.evidence?.dates_caught) && isCount(r.evidence?.dates_fixed) && isCount(r.evidence?.dates_still_unconfirmed) && typeof r.scope === 'string' && r.scope.length <= 300;
  if (!ok) return null;
  const k = r.signer;
  const signer = k && typeof k === 'object' && k.alg === 'ed25519' && KEY_HEX.test(k.public_key) && KEY_HEX.test(k.fingerprint) ? { alg: k.alg, public_key: k.public_key, fingerprint: k.fingerprint } : null;
  // Signed means the engine said so, sent a signature, and named the key: without the key nobody else can check it.
  const signed = b?.signed === true && typeof b.signature === 'string' && b.signature.length > 0 && b.signature.length <= 256 && signer !== null;
  // Copy the known fields only: nothing else an answer carried is kept or exported.
  return {
    receipt: {
      schema: r.schema, id: r.id, agent_id: r.agent_id, verifier: { id: r.verifier.id, kind: r.verifier.kind }, category: r.category, lesson: r.lesson, outcome: r.outcome, checked_at: r.checked_at,
      original_sha256: r.original_sha256, revised_sha256: r.revised_sha256, context_sha256: r.context_sha256,
      evidence: { dates_caught: r.evidence.dates_caught, dates_fixed: r.evidence.dates_fixed, dates_still_unconfirmed: r.evidence.dates_still_unconfirmed }, scope: r.scope, signer,
    },
    signature: signed ? (b!.signature as string) : null,
    signed,
  };
}

/**
 * Ask the engine's checker to repeat the correction. Sends both drafts and the context; the page
 * says so on the button. Never throws. Anything but a well-formed receipt for this ID is not-checked.
 */
export async function verifyCorrection(agent: { id: string; apiKey?: string }, original: string, revised: string, context: string): Promise<Verified> {
  const no = (reason: string): Verified => ({ state: 'not-checked', reason });
  if (!VERIFIER_ON) return no('The outside checker is not switched on yet.');
  if (!REPID_ENGINE_URL) return no('This copy of the site has no engine address.');
  if (!agent.apiKey) return no('This browser does not hold the key for your PAI, so it cannot ask as your PAI. Load a backup that has it.');
  try {
    const res = await engineFetch(`${REPID_ENGINE_URL}${CORRECTIONS_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${agent.apiKey}` },
      body: JSON.stringify({ original, revised, context, lesson: 'flag-unconfirmed-dates' }),
    }, VERIFY_TIMEOUT_MS);
    if (res.status === 429) return no('The outside checker has had too many requests for now. Try again later.');
    if (res.status === 503) return no('The outside checker is not switched on yet.');
    if (!res.ok) return no('The outside checker refused the request.');
    const body = await res.json().catch(() => null);
    const signed = receiptOf(body, agent.id);
    if (!signed) return no('The outside checker sent an answer this page could not read.');
    if (signed.receipt.outcome === 'not-checked') return no('The outside checker could not decide.');
    const s = (body as { score?: { applied?: unknown; delta?: unknown; reason?: unknown } }).score;
    const applied = s?.applied === true && Number.isFinite(s.delta) && (s.delta as number) !== 0;
    return { state: 'receipt', signed, score: { applied, delta: applied ? (s!.delta as number) : 0, reason: typeof s?.reason === 'string' ? s.reason.slice(0, 200) : '' } };
  } catch (e) {
    return no(e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'The outside checker did not answer in time.' : 'Could not reach the outside checker.');
  }
}
