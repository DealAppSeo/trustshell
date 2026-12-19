/**
 * The look and the sound of the /ikigai interview, made from the answers (lib/ikigai-path.ts).
 *
 * Every answer adds one hill to the picture and one part to the tune. The same answers always make
 * the same picture and the same tune. PURE: no model, no request, no stored file. The page draws
 * this (components/ikigai/scene.tsx) and the browser plays it (components/ikigai/use-tune.ts).
 *
 * CONTRAST IS FIXED, HUE IS FREE. Answers choose the hue; lightness is set here and never by an
 * answer, so no answer can make the text unreadable (tests/ikigai-mood.test.ts measures it).
 */
import { kindOf, type Anchor, type Answers, type Feel, type Kind, type Show, type Snag } from './ikigai-path';

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s.trim().toLowerCase()) { h ^= c.codePointAt(0) ?? 0; h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** A repeatable stream of numbers in [0, 1) from a person's words (mulberry32). */
function stream(s: string): () => number {
  let t = hash(s);
  return () => { t = (t + 0x6d2b79f5) | 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

const HUES: Record<Exclude<Kind, ''>, number> = { make: 350, fix: 205, teach: 262, care: 32, order: 155, move: 120 };
/** The site's own amber, until there is an answer to take a color from. */
const START_HUE = 70;
const SNAG_HUE: Record<Exclude<Snag, ''>, number> = { finish: 40, time: 95, seen: 285, say: 220, judge: 320, money: 140 };

/** The answers given so far, in the order they are asked, as [name, words]. */
function given(a: Answers): [string, string][] {
  return ([['gives', a.talk.gives], ['asked', a.talk.asked], ['follow', a.talk.followA], ['paid', a.paid || a.own?.paid || ''], ['who', a.talk.who], ['feel', a.feel || a.own?.feel || ''], ['snag', a.snag || a.own?.snag || ''], ['show', a.show || a.own?.show || ''], ['anchor', a.anchor || a.own?.anchor || '']] as [string, string][])
    .filter(([, v]) => v.trim());
}

export interface Ridge { name: string; d: string; hue: number }
export interface Scene { hue: number; ridges: Ridge[]; light: Anchor }

export const W = 1000;
export const H = 600;
/** Most hills there can be: one for each of the nine answers. */
const MOST = 9;

function ridgePath(words: string, i: number): string {
  const r = stream(words); const n = 5;
  const top = H * 0.5 + (i * H * 0.44) / MOST;
  const ys = Array.from({ length: n + 1 }, () => Math.round(top + (r() - 0.5) * H * 0.2));
  const x = (k: number) => Math.round((k * W) / n);
  let d = `M0 ${H}L0 ${ys[0]}`;
  for (let k = 0; k < n; k += 1) { const m = (x(k) + x(k + 1)) / 2; d += `C${m} ${ys[k]} ${m} ${ys[k + 1]} ${x(k + 1)} ${ys[k + 1]}`; }
  return `${d}L${W} ${H}Z`;
}

export function sceneFor(a: Answers): Scene {
  const all = given(a); const kind = kindOf(a); const first = a.talk.gives.trim() || a.talk.asked.trim();
  const hue = kind ? HUES[kind] : first ? hash(first) % 360 : START_HUE;
  return {
    hue,
    light: a.anchor,
    ridges: all.map(([name, words], i) => ({
      name,
      d: ridgePath(`${name}:${words}`, i),
      hue: name === 'snag' && a.snag ? SNAG_HUE[a.snag] : (hue + Math.round((stream(`${name}:${words}`)() - 0.5) * 70) + 360) % 360,
    })),
  };
}

/** [lightness, chroma] for each role. Text sits on `sky` and `hill`; `accent` carries dark text. */
export const TONE = { sky: [0.17, 0.035], hill: [0.28, 0.06], accent: [0.81, 0.13], bright: [0.6, 0.12] } as const;
export const tone = (role: keyof typeof TONE, hue: number, dim = 0) => `oklch(${(TONE[role][0] - dim).toFixed(3)} ${TONE[role][1]} ${hue})`;

// ---------------------------------------------------------------- the tune

export interface Note { beat: number; midi: number; beats: number; gain: number; part: 'pad' | 'lead' | 'reply' | 'bell' | 'bass' }
export interface Tune { bpm: number; wave: 'sine' | 'triangle' | 'sawtooth'; notes: Note[] }
export const LOOP = 16;

const ROOTS: Record<Exclude<Kind, ''>, number> = { make: 62, fix: 57, teach: 60, care: 65, order: 55, move: 64 };
/** Five-note scales: no two notes in one clash, so any words make something pleasant. */
const BRIGHT = [0, 2, 4, 7, 9]; const DEEP = [0, 3, 5, 7, 10];
const WAVES: Record<Exclude<Show, ''>, Tune['wave']> = { camera: 'sawtooth', voice: 'triangle', write: 'sine', behind: 'sine' };
const PACE: Record<Exclude<Snag, ''>, number> = { finish: 4, time: 16, seen: -12, say: -4, judge: -8, money: 0 };

export function tuneFor(a: Answers): Tune {
  const kind = kindOf(a); const first = a.talk.gives.trim() || a.talk.asked.trim();
  const root = (kind ? ROOTS[kind] : first ? 55 + (hash(first) % 11) : 60) - (a.show === 'behind' ? 5 : 0);
  const scale = kind === 'fix' || kind === 'care' ? DEEP : BRIGHT;
  const at = (step: number) => root + 12 * Math.floor(step / 5) + scale[((step % 5) + 5) % 5];
  const notes: Note[] = [0, 8].flatMap((beat) => [0, 7].map((up) => ({ beat, midi: root - 12 + up, beats: 8, gain: 0.16, part: 'pad' as const })));

  /** A short walk up and down the scale, led by the words. */
  const phrase = (words: string, from: number, start: number, part: 'lead' | 'reply') => {
    const r = stream(words); let step = start + Math.floor(r() * 3);
    for (let beat = from; beat < from + 8;) {
      const beats = r() < 0.35 ? 0.5 : r() < 0.75 ? 1 : 2;
      if (r() > 0.15) notes.push({ beat, midi: at(step), beats, gain: 0.34, part });
      step = Math.max(0, Math.min(9, step + Math.floor(r() * 5) - 2)); beat += beats;
    }
  };
  if (a.talk.gives.trim()) phrase(a.talk.gives, 0, 4, 'lead');
  if (a.talk.asked.trim()) phrase(a.talk.asked, 8, 2, 'reply');
  if (a.talk.followA.trim()) { const r = stream(a.talk.followA); for (const beat of [2.5, 6.5, 10.5, 14.5]) notes.push({ beat, midi: at(10 + Math.floor(r() * 4)), beats: 1.5, gain: 0.13, part: 'bell' }); }
  if (a.talk.who.trim()) { const r = stream(a.talk.who); for (const beat of [0, 4, 8, 12]) notes.push({ beat, midi: at(Math.floor(r() * 4)) - 24, beats: 3.5, gain: 0.4, part: 'bass' }); }
  // Paid comes home, thanked rests one step short of home, not yet is left open.
  if (a.paid) notes.push({ beat: 15, midi: at(a.paid === 'yes' ? 5 : a.paid === 'thanked' ? 3 : 6), beats: 1, gain: 0.3, part: 'bell' });

  const bpm = 88 + (kind === 'move' ? 10 : kind === 'care' ? -8 : 0) + (a.snag ? PACE[a.snag] : 0) + (a.anchor === 'night' ? -12 : a.anchor === 'coffee' ? 4 : 0);
  return { bpm, wave: a.show ? WAVES[a.show] : 'triangle', notes };
}

// ------------------------------------------------ nothing changes until they are asked

const FEELS: Record<Exclude<Feel, ''>, { hue: number; wave: Tune['wave']; bpm: number }> = {
  orange: { hue: 55, wave: 'triangle', bpm: 0 }, blue: { hue: 235, wave: 'sine', bpm: -10 }, green: { hue: 145, wave: 'triangle', bpm: 8 },
  pink: { hue: 350, wave: 'sawtooth', bpm: 4 }, purple: { hue: 300, wave: 'sine', bpm: -6 },
};
const NAMED: Record<string, number> = { red: 25, orange: 55, yellow: 95, green: 145, teal: 185, blue: 235, purple: 300, pink: 350 };
const NOTHING: Answers = { talk: { gives: '', asked: '', who: '', change: '', followQ: '', followA: '' }, paid: '', snag: '', show: '', anchor: '' };

export const answeredFeel = (a: Answers) => !!(a.feel || a.own?.feel?.trim());

/** Part of the way round the color wheel, the short way. */
const turn = (from: number, to: number, t: number) => Math.round(from + ((((to - from) % 360) + 540) % 360 - 180) * t + 360) % 360;

/**
 * The picture and the tune to show. `level` 0 is the starting look, whatever was answered; 1 is
 * theirs; between is part of the way, so the change arrives over more than one screen. PURE.
 */
export function lookAt(a: Answers, level: number): { scene: Scene; tune: Tune } {
  const scene = sceneFor(a); const base = tuneFor(NOTHING);
  const t = answeredFeel(a) ? Math.max(0, Math.min(1, level)) : 0;
  const chosen = a.feel ? FEELS[a.feel] : null;
  const words = a.own?.feel?.trim().toLowerCase() ?? '';
  const named = Object.keys(NAMED).find((c) => words.includes(c));
  const hue = chosen ? chosen.hue : named ? NAMED[named] : words ? hash(words) % 360 : START_HUE;
  const shift = hue - scene.hue;
  const look: Scene = { ...scene, hue: turn(START_HUE, hue, t), ridges: scene.ridges.map((r) => ({ ...r, hue: turn(START_HUE, (r.hue + shift + 360) % 360, t) })) };
  if (t === 0) return { scene: look, tune: base };
  const own = tuneFor(a);
  const full: Tune = { ...own, wave: chosen?.wave ?? own.wave, bpm: own.bpm + (chosen?.bpm ?? 0) };
  if (t === 1) return { scene: look, tune: full };
  // Part way: the pace and the drone move toward theirs, and their melody comes in softly.
  const pads = base.notes.map((n, i) => ({ ...n, midi: Math.round(n.midi + (full.notes[i].midi - n.midi) * t) }));
  const melody = full.notes.filter((n) => n.part !== 'pad').map((n) => ({ ...n, gain: n.gain * t }));
  return { scene: look, tune: { bpm: Math.round(base.bpm + (full.bpm - base.bpm) * t), wave: base.wave, notes: [...pads, ...melody] } };
}

/** Where the picture and the tune came from, in plain words. Only what is true of these answers. PURE. */
export function madeFrom(a: Answers): string[] {
  const q = (s: string) => { const t = s.trim().replace(/\s+/g, ' ').replace(/[.!?,;:]+$/, ''); return `"${t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t}"`; };
  const n = given(a).length; const first = a.talk.gives.trim() || a.talk.asked.trim();
  if (!n) return ['You skipped every question, so this is the plain version everyone starts with.'];
  const pace = a.snag === 'time' ? 'The tune is quick, because you never find the time.' : a.snag === 'seen' ? 'The tune is slow and quiet, because you hate being seen or heard.' : a.snag === 'judge' ? 'The tune takes its time, because other people\'s opinions weigh on you.' : '';
  const end = a.paid === 'yes' ? 'The last note comes home, because someone has already paid you.' : a.paid === 'thanked' ? 'The last note stops just short of home: thanked, but not paid yet.' : a.paid === 'no' ? 'The last note is left open, because nobody has paid you yet.' : '';
  return [
    answeredFeel(a) ? `The color comes from your answer about color and music.${first ? ` The key comes from ${q(first)}.` : ''}`
      : 'The color and the tune stayed as they started, because you skipped that question.',
    `There ${n === 1 ? 'is one hill, for the one answer' : `are ${n} hills, one for each answer`} you gave.`,
    ...(answeredFeel(a) ? [pace, end] : []),
  ].filter(Boolean);
}
