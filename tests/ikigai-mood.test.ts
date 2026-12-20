/**
 * The picture and the tune (lib/ikigai-mood.ts). What must not regress: text stays readable over
 * every color an answer can choose, the same answers make the same thing, and the words that
 * explain it say only what is true of those answers.
 */
import { LOOP, TONE, madeFrom, sceneFor, tuneFor } from '../lib/ikigai-mood';
import type { Anchor, Answers, Paid, Show, Snag } from '../lib/ikigai-path';
import { bannedIn } from '../lib/onboarding';
import { EMPTY_TALK } from '../lib/pai-profile';

const none: Answers = { talk: { ...EMPTY_TALK }, paid: '', snag: '', show: '', anchor: '' };
const full: Answers = { talk: { ...EMPTY_TALK, gives: 'fixing old bikes', asked: 'their phone', who: 'older people', followQ: 'q', followA: 'is it broken?' }, paid: 'no', snag: 'time', show: 'write', anchor: 'night' };
const say = (gives: string): Answers => ({ ...none, talk: { ...EMPTY_TALK, gives } });

/** Relative luminance (WCAG) of an oklch color, and of a hex one. */
const lin = (c: number) => Math.min(1, Math.max(0, c));
function lumOklch(L: number, C: number, h: number) {
  const a = C * Math.cos((h * Math.PI) / 180); const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3; const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3; const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return 0.2126 * lin(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) + 0.7152 * lin(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) + 0.0722 * lin(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
}
const lumHex = (x: string) => [0.2126, 0.7152, 0.0722].reduce((t, w, i) => { const v = parseInt(x.slice(1 + i * 2, 3 + i * 2), 16) / 255; return t + w * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
const contrast = (x: number, y: number) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);

describe('ikigai: the colors', () => {
  it('keep the dimmest text readable over the picture, and dark text readable on the button, at every hue', () => {
    expect(contrast(lumHex('#ffffff'), lumHex('#000000'))).toBeCloseTo(21, 1); // the ruler itself
    for (let h = 0; h < 360; h += 1) {
      for (const back of [TONE.sky, TONE.hill]) expect(contrast(lumHex('#94a3b8'), lumOklch(back[0], back[1], h))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(lumHex('#020617'), lumOklch(TONE.accent[0], TONE.accent[1], h))).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('follow the words, and start from the site color', () => {
    expect(sceneFor(none).hue).toBe(70);
    expect(sceneFor(say('fixing old bikes')).hue).not.toBe(sceneFor(say('cooking')).hue);
    expect(sceneFor(say('zzz')).hue).not.toBe(sceneFor(say('qqq')).hue);
  });
});

describe('ikigai: the picture and the tune', () => {
  it('grow by one hill for each answer', () => {
    expect(sceneFor(none).ridges).toHaveLength(0);
    expect(sceneFor(say('cooking')).ridges).toHaveLength(1);
    expect(sceneFor(full).ridges).toHaveLength(8);
    expect(tuneFor(full).notes.length).toBeGreaterThan(tuneFor(say('fixing old bikes')).notes.length);
  });
  it('are the same for the same answers and different for different ones', () => {
    expect(sceneFor(full)).toEqual(sceneFor({ ...full, talk: { ...full.talk } }));
    expect(tuneFor(full)).toEqual(tuneFor({ ...full, talk: { ...full.talk } }));
    expect(tuneFor(say('cooking soup')).notes).not.toEqual(tuneFor(say('cooking bread')).notes);
    expect(tuneFor(full).bpm).not.toBe(tuneFor({ ...full, snag: 'seen' }).bpm);
  });
  it('stay playable for every combination: in the loop, in hearing range, never loud', () => {
    for (const gives of ['', 'cooking', 'zzz', 'x'.repeat(300)]) for (const snag of ['', 'finish', 'time', 'seen', 'say', 'judge', 'money'] as Snag[])
      for (const show of ['', 'camera', 'voice', 'write', 'behind'] as Show[]) for (const anchor of ['', 'coffee', 'lunch', 'desk', 'night'] as Anchor[]) {
        const t = tuneFor({ ...full, talk: { ...full.talk, gives }, snag, show, anchor });
        expect(t.bpm).toBeGreaterThanOrEqual(55); expect(t.bpm).toBeLessThanOrEqual(125);
        for (const n of t.notes) {
          expect(n.beat).toBeGreaterThanOrEqual(0); expect(n.beat).toBeLessThan(LOOP);
          expect(n.midi).toBeGreaterThanOrEqual(24); expect(n.midi).toBeLessThanOrEqual(100);
          expect(n.gain).toBeLessThanOrEqual(0.4);
        }
      }
  });
  it('are explained only with what the person said', () => {
    expect(madeFrom(none)).toHaveLength(1);
    expect(madeFrom({ ...full, feel: 'orange' }).join(' ')).toMatch(/"fixing old bikes".*9 hills.*never find the time.*left open/);
    for (const paid of ['', 'yes', 'thanked', 'no'] as Paid[]) expect(/paid/.test(madeFrom({ ...full, feel: 'orange', paid }).join(' '))).toBe(paid !== '');
    expect(bannedIn(madeFrom({ ...full, feel: 'orange' }).join(' '))).toEqual([]);
  });
});
