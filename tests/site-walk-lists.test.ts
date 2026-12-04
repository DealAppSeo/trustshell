/**
 * The site walk excuses a 404 on production for the routes it lists as preview-only. That excuse is only
 * honest while the page really does refuse production, so each listed route must carry the guard.
 */
import fs from 'fs';

describe('site walk: its preview-only list matches the pages', () => {
  const walk = fs.readFileSync('tests/e2e/site-walk.mjs', 'utf8');
  const list = /const PREVIEW_ONLY = new Set\(\[([^\]]*)\]\)/.exec(walk)?.[1] ?? '';
  const routes = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);

  it('lists at least one route', () => {
    expect(routes.length).toBeGreaterThan(0);
  });

  it.each(routes)('%s is a 404 on production by its own code', (route) => {
    const page = fs.readFileSync(`app${route}/page.tsx`, 'utf8');
    expect(page).toMatch(/process\.env\.VERCEL_ENV === 'production'\) notFound\(\)/);
  });
});
