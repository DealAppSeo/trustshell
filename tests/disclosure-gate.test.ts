import { DisclosureGate, parseDisclosurePolicy, readDisclosureLedger, scanForFacts, templateHash, verifyPayload, type DisclosurePolicy, type DisclosureStore } from '../src/lib/disclosure-gate';
import { jcsSha256 } from '../src/lib/jcs';

// Invented people and numbers only.
const facts = { client: 'Dana Reed', floor: '61500', sector: 'bakery', illness: 'surgery', clause: 'Either party may end the lease with 30 days notice.', mixed: 'Lease offered to Ms Reed.', n: '7' };
const T = 'Median rent for a {{sector}}?';
const C = 'Is this fair? {{clause}}';
const M = 'Review: {{mixed}}';
const NAME = 'Hello {{client}}';
const policy = (over: Partial<DisclosurePolicy> = {}): DisclosurePolicy => ({
  schema: 'trustshell.disclosure-policy/1',
  expires_at: 2_000,
  destinations: {
    a: { fields: ['sector', 'clause', 'mixed'], templates: [T, C, M].map(templateHash), max_chars: 200, max_total_chars: 400 },
    b: { fields: ['clause', 'client'], templates: [C, NAME].map(templateHash), max_chars: 200, max_total_chars: 400 },
  },
  observers: [],
  never_together: [],
  documents: [],
  names: ['client'],
  ...over,
});
const KEY = Buffer.alloc(32, 7);
const mem = (): DisclosureStore & { ledger: string; head: string | null } => ({
  ledger: '', head: null,
  read() { return { ledger: this.ledger, head: this.head }; },
  append(l, h) { this.ledger += l; this.head = h; },
});
function gate(p: unknown = policy(), store = mem(), f: Record<string, string> = facts) {
  return { store, g: new DisclosureGate({ policy: p, facts: f, key: KEY, store, nowS: () => 1_000 }) };
}
const why = (p: unknown, destination: string, template: string) => gate(p).g.decide({ destination, template }).record.reasons;

test('releases an allowed fact and commits to the exact bytes', () => {
  const { g } = gate();
  const d = g.decide({ destination: 'a', template: T });
  expect(d.ok && d.payload).toBe('Median rent for a bakery?');
  expect(verifyPayload(d.record, 'Median rent for a bakery?', g.opening(1))).toBe(true);
  expect(verifyPayload(d.record, 'Median rent for a bakery!', g.opening(1))).toBe(false);
  expect(verifyPayload(d.record, 'Median rent for a bakery?', g.opening(2))).toBe(false);
});

test('denies by default', () => {
  expect(why(policy(), 'c', T)).toEqual(['DESTINATION_NOT_ALLOWED']);
  expect(why(policy(), '__proto__', T)).toEqual(['DESTINATION_NOT_ALLOWED']);
  expect(why(policy(), 'a', 'She is recovering, keep it quiet')).toEqual(['TEMPLATE_NOT_APPROVED']);
  expect(why(policy(), 'b', T)).toEqual(['TEMPLATE_NOT_APPROVED']); // a fallback needs its own permission
  const p = policy();
  p.destinations.a!.templates.push(templateHash(NAME));
  expect(why(p, 'a', NAME)).toEqual(['FACT_NOT_ALLOWED:client']);
  expect(why(policy({ expires_at: 1_000 }), 'a', T)).toEqual(['POLICY_EXPIRED']);
});

test('a reputation score cannot widen the policy', () => {
  expect(parseDisclosurePolicy({ ...policy(), repid: 9999 })).toBeNull();
  expect(gate().g.decide({ destination: 'a', template: T, repid: 9999 } as never).record.reasons).toContain('REQUEST_MALFORMED');
});

test('refuses an approved fact that carries another one inside it', () => {
  expect(why(policy(), 'a', M)).toEqual(['FACT_INSIDE_TEXT:client']);
});

test('two documents may share wording; a secret may not be hidden that way', () => {
  const twin = { ...facts, other: facts.clause + ' Rent is due monthly.' };
  const ask = (documents: string[]) => gate(policy({ documents }), mem(), twin).g.decide({ destination: 'a', template: C }).record.reasons;
  expect(ask([])).toEqual(['FACT_INSIDE_TEXT:other']);
  expect(ask(['other'])).toEqual([]);
  expect(why(policy({ documents: ['clause'] }), 'a', M)).toEqual(['FACT_INSIDE_TEXT:client']);
});

