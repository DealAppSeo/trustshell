import { wipeBrowser } from '../lib/wipe-browser';

const fake = (keys: string[]) => {
  const m = new Set(keys);
  return { m, get length() { return m.size; }, key: (i: number) => [...m][i] ?? null, removeItem: (k: string) => void m.delete(k) };
};

describe('wipeBrowser', () => {
  it('removes every TrustShell key, leaves other keys, and clears the database', async () => {
    const local = fake(['trustshell_login_token', 'trustshell_gate_email', 'trustshell.pai-profile.v1', 'trustshell-new-thing', 'someone-else']);
    const session = fake(['trustshell-chess-cep']);
    let cleared = false;
    expect(await wipeBrowser([local, session], async () => { cleared = true; })).toBe(true);
    expect([...local.m, ...session.m]).toEqual(['someone-else']);
    expect(cleared).toBe(true);
  });

  it('says so when something could not be cleared', async () => {
    expect(await wipeBrowser([null], async () => {})).toBe(false);
    expect(await wipeBrowser([fake([])], async () => { throw new Error('blocked'); })).toBe(false);
  });
});
