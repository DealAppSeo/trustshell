/** Visit counting: only the page address leaves the browser, only the live site counts, and the privacy page says so. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

jest.mock('@vercel/analytics/next', () => ({ Analytics: () => null }), { virtual: true });
// require, not import: this suite compiles against tsconfig.sdk.json, which does not type-check TSX.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { pageOnly } = require('../components/visit-count') as { pageOnly: (e: { type: string; url: string }) => { type: string; url: string } };
const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8').replace(/\r/g, '');

it('cuts share tags and saved plans off the address', () => {
  expect(pageOnly({ type: 'pageview', url: 'https://www.trustshell.dev/my-pai?ref=dana#plan=secret' }))
    .toEqual({ type: 'pageview', url: 'https://www.trustshell.dev/my-pai' });
});

it('counts on the live site only', () => {
  expect(read('app/layout.tsx')).toContain("process.env.VERCEL_ENV === 'production' && <VisitCount />");
});

it('the privacy page says visits are counted and who hears about a confirmed signup', () => {
  const page = read('public/privacy.html');
  expect(page).toContain('id="visits"');
  expect(page).toContain('Vercel Web Analytics');
  expect(page).toMatch(/Sean, who runs TrustShell, gets an email with your address/);
  // A page that is counted may not also say it sends nothing, or only one thing, when it opens.
  expect(page).not.toMatch(/\. The one thing it can send when it opens/);
  expect(page).not.toMatch(/\(\/about-me\) sends nothing until/);
});