test('limits hold across requests, retries, restarts and grouped observers', () => {
  const p = policy({ observers: [['a', 'b']], never_together: [['sector', 'client']] });
  const one = gate(p);
  expect(one.g.decide({ destination: 'a', template: T }).ok).toBe(true);
  const two = gate(p, one.store);
  expect(two.g.decide({ destination: 'b', template: NAME }).record.reasons).toEqual(['NEVER_TOGETHER:0']);
  expect(gate(policy({ never_together: [['sector', 'client']] })).g.decide({ destination: 'b', template: NAME }).ok).toBe(true);
  const small = policy();
  small.destinations.a!.max_total_chars = 30;
  const r = gate(small);
  expect(r.g.decide({ destination: 'a', template: T }).ok).toBe(true);
  expect(r.g.decide({ destination: 'a', template: T }).record.reasons).toEqual(['TOTAL_EXCEEDED']);
});

test('records hold no private value and no plain hash of one', () => {
  const { g, store } = gate();
  g.decide({ destination: 'b', template: NAME });
  g.decide({ destination: '61500', template: 'surgery {{61500}}' });
  g.decide({ destination: 'a', template: '61500' });
  const p = policy();
  p.destinations.a!.templates.push(templateHash('61500'));
  expect(gate(p, store).g.decide({ destination: 'a', template: '61500' }).record.reasons).toEqual(['FACT_INSIDE_TEXT:floor']);
  for (const v of ['Dana', 'Reed', 'surgery', '61500', templateHash('61500'), templateHash('61500').slice(0, 16)]) expect(store.ledger).not.toContain(v);
  expect(readDisclosureLedger(store.ledger)).toHaveLength(4);
});

test('an edited, shortened, re-hashed or emptied ledger releases nothing', () => {
  const { g, store } = gate();
  g.decide({ destination: 'a', template: T });
  g.decide({ destination: 'a', template: C });
  const [l1, l2] = store.ledger.trim().split('\n') as [string, string];
  const body = { ...JSON.parse(l2), chars: 0 };
  delete body.hash;
  const rehashed = JSON.stringify({ ...body, hash: jcsSha256(body) });
  expect(readDisclosureLedger(`${l1}\n${rehashed}\n`)).toHaveLength(2); // the chain alone accepts it
  for (const ledger of [store.ledger.replace('ALLOWED', 'DENIED'), l2, l1, `${l1}\n${rehashed}`, store.ledger.trimEnd(), '']) {
    expect(() => gate(policy(), Object.assign(mem(), { ledger, head: store.head })).g.decide({ destination: 'a', template: T })).toThrow(/broken/);
  }
});

test('a decision that was not surely recorded releases nothing, then or later', () => {
  for (const append of [() => { throw new Error('disk full'); }, async () => undefined, () => void setTimeout(() => undefined, 1)]) {
    const { g } = gate(policy(), Object.assign(mem(), { append }));
    expect(() => g.decide({ destination: 'a', template: T })).toThrow(/disk full|did not keep/);
    expect(() => g.decide({ destination: 'a', template: T })).toThrow(/broken/);
  }
});

test('limits cannot be reset by editing a returned record or by opening a second gate', () => {
  const p = policy();
  p.destinations.a!.max_total_chars = 30;
  const { g, store } = gate(p);
  const d = g.decide({ destination: 'a', template: T });
  d.record.chars = 0;
  d.record.fields.length = 0;
  expect(g.decide({ destination: 'a', template: T }).record.reasons).toEqual(['TOTAL_EXCEEDED']);
  expect(gate(p, store).g.decide({ destination: 'a', template: T }).record.reasons).toEqual(['TOTAL_EXCEEDED']);
});

test('an allowed fact inside another one counts toward never_together', () => {
  const p = policy({ never_together: [['sector', 'client']] });
  p.destinations.a!.fields.push('client');
  const { g } = gate(p);
  expect(g.decide({ destination: 'a', template: M }).record.fields).toEqual(['mixed', 'client']);
  expect(g.decide({ destination: 'a', template: T }).record.reasons).toEqual(['NEVER_TOGETHER:0']);
});

