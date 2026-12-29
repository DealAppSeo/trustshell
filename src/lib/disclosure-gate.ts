/**
 * DISCLOSURE GATE: which private fact may go to which outside model, decided in code before anything is sent.
 * ---------------------------------------------------------------------------------------------------------
 * The owner's private facts live in a local vault (id -> value). A request names a destination and an
 * owner-approved template whose {{slots}} are fact ids. The gate renders the payload itself, so the caller never
 * hands it loose text. DEFAULT DENY: an unlisted destination, template or fact is refused, and so is anything the
 * gate cannot read (a bad policy, a broken ledger, an expired policy).
 *
 *   fields            the fact ids this destination may be given. No other slot is filled, and the scan refuses text in which it
 *                     recognises another fact's value. The scan is incomplete: `not_scanned` lists the
 *                     facts it had no searchable form for (granted slots and `documents` are left out of it by design).
 *   templates         sha256 of each approved template. A model's own words are never an approved template.
 *   max_chars         per request. max_total_chars: over every request to this destination, retries included.
 *   observers         destinations that count as one reader (same company, or behind one shared router). No overlaps.
 *   never_together    sets of facts that no one observer may hold all of, over the life of the ledger.
 *   documents         facts that are prepared working texts. They still need a grant, but the scan does not look for their
 *                     wording in other texts: two leases share sentences, and that is not a leak. Never list a secret here.
 *   names             facts that leak by any one word: people and firms ("Reed" gives away "Dana Reed").
 *
 * REPUTATION IS NOT AN INPUT. There is no RepID field, and an unknown key in a policy or request is refused, so a
 * score can never widen what the owner allowed.
 *
 * A fact id the vault does not hold is refused when the gate is built: a typo in a rule would quietly switch it off.
 *
 * EVERY DECISION IS A RECORD, written before the payload is released, hash-chained like Guard's. It names fact ids
 * and holds a keyed commitment to the payload, never a value. `opening(seq)` lets the owner show ONE payload to an
 * auditor without exposing the others. Pick fact ids that say nothing private: the record shows them. It also shows the
 * destination, the time and the payload's length, and a length can give away a short answer such as yes or no.
 *
 * WHAT THIS DOES NOT DO.
 *   - It does not judge meaning. An approved fact whose text hints at another one ("back after my operation") passes
 *     the value scan. Default deny keeps such text out only if the owner did not approve it.
 *   - The ledger is checked against a keyed head the store keeps apart from it, which catches changed,
 *     missing, reordered or re-hashed records (not blank lines or spacing). Rolling BOTH back to an older pair, or deleting both, is not caught: keep the head somewhere the
 *     ledger's writer cannot reach.
 *   - It trusts the store to keep what it says it kept; it reads each record back, but cannot see a disk cache.
 *   - It sees only what goes through it. A caller that opens its own connection leaves no record here; compare the
 *     records with an independent log of outgoing requests (`verifyPayload`) to find one.
 *   - A record proves what was decided and for which bytes. It does not prove confidentiality, or what a provider kept.
 *   - Fragments are plain language, not cryptographic secret shares.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { canonicalize, jcsSha256 } from './jcs';

export const DISCLOSURE_POLICY_SCHEMA = 'trustshell.disclosure-policy/1';
export const DISCLOSURE_RECORD_SCHEMA = 'trustshell.disclosure-record/1';

export interface DestinationRule {
  fields: string[];
  templates: string[];
  max_chars: number;
  max_total_chars: number;
}
export interface DisclosurePolicy {
  schema: typeof DISCLOSURE_POLICY_SCHEMA;
  /** unix seconds. At or after it, everything is denied. */
  expires_at: number;
  destinations: Record<string, DestinationRule>;
  observers: string[][];
  never_together: string[][];
  documents: string[];
  names: string[];
}
export interface DisclosureRequest {
  destination: string;
  template: string;
}
export interface DisclosureRecord {
  schema: typeof DISCLOSURE_RECORD_SCHEMA;
  seq: number;
  ts: string;
  destination: string;
  /** The destination and every one grouped with it at the time: later policy changes do not undo what they were told. */
  read_by: string[];
  decision: 'ALLOWED' | 'DENIED';
  /** Codes and fact ids only. */
  reasons: string[];
  /** The facts released, found inside another one included (ALLOWED), or asked for (DENIED). */
  fields: string[];
  /** Facts too short to search for in the text, so the scan says nothing about them. */
  not_scanned: string[];
  /** Keyed and tied to this record's number: a template can hold a private value, so neither a hash nor a repeat may confirm a guess. */
  template: string;
  chars: number;
  /** HMAC of the payload under this record's own key; null when denied (nothing was released). */
  payload_commitment: string | null;
  /** Keyed: a plain hash would let a reader test guesses about what the policy holds. */
  policy_commitment: string | null;
  prev: string | null;
  hash: string;
}
export type DisclosureDecision = { ok: true; payload: string; record: DisclosureRecord } | { ok: false; record: DisclosureRecord };

