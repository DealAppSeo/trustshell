/**
 * The light and dark switch (lib/theme.ts). What this stops: a visitor's choice being ignored, a white flash because the
 * inline line and pickTheme disagree, and the switch appearing on a page that has no second look to show.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { THEME_BOOT, THEME_KEY, pickTheme } from '../lib/theme';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

/** Runs the real inline line against a stand-in browser and returns the theme it set. */
function boot(stored: string | null | 'blocked', deviceDark: boolean): string {
  let set = '';
  const localStorage = { getItem: (k: string) => { if (stored === 'blocked') throw new Error('blocked'); return k === THEME_KEY ? stored : null; } };
  const document = { documentElement: { setAttribute: (name: string, v: string) => { if (name === 'data-theme') set = v; } } };
  new Function('localStorage', 'matchMedia', 'document', THEME_BOOT)(localStorage, () => ({ matches: deviceDark }), document);
  return set;
}

describe('light and dark', () => {
  it('follows the device until the visitor chooses, then keeps the choice', () => {
    expect([pickTheme(null, false), pickTheme(null, true)]).toEqual(['light', 'dark']);
    expect([pickTheme('light', true), pickTheme('dark', false)]).toEqual(['light', 'dark']);
    expect(pickTheme('anything else', true)).toBe('dark');
  });

  it('the line that runs before the first paint gives the same answer, blocked storage included', () => {
    for (const stored of [null, 'light', 'dark', 'junk']) for (const dark of [true, false]) expect([stored, dark, boot(stored, dark)]).toEqual([stored, dark, pickTheme(stored, dark)]);
    expect([boot('blocked', true), boot('blocked', false)]).toEqual(['dark', 'light']);
  });

  it('runs before anything on the page is drawn', () => {
    const layout = read('app/layout.tsx');
    expect(layout.indexOf('THEME_BOOT }}')).toBeGreaterThan(layout.indexOf('<body'));
    expect(layout.indexOf('THEME_BOOT }}')).toBeLessThan(layout.indexOf('Skip to content'));
  });

  it('shows on the front page and on pages in the new look, not on the old black ones', () => {
    expect(read('components/top-nav.tsx')).toContain("{look === 'paper' && <ThemeSwitch");
    expect(read('components/pai-landing/landing.tsx')).toContain('<ThemeSwitch />');
  });
});
