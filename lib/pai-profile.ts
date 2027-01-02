/**
 * What a PAI remembers about its person, kept on THAT PERSON'S DEVICE and nowhere else.
 * Nothing here opens a socket. app/my-pai uses it.
 *
 * The promise this has to keep: "your PAI remembers you, and you can see and delete all of it."
 * So every field is listed in FIELDS (what "See everything you saved" shows), every field can be removed
 * one at a time, and an import is refused unless every field is the shape below. A profile is
 * text a person typed: pages must show it as plain text, never as HTML.
 */

export const PROFILE_KEY = 'trustshell.pai-profile.v1';
export const MAX_IMPORT_CHARS = 50_000;
const MAX = { name: 30, short: 80, long: 300, list: 10, log: 50 } as const;
/** The longest answer the interview keeps. */
export const MAX_ANSWER = MAX.long;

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
  /** The interview, in the person's words. '' is "skipped" or "not kept". */
  talk: Talk;
  /** The working statement the person edited and chose to keep. */
  ikigai: string;
  /** One small thing to try this week. */
  experiment: string;
  /** The one outcome they picked, and what they said would count as progress. */
  outcome: string;
  progress: string;
  /** Rules for an AI that the person approved, one by one. */
  lessons: SavedLesson[];
  /** What they tried, what happened, what they want to change. */
  checkins: Checkin[];
  /** Private progress: checks, lessons and check-ins. Never a draft's text, and never earned trust. */
  log: LogItem[];
  /** The public ID the engine gave this PAI. '' until it has one. It holds none of the answers above. */
  agentId: string;
}
export interface Talk { gives: string; asked: string; who: string; change: string; followQ: string; followA: string }
export interface SavedLesson { text: string; kind: 'dates' | 'note'; at: string }
export interface Checkin { at: string; tried: string; happened: string; change: string }
export interface LogItem { at: string; kind: 'check' | 'lesson' | 'applied' | 'checkin'; verdict: 'pass' | 'veto' | 'not-checked' | ''; note: string }
export const EMPTY_TALK: Talk = { gives: '', asked: '', who: '', change: '', followQ: '', followA: '' };

/** Every field a person can see and delete, in the order the page lists them. */
export const FIELDS = ['paiName', 'first', 'nick', 'ais', 'firstJob', 'never', 'superpower', 'habits', 'energy', 'talk', 'ikigai', 'experiment', 'outcome', 'progress', 'lessons', 'checkins', 'log'] as const;
export type Field = (typeof FIELDS)[number];

export function emptyProfile(now: Date = new Date()): PaiProfile {
  const t = now.toISOString();
  return { v: 1, created: t, lastVisit: t, paiName: '', first: '', nick: '', ais: [], firstJob: '', never: [], superpower: '', habits: [], energy: '', talk: { ...EMPTY_TALK }, ikigai: '', experiment: '', outcome: '', progress: '', lessons: [], checkins: [], log: [], agentId: '' };
}

/** What the PAI calls the person: the nickname if they gave one, else the first name. */
export function calledName(p: PaiProfile): string {
  return p.nick.trim() || p.first.trim();
}

export type Parsed = { ok: true; profile: PaiProfile } | { ok: false; error: string };

const isText = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max;
const isTextList = (x: unknown): x is string[] => Array.isArray(x) && x.length <= MAX.list && x.every((s) => isText(s, MAX.short));
const isDate = (x: unknown): x is string => isText(x, 40) && !Number.isNaN(Date.parse(x));
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const listOf = <T,>(x: unknown, max: number, ok: (v: unknown) => v is T): x is T[] => Array.isArray(x) && x.length <= max && x.every(ok);
const isTalk = (x: unknown): x is Talk => isObj(x) && (Object.keys(EMPTY_TALK) as (keyof Talk)[]).every((k) => isText(x[k], MAX.long));
const isLesson = (x: unknown): x is SavedLesson => isObj(x) && isText(x.text, MAX.long) && (x.kind === 'dates' || x.kind === 'note') && isDate(x.at);
const isCheckin = (x: unknown): x is Checkin => isObj(x) && isDate(x.at) && isText(x.tried, MAX.long) && isText(x.happened, MAX.long) && isText(x.change, MAX.long);
const isLog = (x: unknown): x is LogItem =>
  isObj(x) && isDate(x.at) && ['check', 'lesson', 'applied', 'checkin'].includes(x.kind as string) && ['pass', 'veto', 'not-checked', ''].includes(x.verdict as string) && isText(x.note, MAX.long);
const AGENT_ID = /^[A-Za-z0-9-]{1,64}$/;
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
    // Added 2026-12-04. A backup made before then has none of these, and that is not an error.
    : r.talk !== undefined && !isTalk(r.talk) ? 'talk'
    : (['ikigai', 'experiment', 'outcome', 'progress'] as const).find((k) => r[k] !== undefined && !isText(r[k], k === 'ikigai' ? 400 : MAX.long))
    ?? (r.lessons !== undefined && !listOf(r.lessons, MAX.list, isLesson) ? 'lessons'
    : r.checkins !== undefined && !listOf(r.checkins, MAX.list, isCheckin) ? 'checkins'
    : r.log !== undefined && !listOf(r.log, MAX.log, isLog) ? 'log'
    : r.agentId !== undefined && r.agentId !== '' && !(typeof r.agentId === 'string' && AGENT_ID.test(r.agentId)) ? 'agentId'
    : '');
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
      talk: r.talk ? Object.fromEntries((Object.keys(EMPTY_TALK) as (keyof Talk)[]).map((k) => [k, (r.talk as Talk)[k]])) as unknown as Talk : p.talk,
      ikigai: (r.ikigai as string) ?? '', experiment: (r.experiment as string) ?? '', outcome: (r.outcome as string) ?? '', progress: (r.progress as string) ?? '',
      lessons: ((r.lessons as SavedLesson[]) ?? []).map(({ text: t, kind, at }) => ({ text: t, kind, at })),
      checkins: ((r.checkins as Checkin[]) ?? []).map(({ at, tried, happened, change }) => ({ at, tried, happened, change })),
      log: ((r.log as LogItem[]) ?? []).map(({ at, kind, verdict, note }) => ({ at, kind, verdict, note })),
      agentId: (r.agentId as string) ?? '',
    },
  };
}

/** The text a person downloads. parseProfile(exportProfile(p)) gives p back. */
export function exportProfile(p: PaiProfile): string {
  return JSON.stringify(p, null, 2);
}

/** Add a line of private progress, newest first, keeping the last MAX.log. Returns a new profile. */
export function addLog(p: PaiProfile, item: Omit<LogItem, 'at'>, now: Date = new Date()): PaiProfile {
  return { ...p, log: [{ at: now.toISOString(), ...item, note: item.note.slice(0, MAX.long) }, ...p.log].slice(0, MAX.log) };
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
