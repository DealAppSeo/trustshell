/**
 * A PAI in one file a person can carry to another browser: what it remembers, its public ID with
 * the key that speaks for it, and any receipts an outside checker signed for it.
 *
 * INTEGRITY, NOT SECRECY. The file carries a SHA-256 of its own contents. A file that was cut short,
 * edited by hand or damaged in transit is refused on the way in, with a reason, and nothing is
 * loaded from it. The hash does not hide anything and does not prove who made the file: anyone can
 * read it, and anyone could make a new file with a matching hash. What nobody can fake is the part
 * that matters to other people, the public record: that lives on the engine under the public ID and
 * is read from there after a restore, not from this file.
 *
 * THE KEY. `agent.apiKey` is the only copy of the credential that lets this browser speak as the
 * PAI (the engine shows it once). It travels in plain text for the reason lib/portable.ts gives, and
 * the file says so in its first lines, unless the person sets a passphrase: lockExport then encrypts
 * the whole file. The passphrase is never stored, so a locked file with a lost passphrase is lost.
 */
import { exportProfile, parseProfile, type PaiProfile } from './pai-profile';
import { receiptOf, type SignedReceipt } from './pai-receipt';
import { getCryptoKey } from './vault';
import { readTurns, type ChatTurn } from './pai-chat';

export const PAI_EXPORT_FORMAT = 'trustshell.pai';
export const PAI_EXPORT_VERSION = 1;
export const PAI_EXPORT_WARNING =
  'This file holds what your PAI remembers and the key for its public ID, in plain text. Anyone holding it can read your answers and act as your PAI. Keep it like a password.';

export interface ExportAgent { id: string; apiKey?: string; createdAt: number }
export interface PaiExport {
  format: typeof PAI_EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  _warning: string;
  body: { profile: PaiProfile; agent: ExportAgent | null; receipts: SignedReceipt[]; /** Only when the person asked for the chat to be remembered. */ chat?: ChatTurn[] };
  /** Lower-case hex SHA-256 of canonical(body). */
  sha256: string;
}

/** Keys sorted at every level, no spaces: one byte string for one value, whatever order it was built in. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function buildPaiExport(profile: PaiProfile, agent: ExportAgent | null, receipts: SignedReceipt[], chat: ChatTurn[] | null = null, now: Date = new Date()): Promise<string> {
  const body = { profile, agent: agent ? { id: agent.id, ...(agent.apiKey ? { apiKey: agent.apiKey } : {}), createdAt: agent.createdAt } : null, receipts, ...(chat ? { chat } : {}) };
  const file: PaiExport = { format: PAI_EXPORT_FORMAT, version: PAI_EXPORT_VERSION, exportedAt: now.toISOString(), _warning: PAI_EXPORT_WARNING, body, sha256: await sha256Hex(canonical(body)) };
  return JSON.stringify(file, null, 2);
}

export type Imported =
  | { ok: true; profile: PaiProfile; agent: ExportAgent | null; receipts: SignedReceipt[]; chat: ChatTurn[] | null; checked: boolean }
  | { ok: false; error: string };

const AGENT_ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Text in, a PAI or a reason out. A file in this format must match its own hash or it is refused
 * whole. A plain profile saved before 2026-12-04 has no hash: it still loads, as `checked: false`,
 * and the page says it could not be checked.
 */
export async function parsePaiExport(text: string): Promise<Imported> {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'That file could not be read. Pick the .json file this page downloaded.' }; }
  const f = raw as Partial<PaiExport> | null;
  if (!f || typeof f !== 'object' || f.format !== PAI_EXPORT_FORMAT) {
    const old = parseProfile(text);
    return old.ok ? { ok: true, profile: old.profile, agent: null, receipts: [], chat: null, checked: false } : { ok: false, error: old.error };
  }
  if (f.version !== PAI_EXPORT_VERSION) return { ok: false, error: 'That backup was made by a newer version of this page. Reload the page and try again.' };
  if (!f.body || typeof f.body !== 'object' || typeof f.sha256 !== 'string') return { ok: false, error: 'That backup is missing a part. Nothing was loaded.' };
  if ((await sha256Hex(canonical(f.body))) !== f.sha256) return { ok: false, error: 'That backup was changed or damaged after it was made: its contents do not match its own fingerprint. Nothing was loaded.' };
  const p = parseProfile(exportProfile(f.body.profile));
  if (!p.ok) return { ok: false, error: p.error };
  const a = f.body.agent;
  if (a !== null && !(a && typeof a.id === 'string' && AGENT_ID.test(a.id) && (a.apiKey === undefined || (typeof a.apiKey === 'string' && a.apiKey.length <= 200)) && Number.isFinite(a.createdAt))) {
    return { ok: false, error: 'That backup has a public ID this page cannot read. Nothing was loaded.' };
  }
  const agentId = a?.id ?? p.profile.agentId;
  // The fingerprint only shows the file was not damaged; anyone can recompute it. So each receipt must
  // still be in the one known shape and name this ID, or it is dropped (never drawn, never stored).
  const receipts = (Array.isArray(f.body.receipts) ? f.body.receipts : []).flatMap((r) => receiptOf(r, agentId) ?? []).slice(0, 50);
  return { ok: true, profile: { ...p.profile, agentId }, agent: a ?? null, receipts, chat: f.body.chat === undefined ? null : readTurns(f.body.chat), checked: true };
}

export const PAI_LOCKED_FORMAT = 'trustshell.pai-locked';
export const MIN_PASSPHRASE = 12;
const LOCK_ITERATIONS = 600_000;
const MAX_LOCKED_CHARS = 2_000_000;
const toB64 = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The export, encrypted: AES-256-GCM under a key stretched from the passphrase, fresh salt and IV each time. */
export async function lockExport(text: string, passphrase: string): Promise<string> {
  if (passphrase.length < MIN_PASSPHRASE) throw new Error('passphrase too short');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await getCryptoKey(passphrase, salt, LOCK_ITERATIONS), new TextEncoder().encode(text));
  return JSON.stringify({ format: PAI_LOCKED_FORMAT, version: 1, _note: 'A locked PAI backup. Load it on /my-pai with its passphrase. Nobody can open it without that, TrustShell included.', salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(data)) }, null, 2);
}

export function isLocked(text: string): boolean {
  try { return JSON.parse(text)?.format === PAI_LOCKED_FORMAT; } catch { return false; }
}

/** The export inside a locked file, for parsePaiExport to check as usual; or null. A wrong passphrase and a changed file look the same, and the page says so. */
export async function unlockExport(text: string, passphrase: string): Promise<string | null> {
  try {
    if (text.length > MAX_LOCKED_CHARS) return null;
    const f = JSON.parse(text);
    if (f.format !== PAI_LOCKED_FORMAT || f.version !== 1) return null;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(f.iv) }, await getCryptoKey(passphrase, fromB64(f.salt), LOCK_ITERATIONS), fromB64(f.data));
    return new TextDecoder().decode(plain);
  } catch { return null; }
}