export const templateHash = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex');
const SLOT = /\{\{([^{}]*)\}\}/g;
const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length > 0);
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const onlyKeys = (o: unknown, keys: string[]): o is Record<string, unknown> =>
  typeof o === 'object' && o !== null && !Array.isArray(o) && Object.keys(o).length === keys.length && keys.every((k) => has(o, k));

/** A plain copy, taken once: getters, toJSON and later edits cannot make what is checked differ from what is used. */
function snapshot(v: unknown): unknown {
  try {
    return JSON.parse(canonicalize(v));
  } catch {
    return null;
  }
}

/** The policy, or null when any part of it is not exactly the shape above. Null denies everything. */
export function parseDisclosurePolicy(input: unknown): DisclosurePolicy | null {
  const v = snapshot(input);
  if (!onlyKeys(v, ['schema', 'expires_at', 'destinations', 'observers', 'never_together', 'documents', 'names'])) return null;
  if (v.schema !== DISCLOSURE_POLICY_SCHEMA || !isCount(v.expires_at) || !isStrings(v.documents) || !isStrings(v.names)) return null;
  const d = v.destinations;
  if (typeof d !== 'object' || d === null || Array.isArray(d)) return null;
  for (const r of Object.values(d)) {
    if (!onlyKeys(r, ['fields', 'templates', 'max_chars', 'max_total_chars'])) return null;
    if (!isStrings(r.fields) || !isStrings(r.templates) || !isCount(r.max_chars) || !isCount(r.max_total_chars)) return null;
  }
  for (const sets of [v.observers, v.never_together]) {
    if (!Array.isArray(sets) || !sets.every((s) => isStrings(s) && s.length > 1)) return null;
  }
  // A name in an observer group that is no destination is a typo that would quietly weaken the rule.
  if (!(v.observers as string[][]).every((g) => g.every((n) => has(d, n)))) return null;
  // Overlapping groups would leave "a with b, b with c" half enforced.
  const grouped = (v.observers as string[][]).flat();
  if (new Set(grouped).size !== grouped.length) return null;
  return v as unknown as DisclosurePolicy;
}

// ── the value scan: a second layer, for a fact hiding inside an approved one ──────────────────────────────────────

const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;
// ponytail: the Cyrillic and Greek letters that look Latin. The full Unicode confusables table when one of the others gets through.
const LOOKALIKE: Record<string, string> = { '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0445': 'x', '\u0443': 'y', '\u0456': 'i', '\u0455': 's', '\u0501': 'd', '\u043a': 'k', '\u043c': 'm', '\u0442': 't', '\u043d': 'h', '\u0432': 'b', '\u03b1': 'a', '\u03bf': 'o', '\u03bd': 'v', '\u03b9': 'i', '\u03c1': 'p' };
const clean = (s: string): string =>
  s.normalize('NFKD').replace(/\p{M}/gu, '').replace(INVISIBLE, '').toLowerCase().replace(/[^\x00-\x7f]/g, (c) => LOOKALIKE[c] ?? c);
const compact = (s: string): string => s.replace(/[^\p{L}\p{N}]/gu, '');

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function words(n: number): string {
  if (n >= 1e6) return words(Math.floor(n / 1e6)) + 'million' + words(n % 1e6);
  if (n >= 1000) return words(Math.floor(n / 1000)) + 'thousand' + words(n % 1000);
  if (n >= 100) return ONES[Math.floor(n / 100)] + 'hundred' + words(n % 100);
  return n < 20 ? ONES[n]! : TENS[Math.floor(n / 10)]! + ONES[n % 10]!;
}