test('what is checked is what is used: no getter or toJSON can swap it', () => {
  const wide = policy();
  wide.destinations.a = { ...wide.destinations.a!, fields: ['client'], templates: [templateHash(NAME)] };
  const p = Object.defineProperty(policy(), 'toJSON', { value: () => wide });
  expect(gate(p).g.decide({ destination: 'a', template: NAME }).ok).toBe(false);
  const small = policy();
  small.destinations.a!.max_total_chars = 30;
  const { g, store } = gate(small);
  let first = true;
  const outer = g.decide({ get destination() { if (first) { first = false; g.decide({ destination: 'a', template: T }); } return 'a'; }, template: T });
  expect(outer.record.reasons).toEqual(['TOTAL_EXCEEDED']);
  expect(readDisclosureLedger(store.ledger)).toHaveLength(2);
});

test('a rule that names an unknown fact is refused, not ignored', () => expect(() => gate(policy({ never_together: [['sector', 'clinet']] }))).toThrow(/clinet/));

test('ungrouping two destinations does not undo what one was told for both', () => {
  const rule = { never_together: [['sector', 'client']] };
  const { g, store } = gate(policy({ ...rule, observers: [['a', 'b']] }));
  g.decide({ destination: 'a', template: T });
  expect(gate(policy(rule), store).g.decide({ destination: 'b', template: NAME }).record.reasons).toEqual(['NEVER_TOGETHER:0']);
});

test('refuses observer groups that overlap', () => expect(parseDisclosurePolicy(policy({ observers: [['a', 'b'], ['b', 'a']] }))).toBeNull());

describe('value scan', () => {
  const b64 = (s: string) => Buffer.from(s).toString('base64');
  const hex = (s: string) => Buffer.from(s).toString('hex');
  test.each([
    ['plain', 'floor is 61500'], ['commas', 'floor is $61,500.00'], ['spaced', '6 1 5 0 0'], ['k', 'about 61.5k'], ['words', 'sixty-one thousand five hundred'],
    ['words with and', 'sixty one thousand, five hundred'], ['base64', b64('floor 61500')], ['hex', hex('61500')], ['percent', '%36%31%35%30%30'], ['entities', '&#54;&#49;&#53;&#48;&#48;'],
    ['base64 twice', b64(b64('floor 61500'))], ['reversed', '00516'], ['millions', 'about 0.0615m'], ['fullwidth', '６１５００'],
  ])('finds the number written as %s', (_n, text) => expect(scanForFacts(text, { floor: '61500' }, []).found).toEqual(['floor']));
  test.each([['case', 'DANA REED'], ['surname', 'Ms. Reed'], ['zero width', 'Da\u200Bna Re\u200Bed'], ['lookalike', 'D\u0430na R\u0435\u0435d'], ['accent', 'Dána Réed'], ['joined', 'danareed']])('finds the name written with %s', (_n, text) =>
    expect(scanForFacts(text, { client: 'Dana Reed' }, [], ['client']).found).toEqual(['client']));
  test('finds a sentence taken from a long fact', () => expect(scanForFacts('Note: may end the lease with 30 days, right?', { clause: facts.clause }, []).found).toEqual(['clause']));
  test('finds it when that sentence is encoded', () => expect(scanForFacts(b64('may end the lease with 30'), { clause: facts.clause }, []).found).toEqual(['clause']));
  test.each(['12-34', '1234'])('finds the short value %s written with punctuation', (pin) => expect(scanForFacts('Code 12-34.', { pin }, []).found).toEqual(['pin']));
  test('finds a two-letter surname', () => expect(scanForFacts('Send it to Ms Li.', { client: 'Dana Li' }, [], ['client']).found).toEqual(['client']));
  test.each([['1.5 million', '1500000'], ['0.06155m', '61550'], ['one hundred and five', '105']])('finds %s', (text, n) => expect(scanForFacts(`Budget: ${text}.`, { n }, []).found).toEqual(['n']));
  test('a zero does not match everything', () => expect(scanForFacts('Review the lease.', { n: '00000' }, []).found).toEqual([]));
  test('matches single words only for facts marked as names', () => expect(scanForFacts('Median rent for a bakery?', { note: 'rent overdue' }, [])).toEqual({ found: [], not_scanned: [] }));
  test('leaves ordinary text alone and says what it could not look for', () =>
    expect(scanForFacts('The reeds by the lake are 61 cm tall; surge pricing applies.', facts, ['sector'])).toEqual({ found: [], not_scanned: ['n'] }));
  test('does not understand meaning: a paraphrase passes the scan', () => expect(scanForFacts('back once the stitches are out', { illness: 'surgery' }, []).found).toEqual([]));
});

