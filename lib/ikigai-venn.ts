/**
 * The four ikigai parts as a picture. PURE: geometry, wrapping and the completeness rule.
 *
 * WHY COLOR CARRIES NOTHING HERE. The first draft gave each lobe its own hue, 90 degrees apart,
 * at this page's own fixed lightness and chroma (lib/ikigai-mood.ts TONE.bright). MEASURED
 * 2026-12-30 with the data-viz palette validator across all 24 rotations of the page's hue:
 * 20 of 24 HARD FAIL colour-vision separation, worst pair dE 1.3 at hue 45 -- two of the four lobes
 * are the same colour to a red-green colourblind reader. Normal vision passes at dE 16.2, so the
 * defect is invisible to whoever builds it. The cause is structural, not a bad pick: four hues a
 * quarter-turn apart always put two on the red-green confusion axis, and this page's hue is FREE
 * (lib/ikigai-mood.ts line 9: "CONTRAST IS FIXED, HUE IS FREE"), so there is no safe rotation to
 * settle on. So identity rests on POSITION and a NAME ON EACH LOBE, never on hue, and the page's
 * single accent colours the whole figure as it colours everything else.
 *
 * Re-run: node scripts/ikigai-venn-palette-check.mjs
 */
import type { Circle } from './ikigai-path';

/**
 * The canvas. Wider than it is tall, because the words sit BESIDE the left and right lobes rather
 * than inside them: centred text near an edge runs off the picture, which the first draft did --
 * MEASURED in tests/e2e/ikigai-walk.mjs against the real render, where "What someone would pay for"
 * escaped the left edge on both desktop and phone. Anchor points being inside the canvas says
 * nothing about where the browser puts the glyphs, so the layout now makes an overflow impossible
 * by construction: the left block is anchored at its start near the left edge, the right block at
 * its end near the right edge, and only the top and bottom blocks are centred.
 */
export const VIEW_W = 560;
export const VIEW_H = 480;
/** Kept for the square-canvas callers that only need one number. */
export const VIEW = VIEW_H;
const MID_X = VIEW_W / 2;
const MID_Y = VIEW_H / 2;
/** How far each lobe's centre sits from the middle, and how big it is. r > d, so all four meet. */
const AWAY = 74;
const R = 118;
/** How close a block of words may come to the edge. */
const EDGE = 8;

export interface Lobe {
  /** circles() order: 0 love, 1 good at, 2 who needs it, 3 would pay for. Position IS the identity. */
  at: number;
  cx: number;
  cy: number;
  r: number;
  /** Where this lobe's own words sit, and how they hang off that point. */
  tx: number;
  ty: number;
  anchor: 'start' | 'middle' | 'end';
  name: string;
  lines: string[];
  known: boolean;
}

/** Clockwise from the top, matching the order circles() returns. */
const AXIS = [270, 0, 90, 180] as const;
/** Where each block of words sits, and how it hangs, so none can leave the canvas. */
const TEXT: readonly { tx: number; ty: number; anchor: 'start' | 'middle' | 'end' }[] = [
  { tx: MID_X, ty: 40, anchor: 'middle' },            // what you love -- above the top lobe
  { tx: VIEW_W - EDGE, ty: MID_Y - 8, anchor: 'end' }, // good at -- hangs leftwards off the right edge
  { tx: MID_X, ty: VIEW_H - 62, anchor: 'middle' },    // who needs it -- below the bottom lobe
  { tx: EDGE, ty: MID_Y - 8, anchor: 'start' },        // would pay for -- hangs rightwards off the left edge
];

/**
 * Break a sentence into at most `maxLines` lines of about `perLine` characters, on word
 * boundaries, with an ellipsis when it had to stop early. Never splits a word. PURE.
 */
export function wrap(text: string, perLine = 24, maxLines = 3): string[] {
  const words = text.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (next.length <= perLine) { line = next; continue; }
    if (line) lines.push(line);
    if (lines.length === maxLines) return cut(lines);
    line = w.length > perLine ? `${w.slice(0, perLine - 1)}…` : w;
  }
  if (line) lines.push(line);
  return lines.length > maxLines ? cut(lines.slice(0, maxLines)) : lines;
}
const cut = (lines: string[]): string[] => {
  const last = lines[lines.length - 1] ?? '';
  return [...lines.slice(0, -1), last.endsWith('…') ? last : `${last}…`];
};

/** Lay the four parts out. Reads circles() output and adds nothing to it. PURE. */
export function lobes(parts: readonly Circle[]): Lobe[] {
  return parts.slice(0, 4).map((c, i) => {
    const deg = AXIS[i] ?? 270;
    const rad = (deg * Math.PI) / 180;
    const t = TEXT[i] ?? TEXT[0]!;
    return {
      at: i,
      cx: Math.round(MID_X + Math.cos(rad) * AWAY),
      cy: Math.round(MID_Y + Math.sin(rad) * AWAY),
      r: R,
      tx: t.tx,
      ty: t.ty,
      anchor: t.anchor,
      name: c.name,
      // An open part shows the guidance circles() wrote for it, never invented words.
      lines: wrap(c.words, 20, 3),
      known: c.known,
    };
  });
}

/**
 * What the middle may say. An ikigai is claimed ONLY when all four parts are answered; otherwise
 * it names how many are still open. The picture is the thing people screenshot, so a filled-in
 * middle over an unanswered part would be the figure telling a lie on its own. PURE.
 */
export function middle(parts: readonly Circle[]): { found: boolean; label: string; open: number } {
  const open = parts.slice(0, 4).filter((c) => !c.known).length;
  if (open === 0) return { found: true, label: 'ikigai', open: 0 };
  return { found: false, label: open === 1 ? '1 part still open' : `${open} parts still open`, open };
}

/** The one sentence a person may share, and only once every part is answered. PURE. */
export const SHARE_LINE = 'I found my ikigai at TrustShell.dev';

/**
 * What is written under the picture. The share sentence is EARNED: it appears only when every
 * part is answered, because it is the line a person posts and it says they found their ikigai.
 * This lives here, not in the figure, so the rule can be tested instead of read. PURE.
 */
/**
 * The whole picture in words, for anyone who cannot see it. It must make the SAME claim as the
 * caption: if the two could disagree, a blind reader would be told something a sighted one is not.
 * So both read middle(), and neither keeps its own copy of the rule. PURE.
 */
export function spoken(parts: readonly Circle[]): string {
  const said = parts
    .slice(0, 4)
    .map((c) => `${c.name}: ${c.known ? c.words : 'still open'}`)
    .join('. ');
  const m = middle(parts);
  return `Your ikigai so far. ${said}. ${m.found ? 'All four parts are answered.' : m.label}.`;
}

export function caption(parts: readonly Circle[]): string {
  return middle(parts).found
    ? `All four parts are answered. ${SHARE_LINE}`
    : 'A dashed part is still open. The cards below say what would fill it.';
}
