/**
 * One look for the site (app/paper.css), and an honest list of the pages that do not have it yet (lib/look.ts).
 *
 * What this stops: a new page shipped in the old black look by copying an old one, a restyled page left half dark,
 * the style sheet drifting away from the front page it was taken from, and a text color too faint to read.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OLD_DARK_PAGES, OWN_LOOK, lookFor } from '../lib/look';

const ROOT = join(__dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8').replace(/\r/g, '');

/** Every page in app/, as its route: app/docs/page.tsx is /docs. */
const routes = (dir = 'app'): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? routes(`${dir}/${e.name}`) : e.name === 'page.tsx' ? [dir.slice(3) || '/'] : []);
const file = (route: string) => (route === '/' ? 'app/page.tsx' : `app${route}/page.tsx`);
const isRedirect = (src: string) => /\b(permanentRedirect|redirect)\(/.test(src);

const paper = read('app/paper.css');
const tokens = (block: string): Record<string, string> =>
  Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{3,6})\b/g)].map((m) => [m[1], m[2]!]));
const T = tokens(paper.slice(0, paper.indexOf('/* DARK:')));
const NIGHT = tokens(paper.slice(paper.indexOf('/* DARK:'), paper.indexOf('@layer base')));
const CODE = tokens(paper.slice(paper.indexOf('.ts-code {')));

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const h = hex.length === 4 ? hex.replace(/[0-9a-f]/g, '$&$&') : hex;
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(h.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe('which look a page wears', () => {
  it('a page nobody listed gets the new look', () => {
    expect(lookFor('/a-page-made-next-year')).toBe('paper');
    expect(lookFor('/mission')).toBe('paper');
    expect(lookFor('/three-cases/')).toBe('paper');
    expect(lookFor('/my-pai')).toBe('paper'); // "Make my PAI" leads here from a light page
  });

  it('the listed old pages stay dark, dynamic ones included', () => {
    for (const p of ['/check', '/docs', '/docs/api-reference', '/passport', '/passport/trinity-sophia', '/for/erc', '/']) {
      expect([p, lookFor(p)]).toEqual([p, 'dark']);
    }
    expect(lookFor('/passport/a/b')).toBe('paper');
  });

  it('every listed page exists, once', () => {
    const listed = [...OWN_LOOK, ...OLD_DARK_PAGES];
    expect(new Set(listed).size).toBe(listed.length);
    for (const route of listed) expect([route, existsSync(join(ROOT, file(route)))]).toEqual([route, true]);
  });

  it('a page off the list has none of the old dark classes', () => {
    const old = /\b(?:bg|text|border|divide|ring)-(?:slate|zinc|neutral|gray|amber)-\d+|\btext-white\b|\bbg-black\b|\b(?:bg|text|border)-\[#/;
    const listed = new Set<string>([...OWN_LOOK, ...OLD_DARK_PAGES]);
    // /developers shows app/page.tsx, whose own route is '/': next.config.ts serves the front page there.
    const moved = [...routes().filter((r) => !listed.has(r)).map(file), 'app/page.tsx'];
    expect(moved).toContain('app/mission/page.tsx');
    const offenders = moved.filter((f) => !isRedirect(read(f))).flatMap((f) =>
      read(f).split('\n').flatMap((line, i) => (old.test(line) ? [`${f}:${i + 1} ${line.trim().slice(0, 120)}`] : [])));
    expect(offenders).toEqual([]);
  });

  it('the header stamps the look and the style sheet reads that stamp', () => {
    expect(read('components/top-nav.tsx')).toContain('<header data-look={look}');
    expect(paper).toContain(":root:has(> body > header[data-look='paper'])");
    expect(read('app/globals.css')).toContain("@custom-variant paper (:root:has(> body > header[data-look='paper']) &);");
  });
});

describe('the style sheet is the front page, not a second opinion', () => {
  it('shares its paper, ink, green, line and button colors', () => {
    const [day, night] = read('components/pai-landing/pai-landing.css').split('/* DARK,').map(tokens);
    expect([T.background, T.foreground, T.accent, T.border]).toEqual([day!.paper, day!.ink, day!.green, day!.line]);
    expect([NIGHT.background, NIGHT.foreground, NIGHT.accent, NIGHT.border]).toEqual([night!.paper, night!.ink, night!.green, night!.line]);
    expect(T.button).toBe(day!.ink);
    expect(read('components/pai-landing/pai-landing.css')).toContain(`.pai-c .btn:hover { background: ${T['button-hover']}; }`);
  });

  it('every text color is readable (4.5:1) on every surface it is meant for', () => {
    const low: string[] = [];
    expect(Object.keys(NIGHT).sort()).toEqual(Object.keys(T).sort()); // every color has a dark value, and no dark one is left over
    const check = (name: string, a: string | undefined, b: string | undefined) => { const r = contrast(a!, b!); if (!(r >= 4.5)) low.push(`${name} ${r.toFixed(2)}`); };
    for (const [mode, set] of [['light', T], ['dark', NIGHT]] as const) {
      for (const surface of ['background', 'card', 'tint', 'sand']) {
        for (const text of ['foreground', 'muted', 'accent', 'lede', 'eyebrow', 'warn', 'state-measured', 'state-approximate', 'state-not-checked', 'state-failed']) check(`${mode} ${text} on ${surface}`, set[text], set[surface]);
      }
      for (const bg of ['button', 'button-hover']) check(`${mode} ${bg}`, set['button-ink'], set[bg]);
      check(`${mode} selected text`, set.foreground, set.select);
    }
    for (const text of ['foreground', 'muted', 'accent', 'state-measured', 'state-approximate', 'state-not-checked', 'state-failed']) check(`${text} in ts-code`, CODE[text], '#103e36');
    expect(low).toEqual([]);
  });
});
