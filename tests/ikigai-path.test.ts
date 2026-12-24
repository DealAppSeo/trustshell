/**
 * The short interview (lib/ikigai-path.ts). What must not regress: the questions follow the
 * answers, every ending is usable even when everything is skipped, a strength is never shown as
 * better tested than the person said, and no ending promises what anyone will earn.
 */
import {
  MAIN_GIG_SIGNS, aiPrompt, amount, circles, echo, firstPost, gigSum, hasBlanks, idea, kindOf, laterPath, nextStep, paidPath, planText, snagOf, stepFor, stepsLeft, strength, stuckPrompt, tinyHabit, workingStatement,
  type Anchor, type Answers, type Paid, type Show, type Snag, type StepId,
} from '../lib/ikigai-path';
import { bannedIn } from '../lib/onboarding';
import { EMPTY_TALK, emptyProfile, loadProfile, saveProfile } from '../lib/pai-profile';

const none: Answers = { talk: { ...EMPTY_TALK }, paid: '', snag: '', show: '', anchor: '' };
const full: Answers = {
  talk: { ...EMPTY_TALK, gives: 'Explaining things', asked: 'Their resume.', who: 'People going back to work', followQ: 'q', followA: 'how do I explain the gap?' },
  paid: 'thanked', snag: 'say', show: 'voice', anchor: 'lunch',
};
const walk = (a: Answers) => { const ids: StepId[] = ['gives']; for (let s = nextStep('gives', a); s; s = nextStep(s, a)) ids.push(s); return ids; };

const everyEnding: Answers[] = [none, full].flatMap((b) =>
  (['', 'yes', 'thanked', 'no'] as Paid[]).flatMap((paid) =>
    (['', 'finish', 'time', 'seen', 'say', 'judge', 'money'] as Snag[]).flatMap((snag) =>
      (['', 'camera', 'voice', 'write', 'behind'] as Show[]).flatMap((show) =>
        (['', 'coffee', 'lunch', 'desk', 'night'] as Anchor[]).map((anchor) => ({ ...b, paid, snag, show, anchor }))))));

describe('ikigai: the questions follow the answers', () => {
  it('asks about money only when there is something people ask for', () => {
    expect(walk(full)).toEqual(['gives', 'asked', 'follow', 'paid', 'who', 'feel', 'snag', 'show', 'anchor']);
    expect(walk(none)).toEqual(['gives', 'asked', 'thanked', 'who', 'feel', 'snag', 'show', 'anchor']);
  });
  it('never offers a camera or a microphone to someone who hates being seen or heard', () => {
    expect(stepFor('show', { ...full, snag: 'seen' }).options?.map((o) => o.id)).toEqual(['write', 'behind']);
    expect(stepFor('show', full).options).toHaveLength(4);
  });
  it('counts the same number of questions on the first screen as a person who answers will see', () => {
    expect(1 + stepsLeft('gives', none)).toBe(walk(full).length);
  });
  it('offers a first answer to tap for every kind of person it can adapt to', () => {
    const kinds = (stepFor('gives', none).ideas ?? []).map((gives) => kindOf({ ...none, talk: { ...none.talk, gives } }));
    expect([...new Set(kinds)].sort()).toEqual(['care', 'fix', 'make', 'move', 'order', 'teach']);
  });
  it('opens the ending with one idea, in their words when there are enough of them', () => {
    expect(idea(full)).toBe('Help people going back to work with this: their resume.');
    expect(idea({ ...full, show: 'behind' })).toBe('Write the posts for someone who hates posting.');
    for (const a of everyEnding) expect(idea(a)).toMatch(/^[A-Z].{10,}[^.]\.$/);
  });
  it('has words for every question it can reach', () => {
    for (const id of [...walk(full), ...walk(none)]) expect(stepFor(id, full).text).toMatch(/\?$/);
  });
});

