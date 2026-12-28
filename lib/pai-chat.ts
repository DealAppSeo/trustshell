/**
 * A chat a person asked their PAI to remember, kept in THIS BROWSER and in the backup file they
 * download, so they can come back and carry on. Off until they turn it on; turning it off deletes it.
 *
 * Nothing here opens a socket. The page still sends the latest turns with each new message
 * (lib/agent-rules.ts composeHistory), which is how the model can follow; that is the page's to say.
 */
import { containsSecret } from '../src/memory/redact';
import type { Store } from './pai-profile';

export const CHAT_KEY = 'trustshell.pai-chat.v1'; // starts with `trustshell`, so "Delete everything" clears it
/** Newest win. Only about 2,000 characters are sent with a message; the rest is for the person to read. */
export const MAX_TURNS = 40;
export const MAX_TURN_TEXT = 4000;

/** `hal` and `unscored` travel with an answer so a vetoed or unchecked one never comes back looking checked. */
export interface ChatTurn { role: 'you' | 'pai'; text: string; hal?: string; unscored?: string }

const short = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 300;

/** Any value in, only well-formed turns out, copied field by field. Used on storage and on a loaded backup. */
export function readTurns(v: unknown): ChatTurn[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((t): ChatTurn[] => {
    if (!t || (t.role !== 'you' && t.role !== 'pai') || typeof t.text !== 'string' || !t.text.trim()) return [];
    return [{ role: t.role, text: t.text.slice(0, MAX_TURN_TEXT), ...(short(t.hal) ? { hal: t.hal } : {}), ...(short(t.unscored) ? { unscored: t.unscored } : {}) }];
  }).slice(-MAX_TURNS);
}

/** The remembered chat of this PAI, or null when remembering is off (or was on for another PAI). */
export function loadChat(store: Store | null | undefined, agentId: string): ChatTurn[] | null {
  try {
    const v = JSON.parse(store?.getItem(CHAT_KEY) ?? 'null');
    return v && agentId && v.agentId === agentId ? readTurns(v.turns) : null;
  } catch { return null; }
}

/** false means it was NOT saved, and the page must say so. A turn that holds something shaped like a key is left out. */
export function saveChat(store: Store | null | undefined, agentId: string, turns: readonly ChatTurn[]): boolean {
  try {
    if (!store || !agentId) return false;
    store.setItem(CHAT_KEY, JSON.stringify({ agentId, turns: readTurns(turns.filter((t) => !containsSecret(t.text))) }));
    return true;
  } catch { return false; }
}

/** false means it may still be there. */
export function forgetChat(store: Store | null | undefined): boolean {
  try { if (!store) return false; store.removeItem(CHAT_KEY); return true; } catch { return false; }
}