test('a two-letter name standing alone is still a name', () => {
  expect(scanForFacts('Send it to Ms Li.', { client: 'Li' }, [], ['client'])).toEqual({ found: ['client'], not_scanned: [] });
  expect(scanForFacts('A lien on the list.', { client: 'Li' }, [], ['client']).found).toEqual([]);
  expect(scanForFacts('Send it to Ms Li.', { client: 'Li' }, []).not_scanned).toEqual(['client']);
});

test('a code with leading zeros is not read as an amount', () => {
  expect(scanForFacts('Please review one lease.', { pin: '001' }, []).found).toEqual([]);
  expect(scanForFacts('The code is 0-0-1.', { pin: '001' }, []).found).toEqual(['pin']);
});

test('the policy commitment cannot be recomputed without the key', () => {
  const p = policy();
  const { record } = gate(p).g.decide({ destination: 'a', template: T });
  expect(record.policy_commitment).toMatch(/^[0-9a-f]{64}$/);
  expect(record.policy_commitment).not.toBe(jcsSha256(p));
});

test('an abbreviated amount keeps its decimal point', () => {
  const found = (text: string, floor: string) => scanForFacts(text, { floor }, []).found.length > 0;
  for (const t of ['about 61.5k', '$61.50 K', '61.5 thousand', '0.0615 million']) expect([t, found(t, '61500')]).toEqual([t, true]);
  for (const t of ['1.5 million', '1.5m', '1,500k', '1500 thousand']) expect([t, found(t, '1500000')]).toEqual([t, true]);
  expect(found('The asking price is 615k.', '61500')).toBe(false);
  expect(found('Budget: 15 million.', '1500000')).toBe(false);
  expect(found('Budget: 11.5 million.', '1500000')).toBe(false);
});

test('an approved slot the vault does not know is refused without repeating it', () => {
  const p = policy();
  const t = 'Review {{61500}}';
  p.destinations.a!.templates.push(templateHash(t));
  const d = gate(p).g.decide({ destination: 'a', template: t });
  expect(d.ok).toBe(false);
  expect(d.record.reasons).toEqual(['FACT_UNKNOWN']);
  expect(JSON.stringify(d.record)).not.toContain('61500');
});

test('editing a returned record does not ungroup observers', () => {
  const { g } = gate(policy({ observers: [['a', 'b']], never_together: [['sector', 'client']] }));
  g.decide({ destination: 'a', template: 'unapproved' }).record.read_by.length = 0;
  expect(g.decide({ destination: 'a', template: T }).ok).toBe(true);
  const d = g.decide({ destination: 'b', template: NAME });
  expect(d.record.reasons).toEqual(['NEVER_TOGETHER:0']);
});

test('an amount is compared as a number, not as loose digits', () => {
  const found = (text: string, floor: string) => scanForFacts(text, { floor }, []).found.length > 0;
  for (const t of ['$61,500.00', '61.500', '6 1 5 0 0', '61-500', 'in 2026 61500 was', 'unit 3,61500', '00516', 'floor61500'])
    expect([t, found(t, '61500')]).toEqual([t, true]);
  for (const t of ['$615,000', '$615.00', '161500', '$1,615,000', '61,500,000']) expect([t, found(t, '61500')]).toEqual([t, false]);
  expect(found('Rent is $61,500.', '500')).toBe(false);
  expect(found('Room 516.', '615')).toBe(false);
  expect([found('The rate is 3.75.', '3.75'), found('It costs $61,500', '$61,500.00')]).toEqual([true, true]);
});

test('no template hash in a record can be guessed, released or refused', () => {
  const p = policy();
  p.destinations.a!.fields.push('floor');
  p.destinations.a!.templates.push(templateHash('61500'));
  const d = gate(p).g.decide({ destination: 'a', template: '61500' });
  expect(d.ok).toBe(true);
  expect(JSON.stringify(d.record)).not.toContain(templateHash('61500'));
});

test('what a group shared stays known to each member after they are split up', () => {
  const rule = { never_together: [['sector', 'client']] };
  const { g, store } = gate(policy(rule));
  expect(g.decide({ destination: 'a', template: T }).ok).toBe(true);
  expect(gate(policy({ ...rule, observers: [['a', 'b']] }), store).g.decide({ destination: 'b', template: C }).ok).toBe(true);
  expect(gate(policy(rule), store).g.decide({ destination: 'b', template: NAME }).record.reasons).toEqual(['NEVER_TOGETHER:0']);
});

