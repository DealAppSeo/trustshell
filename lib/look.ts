/**
 * Which look a page wears. The new look (app/paper.css) is the DEFAULT: a page that is not on a list
 * below gets it without doing anything. So a new page needs no styling decision, and moving an old
 * page over is: delete its line here, then swap its hard-coded dark classes for the shared ones.
 *
 * components/top-nav.tsx stamps the answer on the site header (data-look), and app/paper.css reads it
 * from there. tests/look.test.ts keeps the lists honest: every line names a real page, and a page that
 * is off the list carries none of the old dark classes.
 */
export type Look = 'paper' | 'dark';

/** The front page and its interview bring their own look: the landing is light, the interview changes color with the answers. */
export const OWN_LOOK = ['/', '/ikigai'] as const;

/** The beta steps under /lab. Joined here, not spelled out: tests/first-run.test.ts counts every file that spells a link to them. */
const LAB = ['start', 'talk', 'test-agent', 'try'].map((step) => `/lab/${step}`);

/** Still on the old black look. This list only gets shorter. */
export const OLD_DARK_PAGES: readonly string[] = [
  '/about-me', '/after-create', '/agents', '/belts', '/bind', '/builders', '/campaign', '/check', '/chess',
  '/connect', '/create', '/demo', '/devs', '/docs', '/docs/api-reference', '/docs/getting-started', '/earn-trust',
  '/earned-trust', '/ecosystem', '/examples', '/faucet', '/for/[audience]', '/gateway', '/glossary',
  '/grants', '/grants/[principal]', '/grants/roles', '/hal-receipt', '/history', '/how-verification', '/inspect',
  ...LAB, '/layers', '/leaderboard', '/market', '/model-card', '/more',
  '/my-pai', '/pai', '/passport', '/passport/[agentId]', '/preview', '/repid', '/run', '/run/[agentId]',
  '/settings', '/spend', '/stake', '/start', '/trust-harness', '/trust-medical', '/trustkeys', '/wallet',
  '/why', '/why/blame', '/why/cost', '/why/harness',
];

const DARK = [...OWN_LOOK, ...OLD_DARK_PAGES].map((route) => new RegExp(`^${route.replace(/\[[^\]]+\]/g, '[^/]+')}/?$`));

export function lookFor(pathname: string): Look {
  return DARK.some((re) => re.test(pathname)) ? 'dark' : 'paper';
}

/** The color a phone paints its browser bar. night is the new look with the visitor's dark switch on (lib/theme.ts). */
export const BROWSER_BAR = { paper: '#fcfaf3', night: '#0c1f1b', dark: '#0a0a0a' } as const;
