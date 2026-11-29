/**
 * The stub engine and stub chain the browser walks share.
 *
 * WHY THIS FILE EXISTS. stranger-path-walk.mjs and spend-walk.mjs each built their stub inline, and a
 * suite is a script that runs when imported, so a third suite could only copy them. Two copies of a
 * response shape drift, and a walk that passes against a drifted stub proves nothing. The routes live
 * here once; each suite composes the parts it needs and adds only the routes no other suite has.
 *
 * A route set is `handle(ctx) -> boolean`: true when it answered. `serveStub` tries them in order and
 * answers 404 when none did. Every part is still a STUB: it proves a page against a known-good response
 * shape, never that production returns that shape.
 */
import { createServer } from 'node:http';

/** repid-engine src/config/cors-headers.ts request-header allow-list (measured 2026-10-07). */
export const ENGINE_ALLOWED_HEADERS = ['content-type', 'authorization', 'x-api-key', 'x-repid-version', 'x-hd-wallet', 'x-hd-timestamp', 'x-hd-signature', 'x-agent-key', 'x-agent-gate-token', 'x-payment'];

/**
 * One HTTP server over a list of route sets. `allowedHeaders` may be a function, so a walk can change
 * the CORS list mid-run. `seen` gets "METHOD /path" for every non-preflight request.
 */
export function serveStub(handlers, { allowedHeaders = ENGINE_ALLOWED_HEADERS, seen = [] } = {}) {
  return createServer((req, res) => {
    const allow = typeof allowedHeaders === 'function' ? allowedHeaders() : allowedHeaders;
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
      'access-control-allow-headers': allow.join(','),
    };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(body)); };
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch { /* not json */ }
      const [url, query = ''] = req.url.split('?');
      seen.push(`${req.method} ${url}`);
      const ctx = { req, method: req.method, url, q: new URLSearchParams(query), body, json };
      for (const handle of handlers) if (handle(ctx)) return;
      json(404, { error: 'not found in stub' });
    });
  });
}

const votes = (a, b) => [
  { voter: 'groq', family: 'gpt-oss', verdict: a },
  { voter: 'cerebras', family: 'qwen', verdict: b },
];

/**
 * The stranger-path engine: register, the sentence check, the agent card / owner / passport reads, the
 * faucet (which never dispenses), the practice stake, and the after-create flags.
 * `state` is the switchboard a walk flips: scoreNow, tier, ownerMode (unbound | owned | down),
 * classifyDown, balanceMode (ok | down), deposits, onchainAsked.
 */
