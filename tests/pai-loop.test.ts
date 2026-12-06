/**
 * The first PAI loop's logic, with synthetic people only. Each block is one promise the page makes.
 */
import { DATES_LESSON, checkDraft, lessonApplied, promptWithLessons, suggestLesson } from '../lib/pai-check';
import { buildPaiExport, parsePaiExport } from '../lib/pai-export';
import { experiment, followUp, ikigaiDraft, outcomeChoices, reflect } from '../lib/pai-interview';
import { firstResultPrompt } from '../lib/onboarding';
import { plainRecord, readPublicRecord } from '../lib/pai-receipt';
import { EMPTY_TALK, addLog, emptyProfile, type Talk } from '../lib/pai-profile';
import { earned, receiptOf, verifyCorrection } from '../lib/pai-receipt';

const CONTEXT = 'We spoke on Tuesday. I promised a report. No date was agreed.';
const INVENTED = 'Thanks for the call on Tuesday. I will send the report by March 14.';
const FIXED = 'Thanks for the call on Tuesday. I will send the report; the date is unconfirmed, could you confirm March 14?';

describe('draft check', () => {
  test('a deadline the context lacks is caught, and the context date is not', () => {
    const r = checkDraft(INVENTED, CONTEXT);
    expect(r.verdict).toBe('veto');
    expect(r.unconfirmed.map((h) => h.text)).toEqual(['March 14']);
    expect(r.confirmed.map((h) => h.text)).toEqual(['Tuesday']);
    expect(suggestLesson(r)).toBe(DATES_LESSON);
  });
  test('nothing to compare is not a pass', () => {
    expect(checkDraft(INVENTED, '').verdict).toBe('not-checked');
    expect(checkDraft('Thanks for the call.', CONTEXT).verdict).toBe('not-checked');
    expect(suggestLesson(checkDraft(INVENTED, ''))).toBeNull();
  });
  test('the revised draft that flags the date passes; one that repeats it does not', () => {
    const before = checkDraft(INVENTED, CONTEXT);
    expect(lessonApplied({ kind: 'dates' }, before, FIXED, CONTEXT).verdict).toBe('pass');
    expect(lessonApplied({ kind: 'dates' }, before, INVENTED, CONTEXT).verdict).toBe('veto');
    expect(lessonApplied({ kind: 'note' }, before, FIXED, CONTEXT).verdict).toBe('not-checked');
    expect(lessonApplied({ kind: 'dates' }, checkDraft(FIXED, CONTEXT), FIXED, CONTEXT).verdict).toBe('not-checked');
  });
  test('the copied prompt holds the task, the facts and the approved lessons, and nothing else', () => {
    const p = promptWithLessons('Rewrite this.', [{ text: DATES_LESSON }], CONTEXT);
    expect(p).toBe(`Rewrite this.\n\nWhat I know for sure:\n${CONTEXT}\n\nRules I have learned to give you:\n1. ${DATES_LESSON}`);
  });
});

describe('interview', () => {
  const teacher: Talk = { ...EMPTY_TALK, gives: 'Explaining things', asked: 'their resume', who: 'people starting over', change: 'more time' };
  const fixer: Talk = { ...EMPTY_TALK, gives: 'Fixing what is broken', who: 'my neighbours' };
  test('two people get different follow-ups and experiments, each from their own words', () => {
    const [a, b] = [followUp(teacher)!, followUp(fixer)!];
    expect(a.text).toContain('their resume');
    expect(b.text).toContain('my neighbours');
    expect(a.text).not.toBe(b.text);
    expect(experiment(teacher)).toContain('their resume');
    expect(experiment(fixer)).toContain('fixing what is broken');
    expect(experiment(teacher)).not.toBe(experiment(fixer));
  });
  test('everything skipped: no follow-up, no statement, no experiment, and it says so', () => {
    expect(followUp(EMPTY_TALK)).toBeNull();
    expect(ikigaiDraft(EMPTY_TALK)).toBe('');
    expect(experiment(EMPTY_TALK)).toBe('');
    expect(reflect(EMPTY_TALK)).toMatch(/kept nothing/);
  });
  test('the outcome a person picks carries their own words into the plan request', () => {
    const t: Talk = { ...EMPTY_TALK, asked: 'How to write a letter to their landlord', who: 'Older people on my street' };
    const [try_, help] = outcomeChoices(t, { experiment: experiment(t) });
    expect(help).toBe('Help older people on my street with how to write a letter to their landlord');
    expect(try_).toContain('how to write a letter to their landlord');
    expect(try_.length).toBeLessThanOrEqual(300); // MAX_JOB: the plan request cuts anything longer
    expect(firstResultPrompt({ job: help, ais: [], never: [] })).toContain('letter to their landlord');
    expect(outcomeChoices({ ...EMPTY_TALK, who: 'my neighbours' }, { experiment: '' })).toEqual(['Help my neighbours']);
  });
  test('the reflection holds only words the person gave', () => {
    const r = reflect(fixer);
    expect(r).toContain('Fixing what is broken');
    expect(r).not.toMatch(/resume|more time/);
  });
});

