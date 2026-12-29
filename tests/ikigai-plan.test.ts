/**
 * Back from /my-pai shows the finished plan again (lib/ikigai-plan.ts). What must not regress: the
 * plan that comes back is the one that was left, anything else is refused, and it can be deleted.
 * The real Back button is pressed in tests/e2e/ikigai-walk.mjs.
 */
import { planText, type Answers } from '../lib/ikigai-path';
import { PLAN_KEY, dropPlan, keepPlan, readPlan, type KeptPlan } from '../lib/ikigai-plan';
import { EMPTY_TALK } from '../lib/pai-profile';
import { wipeBrowser } from '../lib/wipe-browser';

const memory = (start: Record<string, string> = {}) => {
  const m = new Map(Object.entries(start));
  return { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
const a: Answers = {
  talk: { ...EMPTY_TALK, gives: 'fixing things', asked: 'their phone', who: 'older people', followQ: 'q', followA: 'is it broken?' },
  paid: 'thanked', snag: 'time', show: '', anchor: 'coffee', feel: 'blue', own: { show: 'at my kitchen table' },
};
const plan: KeptPlan = { a, trail: ['gives', 'asked', 'follow', 'paid', 'who', 'feel', 'snag', 'show', 'anchor'], statement: 'Words I changed myself.' };
const skipped: KeptPlan = { a: { talk: { ...EMPTY_TALK }, paid: '', snag: '', show: '', anchor: '' }, trail: ['gives', 'asked', 'thanked', 'who', 'feel', 'snag', 'show', 'anchor'], statement: '' };

describe('ikigai: the plan Back returns to', () => {
  it.each([['answered', plan], ['skipped', skipped]])('comes back exactly as it was left when every question was %s', (_, p) => {
    const s = memory();
    expect(keepPlan(s, p)).toBe(true);
    expect(readPlan(s)).toEqual(p);
    expect(planText(readPlan(s)!.a, p.statement)).toBe(planText(p.a, p.statement));
  });
  it('refuses anything that is not a whole plan', () => {
    const bad: unknown[] = [
      null, [], 'plan', {}, { ...plan, statement: 'x'.repeat(401) }, { ...plan, trail: [] }, { ...plan, trail: ['gives'] }, { ...plan, trail: ['gives', 'nope', 'anchor'] },
      { ...plan, trail: ['gives', 'gives', 'anchor'] }, { ...plan, a: { ...a, talk: { gives: 'x' } } }, { ...plan, a: { ...a, talk: { ...a.talk, who: 7 } } }, { ...plan, a: { ...a, talk: { ...a.talk, who: 'x'.repeat(301) } } },
      { ...plan, a: { ...a, snag: 'made up' } }, { ...plan, a: { ...a, paid: undefined } }, { ...plan, a: { ...a, own: { snag: 7 } } }, { ...plan, a: { ...a, own: { other: 'x' } } },
    ];
    for (const b of bad) expect(readPlan(memory({ [PLAN_KEY]: JSON.stringify(b) }))).toBeNull();
    expect(readPlan(memory({ [PLAN_KEY]: '{not json' }))).toBeNull();
    expect(readPlan(memory())).toBeNull();
  });
  it('says so, and does not throw, when the browser blocks storage', () => {
    expect(keepPlan(blocked, plan)).toBe(false);
    expect(keepPlan(null, plan)).toBe(false);
    expect(readPlan(blocked)).toBeNull();
    expect(() => dropPlan(blocked)).not.toThrow();
  });
  it('is gone after it is dropped, and after "Delete everything"', async () => {
    const one = memory(); keepPlan(one, plan); dropPlan(one);
    expect(readPlan(one)).toBeNull();
    const all = memory(); keepPlan(all, plan);
    expect(await wipeBrowser([all], async () => {})).toBe(true);
    expect(readPlan(all)).toBeNull();
  });
});