describe('ikigai: earlier answers come back', () => {
  const says = (gives: string, asked = '') => kindOf({ ...none, talk: { ...EMPTY_TALK, gives, asked } });
  it('sorts plain words, and assumes nothing when no rule fits', () => {
    expect([says('fixing old bikes'), says('explaining how to fix bikes'), says('growing plants'), says('making things look good'), says('listening to people')]).toEqual(['fix', 'teach', '', 'make', 'care']);
    expect(says('')).toBe('');
    expect(says('zzz', 'their budget')).toBe('order');
  });
  it('brings an answer back in the next question and again several questions later', () => {
    expect(echo('asked', full)).toContain('"Explaining things"');
    expect(stepFor('paid', full).text).toBe('Honestly: has anyone paid you for help with "Their resume"?');
    expect(echo('snag', full)).toMatch(/Back at the start you said "Explaining things".*"People going back to work"/);
    expect(stepFor('show', full).text).toContain('"People going back to work"');
    expect(echo('show', full)).toContain('"how do I explain the gap?"');
  });
  it('offers ideas that fit what they enjoy', () => {
    const fixer = { ...none, talk: { ...EMPTY_TALK, gives: 'fixing things' } };
    expect(stepFor('asked', fixer).ideas).toContain('something broken at home');
    expect(stepFor('asked', none).ideas).not.toContain('something broken at home');
  });
  it('quotes nobody who said nothing, and never breaks a sentence', () => {
    for (const a of everyEnding) for (const id of walk(a)) {
      const text = `${echo(id, a)} ${stepFor(id, a).text} ${(stepFor(id, a).ideas ?? []).join(' ')}`;
      expect(text).not.toMatch(/undefined|null|""|\.\.|\? ?\?/);
      expect(bannedIn(text)).toEqual([]);
    }
    expect(walk(none).map((id) => echo(id, none)).join('')).toBe('Last one.');
  });
  it('cuts a very long answer instead of filling the screen with it', () => {
    const x = 'word '.repeat(60);
    const a = { ...full, talk: { ...full.talk, gives: x, asked: x, who: x, followA: x } };
    for (const id of walk(a)) expect(echo(id, a).length).toBeLessThan(260);
  });
});

describe('ikigai: the AI is for people who left a blank', () => {
  it('is offered only then', () => { expect(hasBlanks(full)).toBe(false); expect(hasBlanks(none)).toBe(true); });
  it('sends what they typed and nothing they tapped', () => {
    const sent = stuckPrompt({ ...full, snag: 'judge' }, 'nobody asks me');
    expect(sent).toContain('Their resume.'); expect(sent).toContain('nobody asks me');
    expect(sent).not.toMatch(/judge|thanked|lunch|voice/);
  });
});