describe('backup', () => {
  const profile = addLog({ ...emptyProfile(), paiName: 'Sage', agentId: 'agent-synthetic-1', lessons: [{ text: DATES_LESSON, kind: 'dates' as const, at: '2026-12-04T00:00:00.000Z' }] }, { kind: 'lesson', verdict: '', note: 'Lesson approved.' });
  const agent = { id: 'agent-synthetic-1', apiKey: ['synthetic', 'key'].join('-'), createdAt: 1 };
  test('round trip keeps the identity, the lesson and the key', async () => {
    const got = await parsePaiExport(await buildPaiExport(profile, agent, []));
    expect(got.ok && got.checked).toBe(true);
    if (!got.ok) return;
    expect(got.profile.agentId).toBe('agent-synthetic-1');
    expect(got.profile.lessons[0].text).toBe(DATES_LESSON);
    expect(got.agent).toEqual(agent);
  });
  test('a changed file is refused', async () => {
    const text = (await buildPaiExport(profile, agent, [])).replace('agent-synthetic-1', 'agent-synthetic-2');
    expect((await parsePaiExport(text)).ok).toBe(false);
  });
  test('a receipt in the wrong shape, or for another ID, is dropped on restore', async () => {
    const forged = [{}, { receipt: { outcome: 'verified' }, signed: true }] as never[];
    const got = await parsePaiExport(await buildPaiExport(profile, agent, forged));
    expect(got.ok && got.receipts).toEqual([]);
  });
  test('garbage is refused, not loaded as an empty PAI', async () => {
    expect((await parsePaiExport('not json')).ok).toBe(false);
  });
});

