/**
 * One place for the facts robots.ts, sitemap.ts and llms.txt all need to agree on.
 *
 * They were going to be three separate hardcoded lists, which is how a sitemap ends up
 * advertising a route the robots file disallows — each file individually correct, the pair
 * incoherent, and nothing that notices.
 */

/**
 * The canonical origin. Overridable so a preview deployment advertises itself rather than
 * pointing crawlers at production, which would make preview sitemaps quietly wrong.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_ENV === 'production'
    ? 'https://trustshell.dev'
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : 'https://trustshell.dev')
).replace(/\/$/, '');

/**
 * Kept out of the index — NOT because they are secret, but because indexing them would be
 * misleading.
 *
 * `/connect` is a passphrase-protected local vault for the visitor's OWN provider keys; it
 * holds nothing server-side and nothing a searcher could want. Surfacing a key-entry screen
 * in search results invites exactly the wrong kind of visit. `/settings` is per-device
 * configuration with no content behind it.
 *
 * Both remain publicly reachable. This is an indexing decision, not an access control, and it
 * would be dishonest to describe it as one.
 */
export const PRIVATE_ROUTES = ['/connect', '/settings'] as const;

/**
 * Routes worth indexing, with the priority reflecting what a stranger should land on.
 *
 * Deliberately hand-listed rather than globbed from the filesystem: a route existing is not
 * the same as it being ready to be someone's first impression, and that judgement should be an
 * edit here rather than a side effect of adding a file.
 */
export const INDEXABLE_ROUTES: ReadonlyArray<{ path: string; priority: number }> = [
  { path: '/', priority: 1.0 },
  // The developer page: the home page until 2026-12-05, when `/` became the plain-language tour.
  { path: '/developers', priority: 0.9 },
  // The stranger's door: paste a sentence, get Checks out / Caught / Not checked. It was
  // reachable only by typing the URL until 2026-10-05.
  { path: '/check', priority: 0.9 },
  // What a Personal AI does today and what it does not, for people who do not write code.
  { path: '/how-it-works', priority: 0.9 },
  // One static page per audience (hero v2, 2026-10-24): a link posted in a community lands on its own path, so the
  // page view count tells which hook works without a script. See lib/audiences.ts.
  { path: '/for/openclaw', priority: 0.8 },
  { path: '/for/vibe-coders', priority: 0.8 },
  { path: '/for/erc', priority: 0.8 },
  { path: '/mission', priority: 0.9 },
  // The vision/story page: the mission line in full plus every surface marked shipped or
  // direction. A story page reached from the home vision band, the footer and related pages,
  // not the nav (the nav count is locked by tests/nav-fit.test.ts). The sitemap is how an AI
  // search engine finds it.
  { path: '/vision', priority: 0.8 },
  // The case for a trust ecosystem: why guardrails alone cannot make an agent safe, and the three
  // parts that can — sandbox, harness, earned trust. A flagship explainer in the /layers ·
  // /trust-harness · /how-verification family, reached from body copy and the footer, not the nav
  // (the nav count is locked by tests/nav-fit.test.ts). The sitemap is how an AI search engine
  // finds it.
  { path: '/earn-trust', priority: 0.8 },
  { path: '/earned-trust', priority: 0.9 },
  { path: '/docs', priority: 0.9 },
  { path: '/docs/getting-started', priority: 0.8 },
  { path: '/docs/api-reference', priority: 0.8 },
  { path: '/hal-receipt', priority: 0.6 },
  { path: '/model-card', priority: 0.6 },
  { path: '/passport', priority: 0.8 },
  { path: '/grants', priority: 0.8 },
  { path: '/market', priority: 0.7 },
  { path: '/examples', priority: 0.6 },
  { path: '/stake', priority: 0.7 },
  // Agent chess. Off the nav: tests/nav-fit.test.ts locks that row at four links.
  // The sitemap is how a crawler finds /chess.
  { path: '/chess', priority: 0.6 },
  { path: '/campaign', priority: 0.7 },
  { path: '/leaderboard', priority: 0.7 },
  { path: '/repid', priority: 0.7 },
  { path: '/glossary', priority: 0.7 },
  { path: '/pai', priority: 0.6 },
  { path: '/agents', priority: 0.6 },
  { path: '/start', priority: 0.6 },
  // The three pieces the home page's question cards open (lib/why-questions.ts).
  { path: '/why/cost', priority: 0.7 },
  { path: '/why/blame', priority: 0.7 },
  { path: '/why/harness', priority: 0.7 },
  // The sandbox/guardrail/harness explainer — a conceptual piece, not a nav or journey
  // step, reached from /demo and /examples. No nav link (tests/nav-fit.test.ts locks the
  // count); the sitemap is how an AI search engine finds it.
  { path: '/layers', priority: 0.7 },
  // The two mechanism deep-dives, same posture as /layers: conceptual explainers reached from
  // body copy, the footer and related pages, not from the nav (the nav count is locked). The
  // sitemap is how an AI search engine finds them.
  { path: '/how-verification', priority: 0.7 },
  { path: '/trust-harness', priority: 0.7 },
  // TrustMedical — the "door, not a trial" surface. A `direction` page reached from /vision, not the
  // nav (the nav count is locked by tests/nav-fit.test.ts). components/footer.tsx lists it too, but no
  // page mounts that Footer today. The sitemap is how an AI search engine finds it.
  { path: '/trust-medical', priority: 0.5 },
  { path: '/run', priority: 0.5 },
  { path: '/history', priority: 0.4 },
];

/**
 * The shared social card, for pages that define their own `openGraph`.
 *
 * NECESSARY BECAUSE OF A NEXT RULE THAT IS EASY TO MISS: nested metadata like `openGraph` is
 * REPLACED, not merged, by the last segment that defines it. So a page that sets an
 * openGraph title to get a good link preview silently drops the root's image and ends up with
 * a worse preview than a page that set nothing at all. Measured: /mission and /earned-trust
 * were the only two pages serving no og:image, and they were the only two that had bothered
 * to customise their card.
 *
 * Spread this into any page-level `openGraph` block. One definition so the next page to
 * override cannot quietly lose the image again.
 */
export const OG_IMAGE = [{ url: '/opengraph-image', width: 1200, height: 630 }];
