/**
 * /how-it-works says what a PAI does today. These hold the sentences that would do the most harm if they
 * drifted into a promise, and the rules for the next-step suggestion on /my-pai.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { linksForLanding, PLAIN_LINKS } from '../lib/landing-nav';
import { PLAIN } from '../lib/plain-words';
import { nextThing } from '../lib/pai-next';
import { emptyProfile, type PaiProfile } from '../lib/pai-profile';

const ROOT = join(__dirname, '..');
const page = readFileSync(join(ROOT, 'app/how-it-works/page.tsx'), 'utf8').replace(/\r/g, '');
const myPai = readFileSync(join(ROOT, 'app/my-pai/page.tsx'), 'utf8').replace(/\r/g, '');
const block = (want: string) => { const i = page.indexOf(want); expect(i).toBeGreaterThan(0); return page.slice(i, page.indexOf('want:', i) > 0 ? page.indexOf('want:', i) : undefined); };

describe('/how-it-works', () => {
  it('leads with the jobs people want done, each with its honest status', () => {
    const jobs = page.slice(page.indexOf('const JOBS'), page.indexOf('const MORE_WANTS'));
    expect([...jobs.matchAll(/want: '([^']+)',\s+status: '([^']+)'/g)].map((m) => [m[1], m[2]])).toEqual([
      ['I want AI that costs less', 'Today'],
      ['I want an agent I can trust', 'Partly'],
      ['I want help making money', 'Partly'],
      ['I want to save time', 'Partly'],
      ['I want to hand off the work I don’t enjoy', 'Not yet'],
    ]);
    expect(jobs).toContain('It cannot earn money for you, and we promise no income.');
    expect(jobs).toContain('It cannot send, book, buy or finish a job for you yet.');
    expect(page.indexOf('JOBS.map')).toBeLessThan(page.indexOf('data-testid="steps"'));
  });
  it('the steps say what the visitor gets, and naming is not one of them', () => {
    const steps = page.slice(page.indexOf('data-testid="steps"'), page.indexOf('</ol>'));
    expect(steps).not.toMatch(/\bname\b/i);
    expect(steps).toContain('Your goal and rules go to our engine and one outside AI model');
  });
  it('money is Not yet, and says the PAI cannot spend, buy or trade', () => {
    const b = block('I want to trust it with money');
    expect(b).toContain("status: 'Not yet'");
    expect(b).toContain('Your PAI cannot spend, buy or trade.');
  });
  it('help that fits is Partly, and says what does not reach the AI yet', () => {
    const b = block('I want help that fits me');
    expect(b).toContain("status: 'Partly'");
    expect(b).toContain('They do not use your interview answers yet.');
    expect(page).not.toContain('knows me');
  });
  it('privacy says a request leaves the browser, and that splitting it is not built', () => {
    const b = block('I want my story kept private');
    expect(b).toContain("status: 'Partly'");
    expect(b).toMatch(/goes to our .*engine.* and an outside/);
    expect(b).toContain('That is not built.');
  });
  it('says the score is public, savings are not measured and the arguing agent is not built', () => {
    expect(page).toContain('Today the score itself is public.');
    expect(page).toContain('We have not measured how much that saves yet');
    expect(page).toContain('is planned, not built');
  });
  it('has one main action, and no invented numbers', () => {
    expect([...page.matchAll(/className="ts-btn [^"]*"/g)]).toHaveLength(2);
    expect(page.match(/<Link href="\/my-pai" className="ts-btn/g)).toHaveLength(2);
    expect(page).not.toMatch(/\d+(\.\d+)?\s?%/);
  });
  it('its menu leads to pages that exist, and developer pages keep theirs', () => {
    for (const p of ['/how-it-works', '/my-pai', '/my-pai/']) expect(linksForLanding(p, [])).toEqual(PLAIN_LINKS);
    for (const l of PLAIN_LINKS) expect([l.href, existsSync(join(ROOT, l.href.endsWith('.html') ? `public${l.href}` : `app${l.href}/page.tsx`))]).toEqual([l.href, true]);
    const dev = [{ href: '/docs', label: 'Docs' }];
    expect(linksForLanding('/docs', dev)).toEqual(dev);
  });
  it('every pop-up explanation is short', () => {
    for (const [k, v] of Object.entries(PLAIN)) expect([k, v.split(/\s+/).length <= 26]).toEqual([k, true]);
  });
});

describe('the next step a PAI suggests', () => {
  const now = new Date('2026-12-28T12:00:00Z');
  const ago = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
  const p = (o: Partial<PaiProfile>): PaiProfile => ({ ...emptyProfile(now), paiName: 'Juno', ...o });
  const kind = (o: Partial<PaiProfile>) => nextThing(p(o), now).kind;
  const talk = { ...emptyProfile().talk, gives: 'Fixing bikes' };
  const check = (d: number, change = '') => [{ at: ago(d), tried: 'a', happened: 'b', change }];

  it('changes as the person tells it more', () => {
    expect(kind({})).toBe('talk');
    expect(kind({ talk })).toBe('outcome');
    expect(kind({ talk, outcome: 'Plan my week' })).toBe('rules');
    expect(kind({ talk, outcome: 'Plan my week', never: ['Never spend money'] })).toBe('draft');
    expect(kind({ talk, outcome: 'Plan my week', created: ago(2) })).toBe('checkin');
    expect(kind({ talk, outcome: 'Plan my week', created: ago(30), checkins: check(8, 'start earlier') })).toBe('checkin');
  });
  it('carries what they said they want to change into the next request', () => {
    const n = nextThing(p({ talk, outcome: 'Plan my week', created: ago(30), checkins: check(1, ' start earlier ') }), now);
    expect([n.kind, n.job]).toEqual(['ask', 'start earlier']);
    expect(n.why).toContain('"start earlier"');
  });
});

/**
 * THE SEND WARNING MUST NAME THE BUTTON THAT SENDS.
 *
 * It read "Pressing the button sends ... to our engine and one outside AI model" while sitting
 * above TWO submit buttons, and the second of them, "Save these without sending anything",
 * returns before run() -- the handler's own comment says "kept here, sent nowhere". So the page
 * told people that saving sends their words to an outside model, on the one surface whose promise
 * is that their words stay theirs unless they say otherwise. The code was honest; the sentence
 * above it was not, and it contradicted the very button it sat on.
 *
 * It erred toward over-warning, which is the safer direction and is why nothing leaked and no
 * reviewer caught it as a vulnerability. It still misled, and it advertised the save-without-
 * sending button as doing the thing it exists to avoid. [Grok review of 11bfd67, medium]
 */
describe('/my-pai tells the truth about what leaves the browser', () => {
  it('names the button that sends, not "the button"', () => {
    expect(myPai).not.toContain('Pressing the button sends');
    expect(myPai).toContain('Show my next step sends the outcome');
  });

  it('says the save-only button keeps the words in the browser', () => {
    expect(myPai).toContain('Save these without sending anything keeps them in this browser');
  });

  it('still has both submit buttons the sentence describes', () => {
    // The label is conditional on `busy`, so it never appears as >Show my next step< in the source.
    expect(myPai).toContain("'Show my next step'}</button>");
    expect(myPai).toContain('id="save-only"');
  });

  it('the save-only path still returns before any send', () => {
    expect(myPai).toMatch(/submitter\?\.id === 'save-only'[\s\S]{0,60}return;/);
  });
});
