import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BANNED, COUNTS_KEY, EVENTS, LEAVING_REASONS, TOUR, bannedIn, countEvent, firstResultPrompt, isCrisis, newRefId, proLeadRow,
  readCounts, readRef, shareLink, shareText, ackWasSent, giftLink, forgetOnboarding, MY_REF_KEY, REF_KEY, REF_SENT_KEY, REF_STEPS, REF_TRACK_PATH, refRetry, refStepRow, refSink,
} from '../lib/onboarding';

const PAGES = ['app/ikigai/page.tsx', 'app/ikigai/layout.tsx', 'components/pai/crisis-pause.tsx', 'app/what-is-trustshell/page.tsx', 'app/get-pai/page.tsx', 'app/my-pai/page.tsx', 'app/professional/page.tsx', 'components/onboarding-bar.tsx', 'components/pai/interview.tsx', 'components/pai/draft-check.tsx', 'components/pai/record-card.tsx'];
const src = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');
/** What a visitor can read: text between tags and inside quotes, with code comments removed. */
const visible = (f: string) => src(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/^import .*$/gm, '');
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

describe('onboarding: the words', () => {
  it('has five tour screens, each one question and one short answer', () => {
    expect(TOUR).toHaveLength(5);
    for (const s of TOUR) {
      expect(s.hero.split(/\s+/).length).toBeLessThanOrEqual(12);
      // The first screen leads with a statement (the Chief of Staff wording), not a question.
      if (s !== TOUR[0]) expect(s.question.endsWith('?')).toBe(true);
      expect(s.answer.split(/\s+/).length).toBeLessThanOrEqual(48);
      expect(s.proof.length).toBeGreaterThan(0);
      for (const p of s.proof) if (p.href?.startsWith('http')) expect(p.href.startsWith('https://')).toBe(true);
    }
  });

  it('uses no banned word in the tour or on any onboarding screen', () => {
    const tour = TOUR.map((s) => [s.hero, s.question, s.answer, ...s.proof.map((p) => p.text)].join(' ')).join(' ');
    expect(bannedIn(tour)).toEqual([]);
    for (const f of PAGES) {
      // Storage key names and the engine-address constant are code, not copy.
      const text = visible(f).replace(/trustshell\.[a-z-]+\.v1|REPID_ENGINE_URL/g, '');
      expect({ f, banned: bannedIn(text) }).toEqual({ f, banned: [] });
    }
  });

  it('never says the PAI acted, and never promises memory beyond this browser', () => {
    for (const f of PAGES) {
      const text = visible(f);
      expect(text).not.toMatch(/remember (you|this) (next time|everywhere)|on all your devices|we will reply within|business day/i);
    }
    expect(visible('app/my-pai/page.tsx')).toMatch(/saved in this browser/i);
    expect(visible('app/professional/page.tsx')).toMatch(/No automatic email is sent yet/);
  });

  it('never intercepts the Back button', () => {
    for (const f of PAGES) expect(visible(f)).not.toMatch(/beforeunload|onpopstate\s*=|history\.go\(1\)|preventDefault\(\)[^\n]*popstate/);
  });
});