describe('receipts', () => {
  const hex = (c: string) => c.repeat(64);
  const receipt = {
    schema: 'repid.pai-correction-receipt/1', id: 'r1', agent_id: 'agent-synthetic-1', verifier: { id: 'verifier-synthetic', kind: 'engine' }, category: 'draft-correction',
    lesson: 'flag-unconfirmed-dates', outcome: 'verified', checked_at: '2026-12-04T00:00:00.000Z', original_sha256: hex('a'), revised_sha256: hex('b'), context_sha256: hex('c'),
    evidence: { dates_caught: 1, dates_fixed: 1, dates_still_unconfirmed: 0 }, scope: 'dates only', draft_text: 'must not be kept',
    signer: { alg: 'ed25519', public_key: `0x${hex('d')}`, fingerprint: `0x${hex('e')}` },
  };
  test('a well-formed receipt for this ID is kept, minus anything extra it carried', () => {
    const s = receiptOf({ receipt, signature: 'sig', signed: true }, 'agent-synthetic-1')!;
    expect(s.signed).toBe(true);
    expect(s.receipt.signer?.fingerprint).toBe(`0x${hex('e')}`); // the signature covers it, so it must survive a backup
    expect(JSON.stringify(s)).not.toContain('must not be kept');
  });
  test('wrong ID, wrong shape or no signature flag is refused or marked unsigned', () => {
    expect(receiptOf({ receipt }, 'agent-other')).toBeNull();
    expect(receiptOf({ receipt: { ...receipt, original_sha256: 'short' } }, 'agent-synthetic-1')).toBeNull();
    expect(receiptOf({ receipt, signature: 'sig' }, 'agent-synthetic-1')!.signed).toBe(false);
    expect(receiptOf({ receipt: { ...receipt, signer: null }, signature: 'sig', signed: true }, 'agent-synthetic-1')!.signed).toBe(false);
  });
  test('the outside checker is off by default and sends nothing', async () => {
    const calls: unknown[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = ((...a: unknown[]) => { calls.push(a); return Promise.reject(new Error('no network in this test')); }) as typeof fetch;
    try { expect((await verifyCorrection({ id: 'agent-synthetic-1', apiKey: 'k' }, INVENTED, FIXED, CONTEXT)).state).toBe('not-checked'); }
    finally { globalThis.fetch = real; }
    expect(calls).toHaveLength(0);
  });
  test('creating the ID tries once more when no answer arrives, and stops at an answer', async () => {
    jest.resetModules();
    process.env.NEXT_PUBLIC_REPID_ENGINE_URL = 'https://engine.invalid';
    const { createPaiId } = await import('../lib/pai-receipt');
    const real = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (() => { calls += 1; return calls === 1 ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(new Response(JSON.stringify({ agent_id: 'agent-synthetic-9' }), { status: 201 })); }) as typeof fetch;
    try {
      expect((await createPaiId()).ok).toBe(true);
      expect(calls).toBe(2); // the point: one failed call, then exactly one more
      globalThis.fetch = (() => { calls += 1; return Promise.reject(new TypeError('Failed to fetch')); }) as typeof fetch;
      expect(await createPaiId()).toEqual({ ok: false, why: 'unreachable' });
      expect(calls).toBe(4);
    } finally { globalThis.fetch = real; delete process.env.NEXT_PUBLIC_REPID_ENGINE_URL; }
  });
  test('creating the ID and zero-change events are not earned work', () => {
    const at = '2026-12-04T00:00:00.000Z';
    expect(earned([{ type: 'GENESIS', at, before: 0, after: 200 }, { type: 'X', at, before: 200, after: 200 }])).toEqual([]);
    expect(earned([{ type: 'PAI_CORRECTION_VERIFIED', at, before: 200, after: 203 }])).toHaveLength(1);
  });
});

describe('the public record in plain words', () => {
  const genesis = { type: 'GENESIS', at: '2026-12-04T00:00:00.000Z', before: 0, after: 200 };
  it('a new PAI has no verified work and its number is called a starting point', () => {
    const s = plainRecord({ state: 'read', score: 200, tier: 'PROBATIONARY', events: [genesis], historyRead: true });
    expect(s.headline).toBe('No verified work yet.');
    expect(s.detail).toMatch(/starts at 200.*not a grade/);
    expect(`${s.headline} ${s.detail}`).not.toMatch(/PROBATIONARY|ERC-8004|x402/);
  });
  it('counts only work that moved the score, and says nothing when the history was not read', () => {
    const fix = { type: 'PAI_CORRECTION_VERIFIED', at: '2026-12-05T00:00:00.000Z', before: 200, after: 201 };
    const same = { type: 'PAI_CORRECTION_VERIFIED', at: '2026-12-05T01:00:00.000Z', before: 201, after: 201 };
    expect(plainRecord({ state: 'read', score: 201, tier: '', events: [genesis, fix, same], historyRead: true }).headline).toBe('1 piece of checked work.');
    const off = plainRecord({ state: 'not-checked', reason: 'Could not reach the engine.' });
    expect(off.work).toHaveLength(0);
    expect(off.detail).toMatch(/Nothing is said here about its work/);
  });
  it('a score with no readable history says the history was not read, never "no verified work"', () => {
    const s = plainRecord({ state: 'read', score: 200, tier: '', events: [], historyRead: false });
    expect(s.headline).toBe('Its history was not read just now.');
    expect(`${s.headline} ${s.detail}`).not.toMatch(/No verified work|starting point/);
  });
  it('a score change of a kind it does not know is counted apart and not called checked', () => {
    const odd = { type: 'SELF_REPORT', at: '2026-12-05T00:00:00.000Z', before: 200, after: 210 };
    const s = plainRecord({ state: 'read', score: 210, tier: '', events: [genesis, odd], historyRead: true });
    expect(s.work).toHaveLength(0);
    expect(s.headline).toBe('No work this page can call checked.');
    expect(s.detail).toMatch(/1 other score change; this page does not know who checked it/);
  });
});

describe('the public record in plain words: edges', () => {
  const genesis = { type: 'GENESIS', at: '2026-12-04T00:00:00.000Z', before: 0, after: 200 };
  it('a type named like an inherited object property is not taken for a known checker', () => {
    const odd = { type: 'toString', at: '2026-12-05T00:00:00.000Z', before: 200, after: 205 };
    const s = plainRecord({ state: 'read', score: 205, tier: '', events: [genesis, odd], historyRead: true });
    expect(s.work).toHaveLength(0);
    expect(s.detail).toMatch(/1 other score change/);
  });
  it('a checked event that left the score alone is not "nobody checked anything" and not a starting score', () => {
    const same = { type: 'PAI_CORRECTION_VERIFIED', at: '2026-12-05T01:00:00.000Z', before: 200, after: 200 };
    const s = plainRecord({ state: 'read', score: 200, tier: '', events: [genesis, same], historyRead: true });
    expect(s.headline).toBe('No work this page can call checked.');
    expect(s.detail).toMatch(/1 event that did not change the score/);
    expect(`${s.headline} ${s.detail}`).not.toMatch(/Nobody else|starts at|starting point/);
  });
  it('every detail names the score exactly once, which the record card relies on', () => {
    const fix = { type: 'PAI_CORRECTION_VERIFIED', at: '2026-12-05T00:00:00.000Z', before: 200, after: 201 };
    for (const rec of [
      { state: 'read' as const, score: 200, tier: '', events: [genesis], historyRead: true },
      { state: 'read' as const, score: 200, tier: '', events: [], historyRead: false },
      { state: 'read' as const, score: 201, tier: '', events: [genesis, fix], historyRead: true },
    ]) expect(plainRecord(rec).detail.split(String(rec.score))).toHaveLength(2);
  });
});

describe('reading the public record: the history', () => {
  const real = globalThis.fetch;
  afterEach(() => { globalThis.fetch = real; delete process.env.NEXT_PUBLIC_REPID_ENGINE_URL; });
  // The module reads the engine address when it loads, so it is loaded after the address is set.
  // Without that every case below would return "no engine address" and assert nothing.
  const read = async (history: { ok: boolean; body: unknown }) => {
    jest.resetModules();
    process.env.NEXT_PUBLIC_REPID_ENGINE_URL = 'https://engine.invalid';
    const m = await import('../lib/pai-receipt');
    globalThis.fetch = (async (url: unknown) => String(url).endsWith('/history')
      ? new Response(JSON.stringify(history.body), { status: history.ok ? 200 : 500 })
      : new Response(JSON.stringify({ score: 200, tier: 'PROBATIONARY' }), { status: 200 })) as typeof fetch;
    const r = await m.readPublicRecord('pai-test');
    if (r.state !== 'read') throw new Error(`the score was not read: ${r.reason}`);
    return { r, plain: m.plainRecord(r) };
  };
  const row = { event_type: 'GENESIS', created_at: '2026-12-04T00:00:00.000Z', repid_before: 0, repid_after: 200 };
  it.each([
    ['a failed history call', { ok: false, body: {} }],
    ['a shape it does not know', { ok: true, body: { rows: [row] } }],
    ['a row it cannot read', { ok: true, body: [row, { event_type: 'X' }] }],
    ['a list shorter than the count sent with it', { ok: true, body: { count: 2, events: [{ repid_score: 200, recorded_at: '2026-12-06T03:00:00.000+00:00', delta_from_previous: 0, event_type: 'GENESIS' }] } }],
    ['a row whose score before is unknown', { ok: true, body: { events: [{ repid_score: 201, recorded_at: '2026-12-06T04:00:00.000+00:00', delta_from_previous: null, event_type: 'PAI_CORRECTION_VERIFIED' }, { repid_score: 200, recorded_at: '2026-12-06T03:00:00.000+00:00', delta_from_previous: 0, event_type: 'GENESIS' }] } }],
  ])('%s is marked not read', async (_n, h) => {
    const { r, plain } = await read(h);
    expect(r.historyRead).toBe(false);
    expect(r.events).toHaveLength(0); // nothing from a partial history is passed on to be claimed
    expect(plain.headline).toBe('Its history was not read just now.');
  });
  it('a history that came back whole is marked read', async () => {
    const { r, plain } = await read({ ok: true, body: [row] });
    expect(r.historyRead).toBe(true);
    expect(plain.headline).toBe('No verified work yet.');
  });
  it("reads the engine's own row shape: recorded_at, repid_score, delta_from_previous", async () => {
    const live = { agent_id: 'pai-test', count: 2, events: [
      { repid_score: 201, recorded_at: '2026-12-06T04:00:00.000+00:00', delta_from_previous: 1, event_type: 'PAI_CORRECTION_VERIFIED' },
      { repid_score: 200, recorded_at: '2026-12-06T03:04:17.247722+00:00', delta_from_previous: 0, event_type: 'GENESIS' },
    ] };
    const { r, plain } = await read({ ok: true, body: live });
    expect(r.historyRead).toBe(true);
    expect(r.events).toHaveLength(2);
    expect(r.events[0]).toEqual({ type: 'PAI_CORRECTION_VERIFIED', at: '2026-12-06T04:00:00.000+00:00', before: 200, after: 201 });
    expect(plain.headline).toBe('1 piece of checked work.');
  });
});
