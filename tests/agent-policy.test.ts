/**
 * The owner's signed policy (lib/agent-policy.ts and /agent-policy). The engine verifies the signature; these
 * pin that the wallet is asked to sign exactly what the engine checks, that no limit is ever guessed, that the
 * read-back is the signed object, and that nothing but a matching 201 reads as recorded.
 */
import type { ReactElement } from 'react';
import { TypedDataEncoder, Wallet, verifyTypedData } from 'ethers';
import {
  POLICY_TOOLS,
  buildPolicy,
  describePolicy,
  policyHash,
  policyTypedData,
  sendPolicy,
  signPolicy,
  stopPolicy,
  usdc,
  type OwnerPolicy,
  type PolicyForm,
} from '../lib/agent-policy';
import { BASE_SEPOLIA_HEX, type Eip1193 } from '../lib/agent-spend-client';

const NOW = 1_800_000_000_000;
const AGENT = 'aaaaaaaa-1111-4222-8333-444444444444';
const OWNER = `0x${'11'.repeat(20)}`;
const SELLER_A = `0x${'22'.repeat(20)}`;
const SELLER_B = `0x${'33'.repeat(20)}`;
const FORM: PolicyForm = {
  agentId: AGENT, owner: OWNER, tools: ['x402.pay', 'repid.read'], payees: `${SELLER_A}\n${SELLER_B}`,
  perPayment: '1', perDay: '2.50', inTotal: '20', days: 30,
};
const good = (over: Partial<PolicyForm> = {}): OwnerPolicy => {
  const r = buildPolicy({ ...FORM, ...over }, NOW);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.policy;
};
const errorsOf = (over: Partial<PolicyForm>) => {
  const r = buildPolicy({ ...FORM, ...over }, NOW);
  return r.ok ? {} : r.errors;
};
const stop = (): OwnerPolicy => {
  const r = stopPolicy(AGENT, OWNER, NOW);
  if (!r.ok) throw new Error('stop');
  return r.policy;
};

describe('the policy that gets built', () => {
  it('holds exactly what the form says, in the engine’s units', () => {
    expect(good()).toEqual({
      subject: AGENT, owner: OWNER, actions: ['tool:repid.read', 'spend'], payees: [SELLER_A, SELLER_B],
      per_tx_raw: '1000000', daily_raw: '2500000', total_raw: '20000000',
      expires_at: 1_802_592_000, nonce: String(NOW), authorized_impl_hashes: ['repid.read', 'x402.pay'],
    });
  });
  it('allows a post and a payment as a kind, and a look-up only by its own name', () => {
    expect(good({ tools: ['social.draft', 'x402.pay', 'agent.spend', 'hal.evaluate'] }).actions).toEqual(['tool:hal.evaluate', 'post', 'spend']);
  });
  it('pays nobody and nothing when no payment is ticked, whatever was typed below', () => {
    expect(good({ tools: ['repid.read'] })).toMatchObject({ payees: [], per_tx_raw: '0', daily_raw: '0', total_raw: '0', actions: ['tool:repid.read'] });
  });
  it('a later policy has a higher number, so it replaces the earlier one', () => {
    const later = buildPolicy(FORM, NOW + 1);
    expect(later.ok && BigInt(later.policy.nonce) > BigInt(good().nonce)).toBe(true);
  });
  it('the stop policy allows nothing at all', () => {
    expect(stop()).toMatchObject({ actions: [], payees: [], per_tx_raw: '0', daily_raw: '0', total_raw: '0', authorized_impl_hashes: [] });
  });
});

describe('a limit is never guessed', () => {
  it.each(['', '0', '0.00', '-1', '1e3', '1.0000001', 'lots', '1,000'])('refuses "%s" as an amount', (v) => {
    expect(errorsOf({ perPayment: v }).perPayment).toBeTruthy();
    expect(errorsOf({ perDay: v }).perDay).toBeTruthy();
    expect(errorsOf({ inTotal: v }).inTotal).toBeTruthy();
  });
  it('refuses limits that contradict each other', () => {
    expect(errorsOf({ perPayment: '3' }).perDay).toMatch(/lower/);
    expect(errorsOf({ inTotal: '2' }).inTotal).toMatch(/lower/);
  });
  it('refuses a missing, malformed, doubled or zero wallet, and one mistyped character in a copied one', () => {
    const real = Wallet.createRandom().address;
    const i = [...real].findIndex((c, n) => n > 1 && /[a-f]/i.test(c));
    const typo = real.slice(0, i) + (real[i] === real[i]!.toLowerCase() ? real[i]!.toUpperCase() : real[i]!.toLowerCase()) + real.slice(i + 1);
    for (const payees of ['', '  \n', '0x12', `${SELLER_A} ${SELLER_A}`, `0x${'0'.repeat(40)}`, real.slice(2), typo]) expect(errorsOf({ payees }).payees).toBeTruthy();
    expect(good({ payees: ` ${real},\n` }).payees).toEqual([real]);
    expect(errorsOf({ payees: Array.from({ length: 65 }, () => Wallet.createRandom().address).join('\n') }).payees).toMatch(/64/);
  });
  it('refuses no tool, an unknown tool, no agent, no wallet and an end date that is not offered', () => {
    expect(errorsOf({ tools: [] }).tools).toBeTruthy();
    expect(errorsOf({ tools: ['x402.pay', 'stake.withdraw'] }).tools).toBeTruthy();
    expect(errorsOf({ agentId: 'my agent' }).agent).toBeTruthy();
    expect(errorsOf({ owner: '' }).owner).toBeTruthy();
    expect(errorsOf({ days: 3650 }).days).toBeTruthy();
    expect(stopPolicy('', '', NOW)).toMatchObject({ ok: false, errors: { agent: expect.any(String), owner: expect.any(String) } });
  });
});