describe('onboarding: the first-result prompt', () => {
  const p = firstResultPrompt({ job: 'Plan my week', ais: ['ChatGPT', 'None yet'], never: ['Never spend money'] });
  it('carries the visitor\'s own answers and the three promised parts', () => {
    expect(p).toContain('Plan my week');
    expect(p).toContain('ChatGPT');
    expect(p).not.toContain('None yet');
    expect(p).toContain('Never spend money');
    for (const part of ['FIRST STEPS:', 'WHAT I ASSUMED:', 'PASTE THIS:']) expect(p).toContain(part);
    expect(p).toMatch(/only advise and draft/);
    expect(p).toMatch(/the helper, not for the people they help/);
    expect(p).toMatch(/Do not add a name, place, object or problem they did not mention/);
  });
  it('bounds what it sends and carries a correction with the earlier answer', () => {
    const long = firstResultPrompt({ job: 'x'.repeat(5000), ais: [], never: [] });
    expect(long.length).toBeLessThan(1500);
    const fixed = firstResultPrompt({ job: 'Plan my week', ais: [], never: [], correction: 'I work nights', before: 'FIRST STEPS: 1. Wake at 6' });
    expect(fixed).toContain('I work nights');
    expect(fixed).toContain('Wake at 6');
  });
  it('never carries the visitor\'s name, even when a caller passes one', () => {
    // The name form says we don't add the person's own name to what we send. The cast stands for a caller that adds a name back.
    const named = { job: 'Plan my week', ais: [], never: [], called: 'Alex', first: 'Alexandra', nick: 'Alex', paiName: 'Juno' } as Parameters<typeof firstResultPrompt>[0];
    expect(firstResultPrompt(named)).not.toMatch(/Alex|Juno/);
    const asked = src('app/my-pai/page.tsx').match(/const asked = \(\): FirstAsk => \(\{[\s\S]*?\n  \}\);/)?.[0] ?? '';
    expect(asked).toContain('job:'); // the block was found
    expect(asked).not.toMatch(/calledName|profile\.(first|nick|paiName)\b/);
    // The PAI's own name does go out with a chat or a job, so neither page may say it stays.
    expect(src('app/my-pai/page.tsx')).not.toContain('These names stay in this browser');
    expect(src('public/privacy.html')).toContain("Your PAI's name can go to our engine");
  });
});

describe('onboarding: the safety pause', () => {
  it('catches plain and indirect phrases', () => {
    for (const t of ['I want to kill myself', 'thinking about suicide', "I don't want to be here anymore", 'everyone is better off without me', 'I might hurt myself', 'No one would miss me', 'I do not want to be here anymore', 'I cannot go on', "Life isn't worth living", 'I just want to disappear', "I can't go on like this"])
      expect({ t, hit: isCrisis(t) }).toEqual({ t, hit: true });
  });
  it('lets ordinary requests through', () => {
    for (const t of ['Plan my week', 'Help me end the meeting on time', 'My inbox is killing my mornings']) expect({ t, hit: isCrisis(t) }).toEqual({ t, hit: false });
  });
});

describe('onboarding: counting', () => {
  it('counts steps by name and stores nothing else', () => {
    const s = memory();
    countEvent(s, 'interview_started');
    countEvent(s, 'interview_started');
    countEvent(s, 'exit_cost');
    expect(readCounts(s)).toEqual({ interview_started: 2, exit_cost: 1 });
    expect(Object.keys(JSON.parse(s.m.get(COUNTS_KEY)!)).every((k) => (EVENTS as readonly string[]).includes(k))).toBe(true);
  });
  it('Delete everything leaves no count, ref or sent marker behind', () => {
    const m = new Map<string, string>([[COUNTS_KEY, '{}'], [REF_KEY, 'a'], [MY_REF_KEY, 'b'], ['trustshell.pro-sent.v1', 'c'], [REF_SENT_KEY, '[]'], ['other', 'kept']]);
    forgetOnboarding({ removeItem: (k: string) => void m.delete(k) });
    expect([...m.keys()]).toEqual(['other']);
  });
  it('ignores a name that is not a step, so typed text cannot be counted', () => {
    const s = memory();
    countEvent(s, 'my secret answer' as never);
    expect(readCounts(s)).toEqual({});
  });
  it('has one exit event per leaving reason, and survives a blocked store and a broken sink', () => {
    for (const r of LEAVING_REASONS) expect(EVENTS).toContain(`exit_${r.id}`);
    expect(() => countEvent(null, 'tour_view', () => { throw new Error('sink down'); })).not.toThrow();
    expect(readCounts({ getItem: () => 'not json', setItem: () => {} })).toEqual({});
  });
});

