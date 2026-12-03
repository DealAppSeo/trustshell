/**
 * What a PAI remembers about its person, kept on THAT PERSON'S DEVICE and nowhere else.
 * Nothing here opens a socket. Nothing imports this yet: it is inert until a page uses it.
 *
 * The promise this has to keep: "your PAI remembers you, and you can see and delete all of it."
 * So every field is listed in FIELDS (what "See what I know" shows), every field can be removed
 * one at a time, and an import is refused unless every field is the shape below. A profile is
 * text a person typed: pages must show it as plain text, never as HTML.
 */

export const PROFILE_KEY = 'trustshell.pai-profile.v1';
export const MAX_IMPORT_CHARS = 50_000;
const MAX = { name: 30, short: 80, long: 300, list: 10 } as const;

export interface Habit { kind: 'start' | 'stop'; text: string; cheer: boolean }
export interface PaiProfile {
  v: 1;
  created: string;
  lastVisit: string;
  paiName: string;
  first: string;
  nick: string;
  ais: string[];
  firstJob: string;
  never: string[];
  superpower: string;
  habits: Habit[];
  energy: 'people' | 'alone' | 'skip' | '';
}

/** Every field a person can see and delete, in the order the page lists them. */
export const FIELDS = ['paiName', 'first', 'nick', 'ais', 'firstJob', 'never', 'superpower', 'habits', 'energy'] as const;
export type Field = (typeof FIELDS)[number];

export function emptyProfile(now: Date = new Date()): PaiProfile {
  const t = now.toISOString();
  return { v: 1, created: t, lastVisit: t, paiName: '', first: '', nick: '', ais: [], firstJob: '', never: [], superpower: '', habits: [], energy: '' };
}

/** What the PAI calls the person: the nickname if they gave one, else the first name. */
export function calledName(p: PaiProfile): string {
  return p.nick.trim() || p.first.trim();
}

export type Parsed = { ok: true; profile: PaiProfile } | { ok: false; error: string };

const isText = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max;
const isTextList = (x: unknown): x is string[] => Array.isArray(x) && x.length <= MAX.list && x.every((s) => isText(s, MAX.short));
const isHabit = (x: unknown): x is Habit => {
  const h = x as Habit;
  return !!h && typeof h === 'object' && (h.kind === 'start' || h.kind === 'stop') && isText(h.text, MAX.short) && typeof h.cheer === 'boolean';
};

/**
 * Text in, profile or a reason out. Refuses rather than repairs: a half-understood import that
 * loads would show the person a PAI that "remembers" things they never said.
 */
export function parseProfile(text: string): Parsed {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'There is nothing in that file.' };
  if (text.length > MAX_IMPORT_CHARS) return { ok: false, error: 'That file is too large to be a PAI profile.' };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'That file is not a PAI profile: it could not be read.' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'That file is not a PAI profile.' };
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return { ok: false, error: 'That profile is a version this page does not know.' };
  const bad =
    !isText(r.created, 40) || Number.isNaN(Date.parse(r.created)) ? 'created'
    : !isText(r.lastVisit, 40) || Number.isNaN(Date.parse(r.lastVisit)) ? 'lastVisit'
    : !isText(r.paiName, MAX.name) ? 'paiName'
    : !isText(r.first, MAX.short) ? 'first'
    : !isText(r.nick, MAX.short) ? 'nick'
    : !isTextList(r.ais) ? 'ais'
    : !isText(r.firstJob, MAX.long) ? 'firstJob'
    : !isTextList(r.never) ? 'never'
    : !isText(r.superpower, MAX.long) ? 'superpower'
    : !(Array.isArray(r.habits) && r.habits.length <= MAX.list && r.habits.every(isHabit)) ? 'habits'
    : !(r.energy === 'people' || r.energy === 'alone' || r.energy === 'skip' || r.energy === '') ? 'energy'
    : '';
  if (bad) return { ok: false, error: `That profile has a part this page cannot read: ${bad}.` };
  // Copy only the known fields: an import cannot smuggle anything else into storage.
  const p = emptyProfile();
  return {
    ok: true,
    profile: {
      ...p, created: r.created as string, lastVisit: r.lastVisit as string, paiName: r.paiName as string, first: r.first as string,
      nick: r.nick as string, ais: [...(r.ais as string[])], firstJob: r.firstJob as string, never: [...(r.never as string[])],
      superpower: r.superpower as string, habits: (r.habits as Habit[]).map(({ kind, text: t, cheer }) => ({ kind, text: t, cheer })),
      energy: r.energy as PaiProfile['energy'],
    },
  };
}

/** The text a person downloads. parseProfile(exportProfile(p)) gives p back. */
export function exportProfile(p: PaiProfile): string {
  return JSON.stringify(p, null, 2);
}

/** Forget one thing. Returns a new profile; the caller saves it. */
export function deleteField(p: PaiProfile, field: Field): PaiProfile {
  const blank = emptyProfile();
  return { ...p, [field]: blank[field] };
}

/** The slice of Storage this needs, so a test or a blocked browser can stand in for it. */
export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** null means "nothing saved here", which is also what a cleared or blocked store looks like. */
export function loadProfile(store: Store | null | undefined): PaiProfile | null {
  try {
    const text = store?.getItem(PROFILE_KEY);
    if (!text) return null;
    const parsed = parseProfile(text);
    return parsed.ok ? parsed.profile : null;
  } catch { return null; }
}

/** false means it was NOT saved (storage blocked or full): the page must say so, not pretend. */
export function saveProfile(store: Store | null | undefined, p: PaiProfile): boolean {
  if (!parseProfile(exportProfile(p)).ok) return false;
  try { if (!store) return false; store.setItem(PROFILE_KEY, exportProfile(p)); return true; } catch { return false; }
}

export function deleteAll(store: Store | null | undefined): boolean {
  try { if (!store) return false; store.removeItem(PROFILE_KEY); return true; } catch { return false; }
}