describe('ikigai: the ending', () => {
  it('uses the person\'s own words', () => {
    expect(workingStatement(full)).toBe('I want to help people going back to work with this: their resume. I lose track of time when I am doing this: explaining things.');
    expect(firstPost(full)).toContain('People keep asking me: "how do I explain the gap?"');
    expect(aiPrompt(full)).toMatch(/Do not invent it/);
  });
  it('says how well a strength has been tested, and never more than they told us', () => {
    expect(strength(none)).toBeNull();
    expect(strength({ ...none, talk: { ...EMPTY_TALK, gives: 'cooking' } })?.evidence).toMatch(/^Not tested yet/);
    expect(strength({ ...full, paid: '' })?.evidence).toMatch(/^Early/);
    expect(strength(full)?.evidence).toMatch(/^Promising/);
    expect(strength({ ...full, paid: 'yes' })?.evidence).toMatch(/^Strong/);
  });
  it('does not name a snag nobody picked', () => expect(snagOf(none)).toBeNull());
  it('is usable, unbroken and free of earnings claims for every combination of answers', () => {
    expect(everyEnding).toHaveLength(2 * 4 * 7 * 5 * 5);
    for (const a of everyEnding) {
      const text = planText(a, workingStatement(a));
      expect(text).not.toMatch(/undefined|null|\[object|: \.|""/);
      expect(text).not.toMatch(/[$€£]\s?\d|\d+\s?(dollars|a month|per month|a day)|guarantee|you will earn/i);
      expect(bannedIn(text)).toEqual([]);
      expect(paidPath(a).steps).toHaveLength(3);
      expect(laterPath(a)).toHaveLength(4);
      expect(tinyHabit(a)).toMatch(/^After (I|something I) .+, I will .+\. Then I will smile/);
    }
  });
});

describe('ikigai: the four parts, and from side hustle to main gig', () => {
  it('shows the four parts in their own words, and leaves the rest plainly open', () => {
    expect(circles(full).map((c) => c.known)).toEqual([true, true, true, false]);
    expect(circles(full).slice(0, 3).map((c) => c.words).join(' ')).toMatch(/Explaining things.*People come to you for this: Their resume.*People going back to work/);
    expect(circles(none).every((c) => !c.known && c.words.startsWith('Still open.'))).toBe(true);
    for (const a of everyEnding) {
      expect(circles(a)).toHaveLength(4);
      expect(circles(a)[3].known).toBe(a.paid === 'yes'); // thanks is not payment
      expect(circles(a).map((c) => c.words).join(' ')).not.toMatch(/undefined|null|""/);
    }
  });
  it('keeps their own words about being paid', () => {
    expect(circles({ ...none, own: { paid: 'my aunt gave me twenty bucks' } })[3]).toMatchObject({ known: true });
    expect(circles({ ...none, own: { paid: 'my aunt gave me twenty bucks' } })[3].words).toMatch(/my aunt gave me twenty bucks/);
  });
  it('reads a number the way people type one, and nothing else', () => {
    expect([amount('3000'), amount('3,000'), amount(' $45.50 '), amount('1,234,567')]).toEqual([3000, 3000, 45.5, 1234567]);
    for (const bad of ['', '0', '-5', 'lots', '3,00', '1e9', '12 a month', '.', '$']) expect(amount(bad)).toBeNull();
  });
  it('only divides their two numbers, rounding up to whole people', () => {
    expect(gigSum('3000', '')).toBe('');
    expect(gigSum('', '100')).toBe('');
    expect(gigSum('3000', '100')).toBe('That is 30 people paying you each month. Start with one.');
    expect(gigSum('3000', '99')).toMatch(/^That is 31 people .* a lot for one person/);
    expect(gigSum('50', '100')).toMatch(/^That is 1 person paying/);
    expect(gigSum('0.3', '0.1')).toMatch(/^That is 3 people/); // not 4: 0.3 / 0.1 is a hair over 3 in floating point
  });
  it('gives the signs in the plan as rules of thumb, with no banned word and no amount', () => {
    expect(planText(full, workingStatement(full))).toMatch(/rules of thumb\):\n- Three people/);
    expect(bannedIn([...MAIN_GIG_SIGNS, gigSum('3000', '10')].join(' '))).toEqual([]);
  });
});

describe('ikigai: handing over to the AI helper', () => {
  it('the answers survive in this browser before the helper has a name', () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    expect(saveProfile(store, { ...emptyProfile(), talk: full.talk, ikigai: workingStatement(full), experiment: tinyHabit(full) })).toBe(true);
    const back = loadProfile(store);
    expect(back?.talk.asked).toBe('Their resume.');
    expect(back?.paiName).toBe('');
  });
  it('the longest answers still fit the saved profile', () => {
    const x = 'x'.repeat(300);
    const a = { ...full, talk: { gives: x, asked: x, who: x, change: '', followQ: 'q', followA: x } };
    expect(workingStatement(a).length).toBeLessThanOrEqual(400);
    for (const e of everyEnding) expect(tinyHabit(e).length).toBeLessThanOrEqual(300);
  });
});