export function strangerRoutes({ agentId, apiKey = 'k_stranger_walk', owner, funded, canon, txhash }) {
  const state = { scoreNow: 200, tier: 'PROBATIONARY', ownerMode: 'unbound', classifyDown: false, balanceMode: 'ok', deposits: [], onchainAsked: [] };
  const handle = ({ req, method, url, q, body, json }) => {
    if (method === 'POST' && url === '/api/v1/agents/register') return json(200, { agent_id: agentId, api_key: apiKey, name: body.name }), true;
    if (method === 'POST' && url === '/api/v1/classify') {
      if (state.classifyDown) return json(503, { error: 'down' }), true;
      const t = String(body.text ?? '');
      if (/2\s*\+\s*2\s*=\s*5/.test(t)) return json(200, { label: 'veto', latency_ms: 2, by: 'arithmetic' }), true;
      if (t.includes('Paris')) return json(200, { label: 'pass', latency_ms: 340, by: 'votes', voters: ['groq', 'cerebras'], deciders: ['groq', 'cerebras'], votes: votes('TRUE', 'TRUE') }), true;
      if (t.includes('Rome')) return json(200, { label: 'veto', latency_ms: 360, by: 'votes', voters: ['groq', 'cerebras'], deciders: ['groq', 'cerebras'], votes: votes('FALSE', 'FALSE') }), true;
      if (t.includes('split')) return json(200, { label: 'not-checked', latency_ms: 380, by: 'votes', voters: ['groq', 'cerebras'], deciders: ['groq', 'cerebras'], votes: votes('TRUE', 'FALSE') }), true;
      return json(200, { label: 'not-checked', latency_ms: 5, by: 'skipped' }), true;
    }

    // The agent's card (the /agents list) and its passport (the two fields).
    if (/^\/api\/v1\/agents\/[^/]+\/card$/.test(url)) return json(200, { agent_id: agentId, repid: state.scoreNow, total_decisions: 0 }), true;
    if (/^\/api\/v1\/agents\/[^/]+\/owner$/.test(url)) {
      if (state.ownerMode === 'down') return json(503, { error: 'down' }), true;
      return json(200, state.ownerMode === 'owned'
        ? { owned: true, owner: { kind: 'human_sbt', assurance: 'signature', wallet: owner }, bound_at: '2026-10-12T00:00:00Z', scope: 'ownership' }
        : { owned: false, owner: null, linked_account: null }), true;
    }
    if (/^\/api\/v1\/agents\/[^/]+$/.test(url)) return json(200, { agent_id: agentId, repid_score: state.scoreNow, current_repid: state.scoreNow, tier: state.tier }), true;
    // The engine's live ownerOf cross-check (E-1). By agent id.
    if (/^\/api\/v1\/agents\/[^/]+\/onchain$/.test(url)) {
      const who = decodeURIComponent(url.split('/')[4]);
      state.onchainAsked.push(who);
      if (who === 'canon-unconfirmed-agent') return json(200, { dbTokenId: '4321', onChainOwner: null, dbConservator: null, drift: false, reason: 'chain not reached (SERVER_ERROR): 403', check: 'NOT_CHECKED' }), true;
      return json(200, { dbTokenId: who === 'nearmiss-agent' ? '5555' : '1234', onChainOwner: owner, dbConservator: owner, drift: false, reason: null, check: 'OWNER_FOUND' }), true;
    }
    if (url.startsWith('/api/v1/passport/')) {
      const id = decodeURIComponent(url.slice('/api/v1/passport/'.length));
      const base = {
        passport_version: '1', as_of: '2026-10-12T00:00:00Z',
        agent: { agent_id: id, agent_name: id, display_name: id, created_at: '2026-10-12T00:00:00Z' },
        payments_x402: { real_settlements: 0, simulated_settlements: 0, last_real_settlement: null, policy: 'p' },
        reputation_onchain: { registry_address: 'pending-mint', network: 'base-sepolia', writes: 0, last_write: null },
        zkp: { latest_proof: null, disclosure: 'd', proof_endpoint: '/p', verify_endpoint: '/v' },
      };
      if (id === 'garbage-agent') {
        return json(200, { ...base,
          reputation: { repid_score: 1234, tier: 'ESTABLISHED', activity_30d: 1 },
          identity_erc8004: { registered_onchain: 'MINTED', token_id: 'pending-mint', contract_address: txhash, network: 'base-sepolia',
            mint_tx_hash: null, mint_basescan_url: 'javascript:alert(1)', minted_at: null, conservator_address: null, live_verification_endpoint: '/api/v1/agents/x/onchain' } }), true;
      }
      // E-1: the engine RECORDS a mint, but the registry it recorded is a near-miss of the real one. A perfect ownership read
      // does not rescue it: the record is not tied to the canonical registry, so the page must not say on-chain.
      if (id === 'nearmiss-agent') {
        return json(200, { ...base,
          reputation: { repid_score: 3300, tier: 'ESTABLISHED', activity_30d: 1 },
          identity_erc8004: { registered_onchain: 'MINTED', token_id: '5555', contract_address: canon.slice(0, -1) + 'f', network: 'base-sepolia',
            mint_tx_hash: txhash, mint_basescan_url: `https://sepolia.basescan.org/tx/${txhash}`, minted_at: '2026-10-01T00:00:00Z', conservator_address: owner, live_verification_endpoint: '/api/v1/agents/nearmiss-agent/onchain' } }), true;
      }
      // E-1: a canonical registry on record, but the engine's live read did not reach the chain. Recorded, not verified.
      if (id === 'canon-unconfirmed-agent') {
        return json(200, { ...base,
          reputation: { repid_score: 2100, tier: 'ESTABLISHED', activity_30d: 1 },
          identity_erc8004: { registered_onchain: 'MINTED', token_id: '4321', contract_address: canon, network: 'base-sepolia',
            mint_tx_hash: txhash, mint_basescan_url: `https://sepolia.basescan.org/tx/${txhash}`, minted_at: '2026-10-01T00:00:00Z', conservator_address: owner, live_verification_endpoint: '/api/v1/agents/canon-unconfirmed-agent/onchain' } }), true;
      }
      if (id === 'canon-agent') {
        return json(200, { ...base,
          reputation: { repid_score: 2227, tier: 'ESTABLISHED', activity_30d: 1 },
          reputation_onchain: { registry_address: '0x8004B663056A597Dffe9eCcC1965A193B7388713', network: 'base-sepolia', writes: 1, last_write: null },
          identity_erc8004: { registered_onchain: 'MINTED', token_id: '1234', contract_address: canon.toLowerCase(), network: 'base-sepolia',
            mint_tx_hash: txhash, mint_basescan_url: `https://sepolia.basescan.org/tx/${txhash}`, minted_at: '2026-10-01T00:00:00Z', conservator_address: null, live_verification_endpoint: '/api/v1/agents/x/onchain' } }), true;
      }
      // The stranger's own agent: a fresh, off-chain-only identity.
      return json(200, { ...base,
        reputation: { repid_score: state.scoreNow, tier: state.tier, activity_30d: 0 },
        identity_erc8004: { registered_onchain: 'NOT_MINTED', token_id: null, contract_address: null, network: null,
          mint_tx_hash: null, mint_basescan_url: null, minted_at: null, conservator_address: null, live_verification_endpoint: '/api/v1/agents/x/onchain' } }), true;
    }

    // The faucet: the engine does NOT dispense. Includes one unsafe link the page must drop.
    if (url === '/api/v1/faucet/info') {
      return json(200, { dispenses: false, message: 'We do not run a faucet.', chain_id: 84532, network: 'Base Sepolia',
        staking_min_eth: '0.0001', staking_suggested_eth: '0.001',
        faucets: [
          { name: 'Coinbase Base Sepolia Faucet', url: 'https://www.coinbase.com/faucets/base-sepolia', assets: ['ETH', 'USDC'], note: 'Free test ETH and USDC.' },
          { name: 'Base.org Sepolia Faucet', url: 'https://sepolia.base.org/faucet', assets: ['ETH'], note: '' },
          { name: 'Hostile Faucet', url: 'javascript:alert(1)', assets: ['ETH'], note: '' },
        ] }), true;
    }
    if (url === '/api/v1/faucet/balance') {
      if (state.balanceMode === 'down') return json(503, { error: 'down' }), true;
      const a = q.get('address') ?? '';
      if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return json(400, { error: 'INVALID_ADDRESS' }), true;
      const isFunded = a.toLowerCase() === funded;
      return json(200, { address: a, chain_id: 84532, network: 'Base Sepolia', eth_balance: isFunded ? '0.005' : '0.0', usdc_balance: isFunded ? '25.0' : '0.0',
        staking_min_eth: '0.0001', staking_suggested_eth: '0.001',
        enough_to_stake: isFunded, enough_for_gas: isFunded, next_step: isFunded ? 'You have enough to stake.' : 'Fund your wallet at https://www.coinbase.com/faucets/base-sepolia' }), true;
    }

    // /stake reads and the practice deposit.
    if (url.startsWith('/api/v1/stake/authority/')) return json(200, { builder_id: 'b1', stake_total: '0', authority: '0', authority_withheld: false, authority_is_binding: false, basis: 'demo' }), true;
    if (url.startsWith('/api/v1/staking/')) return json(200, { total_active_usdc: state.deposits.length * 100, deposits: state.deposits.map((d, i) => ({ id: `d${i}`, amount_usdc: 100, status: 'active' })) }), true;
    if (method === 'POST' && url === '/api/v1/stake/deposit') {
      state.deposits.push({ headers: req.headers, body });
      return json(200, { ok: true, simulated: true }), true;
    }

    // /after-create (read server-side) and the join flag.
    if (url === '/api/v1/after-create') return json(200, { status: 'counted', can_verify: true, can_bind: true, can_stake: true, can_rate_models: false }), true;
    if (url === '/api/v1/trustmarket/join') return json(200, { can_list: false }), true;
    return false;
  };
  return { state, handle };
}