// COPIED from repid-engine src/kernel/policy.ts (POLICY_DOMAIN*, POLICY_TYPES*). The order is part of what is signed.
const ENGINE_V1 = [
  { name: 'subject', type: 'string' }, { name: 'owner', type: 'address' }, { name: 'actions', type: 'string[]' },
  { name: 'payees', type: 'address[]' }, { name: 'perTxRaw', type: 'uint256' }, { name: 'dailyRaw', type: 'uint256' },
  { name: 'totalRaw', type: 'uint256' }, { name: 'expiresAt', type: 'uint64' }, { name: 'nonce', type: 'uint256' },
];
const engineHash = (p: OwnerPolicy) => {
  const v2 = p.authorized_impl_hashes.length > 0;
  return TypedDataEncoder.hash(
    { name: 'HyperDAG Kernel Owner Policy', version: v2 ? '2' : '1', chainId: 84532 },
    { OwnerPolicy: v2 ? [...ENGINE_V1, { name: 'authorizedImplHashes', type: 'string[]' }] : ENGINE_V1 },
    { subject: p.subject, owner: p.owner, actions: p.actions, payees: p.payees, perTxRaw: p.per_tx_raw, dailyRaw: p.daily_raw, totalRaw: p.total_raw, expiresAt: p.expires_at, nonce: p.nonce, ...(v2 ? { authorizedImplHashes: p.authorized_impl_hashes } : {}) },
  );
};

describe('what is signed is what the engine checks', () => {
  it('both versions match the engine’s shape, and a fingerprint worked out without this library', () => {
    expect(policyHash(good())).toBe(engineHash(good()));
    expect(policyHash(stop())).toBe(engineHash(stop()));
    expect(policyHash(good())).toBe('0x7b786debf8912983db790bec07d558e0dd4dc47fca7e0bc4fd8004b940b5f7d2');
    expect(policyHash(stop())).toBe('0x3538ea54efd8727ea7b0332ac543d83f2a2a11582a5eec3012186ef0aae2bfc3');
  });

  it('changing any one term changes the fingerprint', () => {
    const p = good();
    const changed: OwnerPolicy[] = [
      { ...p, subject: AGENT.replace('a', 'b') }, { ...p, owner: SELLER_A }, { ...p, actions: ['spend'] }, { ...p, payees: [SELLER_A] },
      { ...p, per_tx_raw: '1000001' }, { ...p, daily_raw: '2500001' }, { ...p, total_raw: '20000001' },
      { ...p, expires_at: p.expires_at + 1 }, { ...p, nonce: '1' }, { ...p, authorized_impl_hashes: ['x402.pay'] },
    ];
    expect(new Set([p, ...changed].map(policyHash)).size).toBe(11);
  });

  function walletOn(chain: string, w = Wallet.createRandom()) {
    const calls: string[] = [];
    let current = chain;
    const eth: Eip1193 = {
      request: async ({ method, params }) => {
        calls.push(method);
        if (method === 'eth_chainId') return current;
        if (method === 'wallet_switchEthereumChain') { current = BASE_SEPOLIA_HEX; return null; }
        if (method === 'eth_signTypedData_v4') {
          const t = JSON.parse(String(params![1])) as { domain: object; types: Record<string, Array<{ name: string; type: string }>>; message: object };
          expect(params![0]).toBe(w.address);
          expect(t.types.EIP712Domain!.map((f) => f.name)).toEqual(['name', 'version', 'chainId']);
          const { EIP712Domain: _domain, ...types } = t.types;
          return w.signTypedData(t.domain, types, t.message);
        }
        throw new Error(`unexpected ${method}`);
      },
    };
    return { eth, w, calls };
  }

  it('the owner’s wallet signs it on the test network, and the signature is the owner’s', async () => {
    const { eth, w, calls } = walletOn('0x1');
    const p = good({ owner: w.address });
    const sig = await signPolicy(eth, p);
    const t = policyTypedData(p);
    expect(verifyTypedData(t.domain, t.types, t.message, sig)).toBe(w.address);
    expect(calls).toEqual(['eth_chainId', 'wallet_switchEthereumChain', 'eth_signTypedData_v4']);
    expect(calls).not.toContain('eth_sendTransaction');
  });
});

