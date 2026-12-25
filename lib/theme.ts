/**
 * Light or dark, for every page that wears the site's look (app/paper.css) and for the front page.
 *
 * The visitor's device decides until they press the switch (components/theme-switch.tsx). Their choice is then kept in
 * this browser only, under THEME_KEY, and sent nowhere. The answer is one attribute, <html data-theme>, which the style
 * sheets read. THEME_BOOT sets it before the first paint, so a dark visitor never sees a white flash. With scripts off
 * the attribute is missing and the page is light.
 *
 * The interview (/ikigai) and the old black pages (lib/look.ts) have one look each, so they show no switch.
 */
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'ts-theme';

/** The visitor's own choice if there is one, otherwise the device's. */
export const pickTheme = (stored: string | null, deviceDark: boolean): Theme =>
  stored === 'dark' || stored === 'light' ? stored : deviceDark ? 'dark' : 'light';

/** pickTheme as one inline line for app/layout.tsx. tests/theme.test.ts runs it, so the two cannot disagree. */
export const THEME_BOOT = `(function(){var t=null;try{t=localStorage.getItem('${THEME_KEY}')}catch(e){}if(t!=='dark'&&t!=='light')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.setAttribute('data-theme',t)})()`;