test('a decimal value is found exactly, and only at its own decimal position', () => {
  const found = (text: string, rate: string) => scanForFacts(text, { rate }, []).found.length > 0;
  for (const v of ['3.125', '4.375', '0.875', '3.75', '12.50', '1,250.75']) expect([v, found(`The rate is ${v}.`, v)]).toEqual([v, true]);
  expect([found('It is 3.750 now', '3.75'), found('3 . 7 5', '3.75')]).toEqual([true, true]);
  expect([found('The rate is 37.5.', '3.75'), found('It costs 375', '3.75'), found('It is 13.75', '3.75')]).toEqual([false, false, false]);
  expect(found('The price is $61,500.75.', '61500')).toBe(true); // within a dollar: refused on purpose
});

test('repeating a template does not confirm an earlier one', () => {
  const { g } = gate();
  const commitments = [T, T, 'unapproved', 'unapproved'].map((template) => g.decide({ destination: 'a', template }).record.template);
  commitments.push(g.decide({ destination: 'unlisted', template: T }).record.template);
  expect(new Set(commitments).size).toBe(5);
});

test('every ordinary way to hold a number finds itself in a sentence', () => {
  for (const v of ['100.000', '1000.000', '$25.00', '5.00', '10.00%', '99.00 €', '3.75%', '12.50%', '3.75 €', '$3.75', '$300.00', '3.125', '.875', '61500', '61,500', '$1,250,000', '-500', '100%', '(949) 555-0100', '+1 949 555 0100', '2026-03-01', '3/14/2026', '192.168.0.1', '0042', 'A-1042', '10:45'])
    expect([v, scanForFacts(`We noted ${v} in the file.`, { v }, []).found]).toEqual([v, ['v']]);
});

test('a written-out amount is matched whole', () => {
  const found = (text: string, amount: string) => scanForFacts(text, { amount }, []).found.length > 0;
  expect([found('It costs one hundred thousand dollars.', '100'), found('One thousand five hundred dollars.', '1000')]).toEqual([false, false]);
  for (const t of ['one hundred dollars', 'ONE-HUNDRED', 'about onehundred']) expect([t, found(t, '100')]).toEqual([t, true]);
  for (const t of ['sixty-one thousand five hundred', 'sixty-one thousand, five hundred', 'Sixty one thousand and five hundred.']) expect([t, found(t, '61500')]).toEqual([t, true]);
});

test('repeating an unlisted destination does not confirm an earlier one', () => {
  const { g } = gate();
  const [x, y] = [T, C].map((template) => g.decide({ destination: '61500', template }).record.destination);
  expect(x).toMatch(/^unlisted:[0-9a-f]{64}$/);
  expect(x).not.toBe(y);
});

test('a magnitude after the digits makes it another amount', () => {
  const found = (text: string, amount: string) => scanForFacts(text, { amount }, []).found.length > 0;
  for (const [t, v] of [['Listed for $500k.', '500'], ['100 million dollars', '100'], ['At $250K.', '250'], ['Worth 300m.', '300'], ['Listed for $3.75 million.', '$3.75'], ['At $12.50m.', '12.50'], ['Budget $25.00 million', '$25.00'], ['At $500.00k', '500'], ['At $500.50 million', '500']] as const) expect([t, v, found(t, v)]).toEqual([t, v, false]);
  for (const [t, v] of [['Listed for $500k.', '500000'], ['100 million dollars', '100000000'], ['It is $500 kept', '500'], ['Paid 25 kinds', '$25.00']] as const) expect([t, v, found(t, v)]).toEqual([t, v, v !== '$25.00']);
});

test('a one-word fact is not found inside an unrelated word', () => {
  const found = (text: string, city: string) => scanForFacts(text, { city }, []).found.length > 0;
  expect([found('Provide a comparison of these options.', 'Paris'), found('Please review this.', 'lease')]).toEqual([false, false]);
  for (const t of ['in Paris.', 'Parisian law', 'P.a.r.i.s', 'p a r i s', 'near sirap']) expect([t, found(t, 'Paris')]).toEqual([t, true]);
});

test('a name matches whole words, a distance is not millions, and a value over several lines is read', () => {
  const name = (text: string) => scanForFacts(text, { c: 'Grant' }, [], ['c']).found.length > 0;
  expect([name('The application was granted.'), name("Grant's lease"), name('G r a n t')]).toEqual([false, true, true]);
  expect(scanForFacts('It is 500 m from the station.', { d: '500' }, []).found).toEqual(['d']);
  expect(scanForFacts('Code 1 2 3.', { code: '1\n2\n3' }, []).found).toEqual(['code']);
});