describe('sending it', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  const answer = (status: number, body: unknown) => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    global.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    }) as never;
    return calls;
  };
  const send = (p = good()) => sendPolicy('https://engine.test', 'test-key', p, '0xabcd');
  const recorded = (p: OwnerPolicy) => ({ ok: true, subject: p.subject, policy_hash: policyHash(p) });

  it('posts the policy and the signature, with the key in the header and nowhere else', async () => {
    const calls = answer(201, recorded(good()));
    expect(await send()).toEqual({ state: 'recorded' });
    expect(calls[0]!.url).toBe('https://engine.test/api/v1/kernel/policy');
    expect((calls[0]!.init.headers as Record<string, string>)['x-api-key']).toBe('test-key');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ policy: good(), signature: '0xabcd' });
    expect(calls[0]!.url + String(calls[0]!.init.body)).not.toContain('test-key');
  });
  it('the stop policy leaves the tool list out, as the engine’s first version expects', async () => {
    const calls = answer(201, recorded(stop()));
    expect(await send(stop())).toEqual({ state: 'recorded' });
    expect(JSON.parse(String(calls[0]!.init.body)).policy).not.toHaveProperty('authorized_impl_hashes');
  });

  it.each([
    [400, 'malformed_policy'], [400, 'policy_already_expired'], [403, 'agent_not_bound_to_key'], [403, 'owner_none'], [403, 'signer_not_owner'],
    [403, 'bad_signature'], [409, 'nonce_not_higher'], [503, 'owner_not_checked'], [503, 'signature_not_checked'],
  ])('%s %s is a refusal in plain words', async (status, error) => {
    answer(status, { error, detail: 'raw engine text' });
    const r = await send();
    expect(r.state).toBe('refused');
    expect(JSON.stringify(r)).not.toMatch(/raw engine text|_/);
  });
  it.each([[401, { error: 'Unauthorized: API key required' }], [403, { error: 'Forbidden: Invalid API key' }], [429, 'slow down'], [400, { error: 'Validation failed' }]])('%s with a general error is a refusal', async (status, body) => {
    answer(status, body);
    expect((await send()).state).toBe('refused');
  });
  it.each<[string, number, unknown]>([
    ['a 201 for another policy', 201, { ...recorded(good()), policy_hash: '0x00' }],
    ['a 201 for another agent', 201, { ...recorded(good()), subject: 'someone else' }],
    ['a 201 that does not say ok', 201, { ...recorded(good()), ok: 'yes' }],
    ['a 201 with nothing readable', 201, '<html>'],
    ['a 200', 200, recorded(good())],
    ['a ledger that could not be written', 503, { error: 'ledger_unavailable' }],
    ['a server error', 500, 'oops'],
    ['an error named like a built-in', 500, { error: 'constructor' }],
  ])('%s is unknown, never recorded', async (_name, status, body) => {
    answer(status, body);
    expect((await send()).state).toBe('unknown');
  });
  it('no answer at all is unknown', async () => {
    global.fetch = (async () => { throw new Error('network'); }) as never;
    expect((await send()).state).toBe('unknown');
  });
});

describe('the read-back', () => {
  it('says every term of the signed object', () => {
    const text = JSON.stringify(describePolicy(good()));
    for (const s of ['Pay for a job', 'Read a RepID score', SELLER_A, SELLER_B, 'Up to 1 USDC', 'Up to 2.50 USDC', 'Up to 20 USDC', '2027']) expect(text).toContain(s);
  });
  it('says nobody and nothing when that is what is signed', () => {
    expect(describePolicy(good({ tools: ['repid.read'] })).find((r) => r.label === 'May pay')!.value).toEqual(['Nobody']);
    expect(describePolicy(stop())).toEqual([{ label: 'May do', value: ['Nothing. Every request is refused.'] }]);
  });
  it.each([['1', '0.000001 USDC'], ['1000000', '1 USDC'], ['2500000', '2.50 USDC'], ['123456789', '123.456789 USDC'], ['0', '0 USDC']])('%s is %s', (raw, s) => expect(usdc(raw)).toBe(s));
});

describe('the page', () => {
  const render = (): string => {
    const prev = process.env.NEXT_PUBLIC_REPID_ENGINE_URL;
    process.env.NEXT_PUBLIC_REPID_ENGINE_URL = 'https://engine.test';
    let html = '';
    try {
      jest.isolateModules(() => {
        const { createElement } = require('react') as typeof import('react');
        const { renderToStaticMarkup } = require('react-dom/server') as typeof import('react-dom/server');
        const Page = (require('../app/agent-policy/page') as { default: () => ReactElement }).default;
        html = renderToStaticMarkup(createElement(Page));
      });
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_REPID_ENGINE_URL;
      else process.env.NEXT_PUBLIC_REPID_ENGINE_URL = prev;
    }
    return html;
  };
  it('says it is a preview, that not every payment asks the gate, and that a restart can lose the policy', () => {
    const html = render();
    for (const s of ['Developer preview, test network only', 'Not every payment asks it yet', 'can lose a policy when it restarts', 'Neither button signs anything']) expect(html).toContain(s);
  });
  it('offers every tool the gate knows and ticks none of them', () => {
    const html = render();
    expect(html.match(/type="checkbox"/g)).toHaveLength(POLICY_TOOLS.length);
    expect(html).not.toMatch(/checked/);
  });
});
