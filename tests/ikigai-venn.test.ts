/**
 * The drawn ikigai must not say more than the answers do.
 *
 * The figure is the thing a person screenshots and posts, so a filled-in middle over an
 * unanswered part is the picture telling a lie on its own, with the person's name on it. These
 * tests pin that: the middle claims an ikigai ONLY when all four parts are answered, and an open
 * part keeps the guidance circles() wrote for it rather than borrowing words from a neighbour.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { circles, type Answers } from '../lib/ikigai-path';
import { EMPTY_TALK } from '../lib/pai-profile';
import { SHARE_LINE, VIEW_H, VIEW_W, caption, lobes, middle, spoken, wrap } from '../lib/ikigai-venn';

const none: Answers = { talk: { ...EMPTY_TALK }, paid: '', snag: '', show: '', anchor: '' };
const three: Answers = {
  talk: { ...EMPTY_TALK, gives: 'Explaining things', asked: 'Their resume.', who: 'People going back to work', followQ: 'q', followA: 'how do I explain the gap?' },
  paid: 'thanked', snag: 'say', show: 'voice', anchor: 'lunch',
};
// Only `paid: 'yes'` answers the fourth part: being thanked is not being paid (ikigai-path.test.ts).
const four: Answers = { ...three, paid: 'yes' };

describe('the drawn ikigai says exactly what the answers say', () => {
  it('claims an ikigai ONLY when all four parts are answered', () => {
    expect(middle(circles(four))).toEqual({ found: true, label: 'ikigai', open: 0 });
    // three parts answered, the paid one open -- the headline case, and the tempting one to fudge
    expect(middle(circles(three))).toEqual({ found: false, label: '1 part still open', open: 1 });
    expect(middle(circles(none))).toEqual({ found: false, label: '4 parts still open', open: 4 });
  });

  it('counts the open parts, and says one in the singular', () => {
    expect(middle(circles(three)).label).toBe('1 part still open');
    expect(middle(circles(none)).label).toMatch(/^4 parts/);
    // every count a person can reach is spelled, not just the two extremes
    const paidOnly: Answers = { ...none, paid: 'yes' };
    expect(middle(circles(paidOnly)).open).toBe(3);
    expect(middle(circles(paidOnly)).found).toBe(false);
  });

  it('never borrows words: an open part keeps its own guidance', () => {
    const open = lobes(circles(three)).filter((l) => !l.known);
    expect(open).toHaveLength(1);
    expect(open[0]?.lines.join(' ')).toMatch(/^Still open\./);
    // and nothing from the three answered parts leaked into it
    expect(open[0]?.lines.join(' ')).not.toMatch(/Explaining|resume|going back to work/);
  });

  it('keeps the four parts in circles() order, so a lobe is identified by where it sits', () => {
    const ring = lobes(circles(four));
    expect(ring.map((l) => l.at)).toEqual([0, 1, 2, 3]);
    expect(ring.map((l) => l.name)).toEqual(circles(four).map((c) => c.name));
    // top, right, bottom, left -- distinct positions, so identity never rests on colour
    expect(ring.map((l) => `${l.cx},${l.cy}`)).toEqual(['280,166', '354,240', '280,314', '206,240']);
    expect(new Set(ring.map((l) => `${l.cx},${l.cy}`)).size).toBe(4);
  });

  it('hangs each block of words away from the edge it sits on', () => {
    // An anchor point inside the canvas does NOT mean the glyphs are: centred text near an edge
    // runs off, which is what the real render caught. So the edge blocks are anchored, not centred.
    const [top, right, bottom, left] = lobes(circles(none));
    expect(top?.anchor).toBe('middle');
    expect(bottom?.anchor).toBe('middle');
    expect(right?.anchor).toBe('end');   // hangs leftwards, so it cannot pass the right edge
    expect(left?.anchor).toBe('start');  // hangs rightwards, so it cannot pass the left edge
    for (const l of lobes(circles(none))) {
      expect(l.name.trim().length).toBeGreaterThan(3);
      expect(l.tx).toBeGreaterThanOrEqual(0);
      expect(l.tx).toBeLessThanOrEqual(VIEW_W);
      expect(l.ty).toBeGreaterThan(0);
      expect(l.ty).toBeLessThan(VIEW_H);
    }
  });

  it('all four lobes meet in the middle, or there is no middle to label', () => {
    const ring = lobes(circles(four));
    for (const l of ring) {
      const away = Math.hypot(l.cx - VIEW_W / 2, l.cy - VIEW_H / 2);
      expect(away).toBeLessThan(l.r); // the centre point is inside every lobe
    }
  });
});

describe('wrap', () => {
  it('breaks on words and never splits one', () => {
    const lines = wrap('People going back to work after a long break', 22, 3);
    expect(lines.length).toBeLessThanOrEqual(3);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(23); // 22 + a possible ellipsis
    expect(lines.join(' ').replace(/…/g, '')).toMatch(/^People going back to work/);
  });

  it('marks text it had to cut, and leaves short text alone', () => {
    const long = wrap('one two three four five six seven eight nine ten eleven twelve', 12, 2);
    expect(long).toHaveLength(2);
    expect(long[1]).toMatch(/…$/);
    expect(wrap('Explaining things', 22, 3)).toEqual(['Explaining things']);
    expect(wrap('   ', 22, 3)).toEqual([]);
    expect(wrap('', 22, 3)).toEqual([]);
  });

  it('breaks a single word that cannot fit, rather than overflowing the lobe', () => {
    expect(wrap('supercalifragilistic', 10, 2)[0]).toBe('supercali…');
  });
});

describe('the share sentence is earned, never offered early', () => {
  it('appears only when every part is answered', () => {
    expect(caption(circles(four))).toContain(SHARE_LINE);
    expect(caption(circles(three))).not.toContain(SHARE_LINE);
    expect(caption(circles(none))).not.toContain(SHARE_LINE);
  });

  it('says a part is open instead, and never claims an ikigai while one is', () => {
    for (const a of [three, none, { ...none, paid: 'yes' } as Answers]) {
      expect(caption(circles(a))).toMatch(/still open/);
      expect(caption(circles(a))).not.toMatch(/found my ikigai/);
    }
    expect(SHARE_LINE).toMatch(/ikigai/);
  });
});

describe('what is spoken and what is written make the same claim', () => {
  const shapes: Answers[] = [none, three, four, { ...none, paid: 'yes' } as Answers, { ...three, paid: '' } as Answers];

  it('never tells a blind reader something a sighted one is not told', () => {
    for (const a of shapes) {
      const parts = circles(a);
      const claimsSpoken = /All four parts are answered/.test(spoken(parts));
      const claimsWritten = caption(parts).includes(SHARE_LINE);
      expect(claimsSpoken).toBe(claimsWritten);
      expect(claimsSpoken).toBe(middle(parts).found);
    }
  });

  it('names every part and says an open one as open', () => {
    const said = spoken(circles(three));
    for (const c of circles(three)) expect(said).toContain(c.name);
    expect(said).toContain('still open');
    expect(said).not.toContain('All four parts are answered');
  });
});

describe('the figure reads the rule instead of keeping its own copy', () => {
  const src = readFileSync(join(__dirname, '..', 'components', 'ikigai', 'venn.tsx'), 'utf8');

  it('asks middle() and lobes() rather than deciding for itself', () => {
    expect(src).toMatch(/middle\(parts\)/);
    expect(src).toMatch(/lobes\(parts\)/);
    // the centre's label is whatever middle() returned, never a literal
    expect(src).toMatch(/\{mid\.label\}/);
  });

  it('renders the caption rather than deciding what it says', () => {
    expect(src).toMatch(/\{caption\(parts\)\}/);
    // the share sentence is not written in the figure at all, so it cannot be ungated there
    expect(src).not.toMatch(/All four parts are answered/);
    expect(src).not.toMatch(/SHARE_LINE/);
  });

  it('draws an open part as open without relying on colour', () => {
    expect(src).toMatch(/strokeDasharray=\{l\.known \? undefined : '6 7'\}/);
    expect(src).toMatch(/data-known=/);
  });
});