const fmtUsdc = (v) => {
  const s = (Number(v) / 1e6).toString();
  return s.includes('.') ? s : `${s}.0`;
};

/**
 * The stub CHAIN and the engine's spend route over it. The fake wallet posts its transactions to
 * `/__chain/tx`; only `approve` is accepted, decoded, and kept as the allowance, and the spend route
 * spends against that same allowance. So the cap a page sets is the cap the "chain" enforces: a page
 * cannot pass by displaying the right words.
 */
export function chainRoutes({ agentId, agentWallet, apiKey }) {
  const state = { allowance: 0n, spendingOn: false, txn: 0, approvals: [], sends: [] };
  const handle = ({ req, method, url, body, json }) => {
    if (method === 'POST' && url === '/__chain/tx') {
      const data = String(body.data);
      if (!data.startsWith('0x095ea7b3')) return json(400, { error: 'only approve is expected' }), true;
      const spender = '0x' + data.slice(10 + 24, 10 + 64);
      const value = BigInt('0x' + data.slice(10 + 64, 10 + 128));
      state.approvals.push({ from: body.from, to: body.to, spender, value });
      if (spender.toLowerCase() === agentWallet) state.allowance = value;
      return json(200, { hash: `0x${String(++state.txn).padStart(64, '0')}` }), true;
    }
    if (method === 'POST' && url === `/api/v1/agents/${agentId}/spend`) {
      if (req.headers['x-api-key'] !== apiKey) return json(401, { error: 'Unauthorized' }), true;
      const amount = BigInt(Math.round(Number(body.amount_usdc) * 1e6));
      const reads = { cap_usdc: fmtUsdc(state.allowance), owner_balance_usdc: '100.0', agent_eth: '10000000000000000', chain_id: 84532 };
      const dry = body.dry_run === true;
      if (!dry && !state.spendingOn) return json(403, { ok: false, code: 'spending_off', error: 'Agent spending is off on this server (AGENT_SPEND_ENABLED). A dry run still works. Nothing was sent.' }), true;
      if (amount > state.allowance) {
        const error = state.allowance === 0n
          ? 'you have not approved this agent to spend any USDC (the cap is 0). Nothing was sent.'
          : `over the cap you approved: ${fmtUsdc(amount)} USDC asked, ${fmtUsdc(state.allowance)} USDC left. Nothing was sent.`;
        return json(dry ? 200 : 409, { ok: false, dry_run: dry, would_send: false, code: 'over_cap', error, agent_wallet: agentWallet, reads }), true;
      }
      if (dry) return json(200, { ok: true, dry_run: true, would_send: true, agent_wallet: agentWallet, reads }), true;
      const before = state.allowance;
      state.allowance -= amount;
      state.sends.push({ to: body.to_address, amount });
      const hash = `0x${String(++state.txn).padStart(64, '0')}`;
      return json(200, { ok: true, tx_hash: hash, basescan_url: `https://sepolia.basescan.org/tx/${hash}`, amount_usdc: fmtUsdc(amount), cap_before_usdc: fmtUsdc(before), cap_after_usdc: fmtUsdc(state.allowance), agent_wallet: agentWallet, to: body.to_address, from_owner: body.owner_address }), true;
    }
    return false;
  };
  return { state, handle };
}

/**
 * The fake wallet, for `context.addInitScript(fakeWalletInit, { owner, chainUrl })`: on Base Sepolia,
 * one account, and every transaction goes to the stub chain. Runs IN THE PAGE, so it closes over nothing.
 */
export const fakeWalletInit = ({ owner, chainUrl }) => {
  let connected = false;
  window.ethereum = {
    request: async ({ method, params }) => {
      if (method === 'eth_accounts') return connected ? [owner] : [];
      if (method === 'eth_requestAccounts') { connected = true; return [owner]; }
      if (method === 'eth_chainId') return '0x14a34';
      if (method === 'eth_sendTransaction') {
        const r = await fetch(chainUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params[0]) });
        return (await r.json()).hash;
      }
      if (method === 'eth_getTransactionReceipt') return { status: '0x1' };
      throw new Error(`fake wallet: ${method} not supported`);
    },
    on() {},
    removeListener() {},
  };
};
