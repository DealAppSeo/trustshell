/**
 * A button that links to "/developers#something" is dead when the developer page (app/page.tsx) has no element with that id: the
 * browser lands on the top of the page and says nothing. The site walk catches it on the deployed
 * site; this catches it before a deploy.
 */
import fs from 'fs';

describe('links into the home page', () => {
  const home = fs.readFileSync('app/page.tsx', 'utf8');
  const article = fs.readFileSync('components/why-article.tsx', 'utf8');
  const targets = [...article.matchAll(/href="\/developers#([A-Za-z][\w-]*)"/g)].map((m) => m[1]);

  it('the why pages link into the home page at least once', () => {
    expect(targets.length).toBeGreaterThan(0);
  });

  it.each(targets)('the home page has an element with id "%s"', (id) => {
    expect(home).toContain(`id="${id}"`);
  });
});