/**
 * A value made of digits, as a number and not as loose text: "$61,500.00" and "6 1 5 0 0" are 61500; "$615,000", "161500"
 * and "$615.00" are other amounts. "61,500.75" is refused too: it gives 61500 away to within a dollar. A decimal value keeps
 * its point, so 37.5 is not 3.75. Null when the value holds letters or is too short.
 */
function digitsMatcher(value: string): ((text: string) => boolean) | null {
  const raw = clean(value).trim();
  const whole = raw.replace(/(?<=\d)\.0+(?=\D*$)/, '');
  const v = compact(whole).length < 3 ? raw : whole; // "$25.00" is searchable only with its zeros
  const digits = compact(v);
  if (!/^\d{3,}$/.test(digits)) return null;
  const spaced = (d: string) => [...d].join('[^\\p{L}\\p{N}]{0,3}');
  const START = '(?<!\\d)(?<!\\d\\.)(?<!\\d,(?=\\d{3}(?!\\d)))';
  // "$3.75 million" is not 3.75.
  const END = '(?!\\d)(?!(?:\\.\\d+)?(?:[km]|[\\s-]*(?:mn|bn|thousand|million|billion))(?![\\p{L}\\p{N}]))'; // "500 m" may be metres
  // Whatever its format, the value as the owner typed it is always looked for.
  const typed = new RegExp(`${START}${/\d[^]*\d/.exec(raw)![0].replace(/[^\p{L}\p{N}]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`)}(?![.,]?\\d)${END}`, 'u');
  const dec = /^\D*(\d[\d,\s]*)\.(\d+)\D*$/.exec(v);
  if (dec) {
    const re = new RegExp(`${START}${spaced(compact(dec[1]!))}\\s*\\.\\s*${spaced(dec[2]!.replace(/0+$/, '') || dec[2]!)}0*${END}`, 'u');
    return (text) => typed.test(text) || re.test(text);
  }
  const seq = (d: string) => new RegExp(`${START}${spaced(d)}(?![.,]\\d{3}(?!\\d))${END}`, 'gu');
  // Backwards only from five digits on: 516 is an ordinary number, not 615 in disguise.
  const res = [seq(digits), ...(digits.length >= 5 ? [seq([...digits].reverse().join(''))] : [])];
  // One point followed by other than three digits is a decimal point, so the digits around it are not one whole number.
  const cents = (m: string) => /^[\d,\s]*\d\.(?!\d{3}$)\d+$/.test(m);
  return (text) => typed.test(text) || res.some((re) => [...text.matchAll(re)].some((m) => !cents(m[0])));
}

/** A value with letters, compacted, forwards and backwards. Empty: all digits, or too short to search for. */
function forms(value: string): string[] {
  const c = compact(clean(value));
  return c.length < 3 || /^\d+$/.test(c) ? [] : [c, [...c].reverse().join('')]; // digits: digitsMatcher
}

const NUMBER_WORDS = [...ONES, ...TENS, 'hundred', 'thousand', 'million'].filter(Boolean);
const NUMBER_WORD = new RegExp(`^(?:${NUMBER_WORDS.sort((a, b) => b.length - a.length).join('|')})+$`);
/** Whole amounts written out: "one hundred" is not in "one hundred thousand". */
function spelledAmounts(text: string): string[] {
  const out: string[] = [];
  for (const phrase of text.replace(/(?<=thousand|million),/g, ' ').split(/[^\p{L}\p{N}\s-]+/u)) {
    let run = '';
    for (const word of [...phrase.split(/[\s-]+/), '']) {
      if (NUMBER_WORD.test(word)) run += word;
      else if (word !== 'and' || !run) {
        if (run) out.push(run);
        run = '';
      }
    }
  }
  return out;
}

/** "61.5k" and "0.0615 million" for 61500, with the decimal point kept: "615k" is another amount. */
function abbreviations(value: string): RegExp[] {
  const digits = value.replace(/[\s,_$€£]/g, '');
  if (!/^[1-9]\d{3,11}(\.0+)?$/.test(digits)) return [];
  const amount = (n: number, unit: string) => {
    const s = String(n).replace('.', '\\.');
    return new RegExp(`(?<![\\d.])${s}${s.includes('.') ? '0*' : '(?:\\.0+)?'}[\\s-]*(?:${unit})(?![\\p{L}\\p{N}])`, 'u');
  };
  const n = Number(digits);
  return [amount(n / 1000, 'k|thousand'), ...(n >= 1e4 ? [amount(n / 1e6, 'm|mn|million')] : [])];
}

/** The text and what it decodes to: percent, HTML numeric, base64 and hex runs, two levels deep. */
function readings(text: string, depth = 0): string[] {
  const out = [text];
  if (depth >= 2) return out;
  const t = text.replace(INVISIBLE, '');
  const next: string[] = [];
  const pct = t.replace(/(?:%[0-9a-f]{2})+/gi, (m) => Buffer.from(m.replace(/%/g, ''), 'hex').toString('utf8'));
  if (pct !== t) next.push(pct);
  const ent = t.replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi, (m, d: string) => {
    const n = d[0]!.toLowerCase() === 'x' ? parseInt(d.slice(1), 16) : Number(d);
    return n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });
  if (ent !== t) next.push(ent);
  for (const m of t.match(/(?:[0-9a-f]{2}[\s:]?){3,}/gi) ?? []) next.push(Buffer.from(m.replace(/[^0-9a-f]/gi, ''), 'hex').toString('utf8'));
  for (const m of t.match(/[A-Za-z0-9+/_-]{4,}={0,2}/g) ?? []) next.push(Buffer.from(m, 'base64').toString('utf8'));
  for (const n of next) out.push(...readings(n, depth + 1));
  return out;
}

const RUN = 6;
/** Fact ids (not in `skip`) whose value appears in `text`, and the ids too short to look for. */
export function scanForFacts(text: string, facts: Readonly<Record<string, string>>, skip: readonly string[], names: readonly string[] = []): { found: string[]; not_scanned: string[] } {
  const cleaned = readings(text).map(clean);
  const compacted = cleaned.map(compact);
  const found: string[] = [];
  const not_scanned: string[] = [];
  for (const [id, value] of Object.entries(facts)) {
    if (skip.includes(id)) continue;
    const fs = forms(value);
    const w = clean(value).match(/[\p{L}\p{N}]+/gu) ?? [];
    const parts = names.includes(id) ? w.filter((part) => part.length >= 2) : [];
    const isIn = digitsMatcher(value);
    if (!fs.length && !parts.length && !isIn) {
      not_scanned.push(id);
      continue;
    }
    const asWord = (f: string, ts: string[]) => {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${f.replace(/[^\p{L}\p{N}]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`)}(?![\\p{L}\\p{N}])`, 'u');
      return ts.some((t) => re.test(t));
    };
    const amount = value.replace(/[\s,_$€£]/g, '');
    // A leading zero means a code, not an amount: "001" is not "one".
    const spelled = /^[1-9]\d{2,11}(\.0+)?$/.test(amount) ? words(Number(amount)) : null;
    // One word must start where a word starts: Paris is in "Parisian" and "P.a.r.i.s", not in "comparison".
    // A name must end there too: "Grant" is not in "granted".
    const oneWord = w.length === 1;
    const spacedOut = (f: string) => new RegExp(`(?<![\\p{L}\\p{N}])${[...f].join('[^\\p{L}\\p{N}]{0,3}')}${names.includes(id) ? '(?![\\p{L}\\p{N}])' : ''}`, 'u');
    // A short form is looked for as a separate word: run together, it would match everywhere.
    const joined = cleaned.map((t) => t.replace(/(?<=\d)[^\p{L}\p{N}]+(?=\d)/gu, ''));
    let hit = parts.some((part) => asWord(part, cleaned)) || (isIn ? cleaned.some(isIn) : fs.length > 0 && asWord(clean(value).trim(), cleaned)) || (spelled !== null && cleaned.some((t) => spelledAmounts(t).includes(spelled))) || abbreviations(value).some((re) => cleaned.some((t) => re.test(t.replace(/(?<=\d),(?=\d)/g, '')))) || fs.some((f) => (f.length < 5 ? asWord(f, joined) : oneWord ? cleaned.some((t) => spacedOut(f).test(t)) : compacted.some((t) => t.includes(f))));
    // A long fact leaks by the sentence, not only whole: any run of six of its words counts.
    for (let i = 0; !hit && i + RUN <= w.length; i += 1) {
      const run = w.slice(i, i + RUN).join('');
      hit = compacted.some((t) => t.includes(run));
    }
    if (hit) found.push(id);
  }
  return { found, not_scanned };
}

// ── the record chain ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Every record in order, or null when a line is unreadable or the chain does not link. The chain alone is unkeyed: it does
 * not catch records missing from the end or a chain rebuilt from scratch. The gate checks the keyed head for those.
 */
export function readDisclosureLedger(text: string): DisclosureRecord[] | null {
  if (text !== '' && !text.endsWith('\n')) return null; // the next record would be glued to the last one
  const out: DisclosureRecord[] = [];
  let prev: string | null = null;
  for (const line of text.split(/\r?\n/).filter((l) => l.trim())) {
    try {
      const r = JSON.parse(line) as DisclosureRecord;
      const { hash, ...body } = r;
      if (r.schema !== DISCLOSURE_RECORD_SCHEMA || r.seq !== out.length + 1 || r.prev !== prev || hash !== jcsSha256(body)) return null;
      prev = hash;
      out.push(r);
    } catch {
      return null;
    }
  }
  return out;
}

const commit = (payload: string, opening: string): string => createHmac('sha256', Buffer.from(opening, 'hex')).update(payload, 'utf8').digest('hex');

/** Is `payload` the exact text this record released? Needs that record's opening, which only the owner can produce. */
export function verifyPayload(record: DisclosureRecord, payload: string, opening: string): boolean {
  if (record.decision !== 'ALLOWED' || record.payload_commitment === null) return false;
  const a = Buffer.from(commit(payload, opening), 'hex');
  const b = Buffer.from(record.payload_commitment, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Where the ledger lives. Both calls are synchronous: a write still in flight is a write that may never happen. */
export interface DisclosureStore {
  read(): { ledger: string; head: string | null };
  /** Store both durably before returning, or throw. Keep `head` apart from the ledger. */
  append(line: string, head: string): void;
}
export interface DisclosureGateOptions {
  policy: unknown;
  /** The private vault. Stays in this process: no value is ever written to a record or a reason. */
  facts: Record<string, string>;
  /** At least 32 bytes, kept by the owner. */
  key: Buffer;
  store: DisclosureStore;
  nowS?: () => number;
}

export class DisclosureGate {
  private readonly policy: DisclosurePolicy | null;
  private readonly facts: Record<string, string>;
  private stopped = false;

  constructor(private readonly o: DisclosureGateOptions) {
    if (o.key.length < 32) throw new Error('disclosure gate: the key must be at least 32 bytes');
    if (!Object.values(o.facts).every((v) => typeof v === 'string')) throw new Error('disclosure gate: every fact must be a string');
    this.policy = parseDisclosurePolicy(o.policy);
    this.facts = { ...o.facts };
    const p = this.policy;
    const named = p ? [...Object.values(p.destinations).flatMap((d) => d.fields), ...p.never_together.flat(), ...p.documents, ...p.names] : [];
    const unknown = [...new Set(named)].filter((id) => !has(this.facts, id));
    if (unknown.length) throw new Error(`disclosure gate: the policy names facts the vault does not hold: ${unknown.join(', ')}`);
  }

  private mac(kind: string, text: string): string {
    return createHmac('sha256', this.o.key).update(`trustshell.disclosure-${kind}/1:${text}`, 'utf8').digest('hex');
  }

  /** The key that opens one record's commitment and no other. */
  opening(seq: number): string {
    return this.mac('opening', String(seq));
  }

  private history(): DisclosureRecord[] {
    const { ledger, head } = this.o.store.read();
    const records = this.stopped ? null : readDisclosureLedger(ledger);
    const last = records?.[records.length - 1];
    if (!records || head !== (last ? this.mac('head', last.hash) : null)) {
      throw new Error('disclosure gate: the ledger is broken; nothing is released until the owner repairs it');
    }
    return records;
  }

  /**
   * Decide, record, and only then return the payload. Call it again for every retry and every fallback: each is
   * another disclosure, to that destination, under that destination's own rule.
   * ponytail: re-reads the whole ledger each time, so gates in one process share it. Two processes need Guard's file lock.
   */
  decide(input: DisclosureRequest): DisclosureDecision {
    // Everything the caller controls is read before the history, so nothing can be decided in between.
    const req = snapshot(input) as DisclosureRequest;
    const now = this.o.nowS?.() ?? Math.floor(Date.now() / 1000);
    const records = this.history();
    const reasons: string[] = [];
    const wellFormed = onlyKeys(req, ['destination', 'template']) && typeof req.destination === 'string' && typeof req.template === 'string';
    if (!wellFormed) reasons.push('REQUEST_MALFORMED');
    const destination = wellFormed ? req.destination : '';
    const template = wellFormed ? req.template : '';
    const p = this.policy;
    if (!p) reasons.push('POLICY_UNREADABLE');
    else if (now >= p.expires_at) reasons.push('POLICY_EXPIRED');
    const rule = p && has(p.destinations, destination) ? p.destinations[destination]! : null;
    if (p && wellFormed && !rule) reasons.push('DESTINATION_NOT_ALLOWED');
    const approved = rule?.templates.includes(templateHash(template)) ?? false;
    if (rule && !approved) reasons.push('TEMPLATE_NOT_APPROVED');

    const readBy = p?.observers.find((g) => g.includes(destination)) ?? [destination];
    const slots = [...new Set([...template.matchAll(SLOT)].map((m) => m[1]!))];
    let payload = '';
    let not_scanned: string[] = [];
    // A slot the vault does not know is somebody's words, perhaps a private value, so the record does not repeat it.
    let fields = slots.filter((s) => has(this.facts, s));
    if (p && rule && approved && !reasons.length) {
      for (const s of slots) {
        if (!has(this.facts, s)) reasons.push('FACT_UNKNOWN');
        else if (!rule.fields.includes(s)) reasons.push(`FACT_NOT_ALLOWED:${s}`);
      }
      if (!reasons.length) {
        payload = template.replace(SLOT, (_m, id: string) => this.facts[id]!);
        const scan = scanForFacts(payload, this.facts, [...slots, ...p.documents], p.names);
        not_scanned = scan.not_scanned;
        for (const id of scan.found) if (!rule.fields.includes(id)) reasons.push(`FACT_INSIDE_TEXT:${id}`);
        // An allowed fact found inside another one was given away too, so it counts below and in the record.
        fields = [...slots, ...scan.found];
        const past = records.filter((r) => r.decision === 'ALLOWED');
        if (payload.length > rule.max_chars) reasons.push('TOO_LONG');
        if (past.filter((r) => r.destination === destination).reduce((a, r) => a + r.chars, 0) + payload.length > rule.max_total_chars) reasons.push('TOTAL_EXCEEDED');
        // Readers grouped at the time of a release share all they had been told by then, and keep it if they are split up later.
        const told = new Map<string, Set<string>>();
        for (const r of past) {
          const all = new Set([...r.fields, ...r.read_by.flatMap((d) => [...(told.get(d) ?? [])])]);
          for (const d of r.read_by) told.set(d, all);
        }
        const held = new Set([...fields, ...readBy.flatMap((d) => [...(told.get(d) ?? [])])]);
        p.never_together.forEach((set, i) => {
          if (set.every((id) => held.has(id))) reasons.push(`NEVER_TOGETHER:${i}`);
        });
      }
    }

    const ok = reasons.length === 0;
    const seq = records.length + 1;
    const body: Omit<DisclosureRecord, 'hash'> = {
      schema: DISCLOSURE_RECORD_SCHEMA,
      seq,
      ts: new Date(now * 1000).toISOString(),
      // What the caller wrote may itself be private, and a plain hash of a short value can be guessed: keyed instead.
      destination: rule ? destination : `unlisted:${this.mac('destination', canonicalize([seq, destination]))}`,
      read_by: rule ? [...readBy] : [], // a copy: the caller gets the record and may edit it
      decision: ok ? 'ALLOWED' : 'DENIED',
      reasons,
      fields,
      not_scanned,
      template: this.mac('template', canonicalize([seq, template])),
      chars: ok ? payload.length : 0,
      payload_commitment: ok ? commit(payload, this.opening(seq)) : null,
      policy_commitment: p ? this.mac('policy', canonicalize(p)) : null,
      prev: records[records.length - 1]?.hash ?? null,
    };
    const record: DisclosureRecord = { ...body, hash: jcsSha256(body) };
    this.stopped = true; // until the write is known to have worked
    const line = canonicalize(record) + '\n';
    const head = this.mac('head', record.hash);
    this.o.store.append(line, head);
    const kept = this.o.store.read();
    if (kept.head !== head || !kept.ledger.endsWith(line)) throw new Error('disclosure gate: the store did not keep the record');
    this.stopped = false;
    return ok ? { ok, payload, record } : { ok, record };
  }
}
