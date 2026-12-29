import {
  FIELDS, MAX_IMPORT_CHARS, PROFILE_KEY, calledName, deleteAll, deleteField, emptyProfile, exportProfile,
  loadProfile, parseProfile, saveProfile, type PaiProfile, type Store,
} from '../lib/pai-profile';

function memoryStore(): Store & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}
const blocked: Store = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
  removeItem: () => { throw new Error('blocked'); },
};
const full = (): PaiProfile => ({
  ...emptyProfile(new Date('2026-12-02T00:00:00Z')),
  paiName: 'Juno', first: 'Alexandra', nick: 'Alex', ais: ['chatgpt'], firstJob: 'Sort my inbox each morning.',
  never: ['Never spend money.'], superpower: 'I help new managers run a calm first meeting.',
  habits: [{ kind: 'start', text: 'Write daily', cheer: true }], energy: 'alone',
});
const withField = (k: string, v: unknown) => JSON.stringify({ ...full(), [k]: v });

describe('pai-profile (device memory)', () => {
  it('saves, loads, and an export imports back to the same profile', () => {
    const store = memoryStore();
    expect(loadProfile(store)).toBeNull();
    expect(saveProfile(store, full())).toBe(true);
    expect(loadProfile(store)).toEqual(full());
    const again = parseProfile(exportProfile(full()));
    expect(again).toEqual({ ok: true, profile: full() });
  });

  it('uses the nickname when there is one, else the first name', () => {
    expect(calledName(full())).toBe('Alex');
    expect(calledName({ ...full(), nick: '  ' })).toBe('Alexandra');
  });

  it('refuses an import it cannot fully read, and says which part', () => {
    const cases: [string, string][] = [
      ['', 'nothing in that file'],
      ['not json {', 'could not be read'],
      ['[1,2]', 'not a PAI profile'],
      [withField('v', 2), 'version'],
      [withField('paiName', 7), 'paiName'],
      [withField('paiName', 'x'.repeat(31)), 'paiName'],
      [withField('never', Array(11).fill('a')), 'never'],
      [withField('habits', [{ kind: 'pause', text: 'x', cheer: true }]), 'habits'],
      [withField('energy', 'both'), 'energy'],
      [withField('created', 'yesterday'), 'created'],
      ['x'.repeat(MAX_IMPORT_CHARS + 1), 'too large'],
    ];
    for (const [text, reason] of cases) {
      const r = parseProfile(text);
      expect(r.ok).toBe(false);
      expect(r.ok ? '' : r.error).toContain(reason);
    }
  });

  it('keeps only the known fields from an import', () => {
    const r = parseProfile(withField('apiKey', 'should-not-survive'));
    expect(r.ok && Object.keys(r.profile).sort()).toEqual(Object.keys(full()).sort());
  });

  it('keeps a name with an HTML tag as the text it is', () => {
    const r = parseProfile(withField('paiName', '<b>Juno</b>'));
    expect(r.ok && r.profile.paiName).toBe('<b>Juno</b>');
  });

  it('forgets one field at a time, every field, and leaves the rest', () => {
    for (const f of FIELDS) {
      const after = deleteField(full(), f);
      expect(after[f]).toEqual(emptyProfile()[f]);
      for (const other of FIELDS) if (other !== f) expect(after[other]).toEqual(full()[other]);
    }
  });

  it('delete everything leaves nothing to load', () => {
    const store = memoryStore();
    saveProfile(store, full());
    expect(deleteAll(store)).toBe(true);
    expect(store.data.has(PROFILE_KEY)).toBe(false);
    expect(loadProfile(store)).toBeNull();
  });

  it('says it did NOT save when storage is blocked or missing, and never throws', () => {
    expect(saveProfile(blocked, full())).toBe(false);
    expect(saveProfile(null, full())).toBe(false);
    expect(loadProfile(blocked)).toBeNull();
    expect(deleteAll(blocked)).toBe(false);
  });

  it('will not save a profile it would refuse to load', () => {
    const store = memoryStore();
    expect(saveProfile(store, { ...full(), paiName: 'x'.repeat(31) })).toBe(false);
    expect(store.data.size).toBe(0);
  });

  it('treats damaged stored text as nothing saved', () => {
    const store = memoryStore();
    store.setItem(PROFILE_KEY, '{"v":1');
    expect(loadProfile(store)).toBeNull();
  });
});

import { profileRules } from '../lib/pai';

test('the /my-pai PAI carries its rules into the chat, and a new lesson changes them', () => {
  const p = { firstJob: 'Plan my week', outcome: '', never: ['Never spend money'], lessons: [] as { text: string }[] };
  expect(profileRules(p)).toBe('## Mission\nPlan my week\n\n## Hard rules\n- Never spend money');
  expect(profileRules({ ...p, lessons: [{ text: 'Check dates' }] })).toContain('- Check dates');
  expect(profileRules({ firstJob: '', outcome: '', never: [], lessons: [] })).toBe('');
});