describe('onboarding: counting a shared link', () => {
  const mem = (init: Record<string, string> = {}) => { const m = new Map(Object.entries(init)); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('a visit with no tag, or with a tag we would not write, sends nothing', () => {
    expect(refStepRow(mem(), 'tour_view')).toBeNull();
    expect(refStepRow(mem({ [REF_KEY]: 'Bad Tag!' }), 'tour_view')).toBeNull();
  });

  it('reports only the three steps, as tag and step, and marks only a saved PAI as converted', () => {
    const s = mem({ [REF_KEY]: 'aideaguy' });
    expect(REF_STEPS).toEqual(['tour_view', 'first_result_shown', 'profile_saved']);
    expect(refStepRow(s, 'tour_view')).toEqual({ ref_code: 'aideaguy:tour_view', source_type: 'share_link' });
    expect(refStepRow(s, 'first_result_shown')).toEqual({ ref_code: 'aideaguy:first_result_shown', source_type: 'share_link' });
    expect(refStepRow(s, 'profile_saved', () => 'sid')).toEqual({ ref_code: 'aideaguy:profile_saved', source_type: 'share_link', session_id: 'sid' });
    for (const e of ['share_tap', 'first_result_corrected', 'exit_cost'] as const) expect(refStepRow(s, e)).toBeNull();
  });

  it('sends a step once: marked after the engine accepts it, tried again after a failure', async () => {
    const s = mem({ [REF_KEY]: 'aideaguy' });
    const calls: Array<[string, any]> = [];
    let ok = false;
    const post = (async (u: string, init: any) => { calls.push([u, init]); return { ok } as Response; }) as unknown as typeof fetch;
    const sink = refSink(s, 'https://engine.example/', post);
    sink('tour_view'); await tick();
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe('https://engine.example' + REF_TRACK_PATH);
    expect(JSON.parse(calls[0][1].body)).toEqual({ ref_code: 'aideaguy:tour_view', source_type: 'share_link' });
    expect(JSON.parse(s.m.get(REF_SENT_KEY)!)).toEqual(['?aideaguy:tour_view']); // refused: pending, so it goes again
    ok = true;
    sink('tour_view'); await tick();
    sink('tour_view'); await tick();
    expect(calls).toHaveLength(2);
    expect(JSON.parse(s.m.get(REF_SENT_KEY)!)).toEqual(['aideaguy:tour_view']);
  });

  it('counts a second link in the same browser, and one request for a step fired twice at once', async () => {
    const s = mem({ [REF_KEY]: 'aideaguy', [REF_SENT_KEY]: JSON.stringify(['aideaguy:tour_view']) });
    expect(refStepRow(s, 'tour_view')).toBeNull();
    s.m.set(REF_KEY, 'friend-b');
    expect(refStepRow(s, 'tour_view')).toEqual({ ref_code: 'friend-b:tour_view', source_type: 'share_link' });
    const calls: string[] = [];
    const post = (async (_u: string, init: any) => { calls.push(init.body); await tick(); return { ok: true } as Response; }) as unknown as typeof fetch;
    refSink(s, 'https://e', post)('tour_view');
    refSink(s, 'https://e', post)('tour_view');
    await tick(); await tick();
    expect(calls).toHaveLength(1);
    expect(JSON.parse(s.m.get(REF_SENT_KEY)!)).toEqual(['aideaguy:tour_view', 'friend-b:tour_view']);
  });

  it('never throws and sends nothing typed: no engine address, a dead network, a blocked store', async () => {
    const s = mem({ [REF_KEY]: 'aideaguy' });
    const down = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect(() => refSink(s, '', down)('tour_view')).not.toThrow();
    expect(() => refSink(s, 'https://e', down)('tour_view')).not.toThrow();
    expect(() => refSink({ getItem: () => { throw new Error('blocked'); }, setItem: () => {} }, 'https://e', down)('tour_view')).not.toThrow();
    await tick();
    expect(() => refSink(s, 'https://e', down)('my secret answer' as never)).not.toThrow();
  });
});

describe('onboarding: a count whose request failed', () => {
  const mem = (init: Record<string, string> = {}) => { const m = new Map(Object.entries(init)); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('a saved PAI whose request failed is sent again on a later visit, once', async () => {
    const s = mem({ [REF_KEY]: 'aideaguy' });
    const bodies: any[] = [];
    let up = false;
    const post = (async (_u: string, init: any) => { if (!up) throw new Error('offline'); bodies.push(JSON.parse(init.body)); return { ok: true } as Response; }) as unknown as typeof fetch;
    refSink(s, 'https://e', post)('profile_saved'); await tick();
    const [pending] = JSON.parse(s.m.get(REF_SENT_KEY)!) as string[];
    expect(pending).toMatch(/^\?aideaguy:profile_saved#.+/);
    up = true;
    refRetry(s, 'https://e', post); await tick();
    refRetry(s, 'https://e', post); await tick();
    // the retry carries the id the first attempt made, not a new one
    expect(bodies).toEqual([{ ref_code: 'aideaguy:profile_saved', source_type: 'share_link', session_id: pending.split('#')[1] }]);
    expect(JSON.parse(s.m.get(REF_SENT_KEY)!)).toEqual(['aideaguy:profile_saved']);
  });

  it('an answer that arrives after Delete everything writes nothing back', async () => {
    const s = mem({ [REF_KEY]: 'aideaguy' });
    const post = (async () => { await tick(); return { ok: true } as Response; }) as unknown as typeof fetch;
    refSink(s, 'https://e', post)('tour_view');
    forgetOnboarding({ removeItem: (k: string) => void s.m.delete(k) } as never);
    await tick(); await tick();
    expect(s.m.has(REF_SENT_KEY)).toBe(false);
  });

  it('the same step reached again right after Delete everything is posted and kept as pending', async () => {
    const s = mem({ [REF_KEY]: 'aideaguy' });
    let calls = 0;
    const post = (async () => { calls += 1; await tick(); await tick(); return { ok: false } as Response; }) as unknown as typeof fetch;
    refSink(s, 'https://e', post)('tour_view');
    forgetOnboarding({ removeItem: (k: string) => void s.m.delete(k) } as never);
    s.m.set(REF_KEY, 'aideaguy');
    refSink(s, 'https://e', post)('tour_view');
    expect(calls).toBe(2);
    expect(JSON.parse(s.m.get(REF_SENT_KEY)!)).toEqual(['?aideaguy:tour_view']);
    await tick(); await tick(); await tick();
  });

  it('posts nothing when the site has no engine address', async () => {
    let calls = 0;
    const post = (async () => { calls += 1; return { ok: true } as Response; }) as unknown as typeof fetch;
    refSink(mem({ [REF_KEY]: 'aideaguy' }), '', post)('tour_view'); await tick();
    expect(calls).toBe(0);
    refSink(mem({ [REF_KEY]: 'aideaguy' }), 'https://e', post)('tour_view'); await tick();
    expect(calls).toBe(1); // the same call with an address does post, so the zero above is the guard
  });
});

describe('onboarding: tell a friend', () => {
  it('reads only a ref we could have written', () => {
    expect(readRef('?ref=aideaguy')).toBe('aideaguy');
    expect(readRef('?ref=AB12cd')).toBe('ab12cd');
    for (const bad of ['', '?ref=', '?ref=a', '?ref=<script>', '?ref=has space', `?ref=${'x'.repeat(40)}`]) expect(readRef(bad)).toBeNull();
  });
  it('builds a link that carries the ref and a message with no answers in it', () => {
    const ref = newRefId(() => 'A1B2-C3D4-E5F6-0000');
    expect(ref).toBe('a1b2c3d4e5');
    expect(readRef(new URL(shareLink('https://www.trustshell.dev/', ref)).search)).toBe(ref);
    expect(shareText('LINK')).toContain('LINK');
    expect(bannedIn(shareText('LINK'))).toEqual([]);
  });
});

describe('onboarding: the privacy page', () => {
  it('says what /my-pai and /professional send, where, and what is kept', () => {
    const p = src('public/privacy.html');
    const mine = p.slice(p.indexOf('id="my-pai"'), p.indexOf('id="professional"'));
    for (const must of ['/api/v1/llm/complete', 'does not keep the answer', 'older entries are not deleted', 'stay in this browser', 'Resend']) expect(mine).toContain(must);
    expect(p.slice(p.indexOf('id="professional"'))).toMatch(/Supabase[\s\S]*switched off for now/);
  });
});

describe('onboarding: the gift class link', () => {
  it('draws nothing until a real https address is set', () => {
    for (const bad of ['', 'not a url', 'http://aideaguy.dev/gift', 'javascript:alert(1)']) expect(giftLink(bad, null)).toBeNull();
  });
  it('carries where the visitor came from, and falls back to trustshell', () => {
    expect(giftLink('https://www.aideaguy.dev/gift.html', null)).toBe('https://www.aideaguy.dev/gift.html?ref=trustshell');
    expect(giftLink('https://www.aideaguy.dev/gift.html', '<script>')).toBe('https://www.aideaguy.dev/gift.html?ref=trustshell');
  });
});

describe('onboarding: Professional enquiries', () => {
  it('mentions a confirmation email only when the engine says mail is switched on', () => {
    expect(ackWasSent({ ok: true, mode: 'live' })).toBe(true);
    for (const no of [null, 'live', {}, { ok: true, mode: 'test' }, { ok: false, mode: 'live' }, { mode: 'live' }]) expect(ackWasSent(no)).toBe(false);
  });
  it('builds one row for the signup table, with the note and ref in metadata', () => {
    expect(proLeadRow({ name: ' Dana ', email: ' Dana@Corp.com ', note: ' Board packs ', ref: 'aideaguy' })).toEqual({
      email: 'dana@corp.com', source: 'trustshell.dev/professional', metadata: { kind: 'professional', name: 'Dana', note: 'Board packs', ref: 'aideaguy' },
    });
  });
  it('sends nothing without a name and a real address', () => {
    expect(proLeadRow({ name: '', email: 'a@b.co', note: '', ref: null })).toBeNull();
    expect(proLeadRow({ name: 'Dana', email: 'not-an-email', note: '', ref: null })).toBeNull();
  });
  it('lists every banned word in lower case, so the check cannot miss by case', () => {
    for (const b of BANNED) expect(b).toBe(b.toLowerCase());
  });
});

describe('onboarding: a browser that refuses storage', () => {
  const fs = require('fs') as typeof import('fs');
  const { browserStore, countEvent } = require('../lib/onboarding') as typeof import('../lib/onboarding');
  const gate = require('../lib/agent-gate') as typeof import('../lib/agent-gate');
  const boom = () => { throw new Error('SecurityError'); };
  const refusals: Record<string, object> = {
    'reading localStorage throws': Object.defineProperty({}, 'localStorage', { get: boom }),
    'every localStorage call throws': { localStorage: { getItem: boom, setItem: boom, removeItem: boom } },
  };
  afterEach(() => { delete (globalThis as { window?: unknown }).window; });

  for (const [how, win] of Object.entries(refusals)) {
    it(`${how}: the plan request still gets its headers and nothing throws`, () => {
      (globalThis as { window?: unknown }).window = win;
      (globalThis as { localStorage?: unknown }).localStorage = undefined;
      // what each page now does on open: this line threw before the page passed browserStore()
      let sunk = 0;
      expect(() => countEvent(browserStore(), 'tour_view', () => { sunk += 1; })).not.toThrow();
      expect(sunk).toBe(1);
      expect(gate.getGateToken()).toBeNull();
      expect(gate.getGateEmail()).toBeNull();
      expect(gate.tokenHeader()).toEqual({});
    });
  }

  // Storage that works, reached the way a browser offers it: on window. This runs under node, which has no
  // bare localStorage name, so a read that skips window fails here as well as in the refused cases above.
  it('with working storage the saved token and address are read back and sent', () => {
    const kept: Record<string, string> = { trustshell_gate_token: 'tok-1', trustshell_gate_email: 'a@b.co' };
    const working = { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; }, removeItem: (k: string) => { delete kept[k]; } };
    (globalThis as { window?: unknown }).window = { localStorage: working };
    expect(browserStore()).toBe(working);
    expect(gate.getGateToken()).toBe('tok-1');
    expect(gate.getGateEmail()).toBe('a@b.co');
    expect(gate.tokenHeader()).toEqual({ 'x-agent-gate-token': 'tok-1' });
  });
  it('no onboarding page hands the bare localStorage name to a helper', () => {
    for (const page of ['app/what-is-trustshell/page.tsx', 'app/get-pai/page.tsx', 'app/professional/page.tsx', 'app/my-pai/page.tsx']) {
      expect(fs.readFileSync(page, 'utf8')).not.toMatch(/\((?:window\.)?localStorage\s*[,)]/);
    }
  });
});
