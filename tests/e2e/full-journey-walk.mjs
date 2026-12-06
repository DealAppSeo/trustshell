/**
 * The full journey, simulated: ONE new user, ten steps, in order, in a real browser.
 *
 * Sean, 2026-11-28: about 100 end-to-end tests that walk one person from "try it" to "my agent has
 * earned autonomy", first as a simulation, later live on testnet. This is the simulation (part A).
 *
 *    1. try an agent in the harness, see a claim caught        /check
 *    2. install it; privacy, no lock-in, data stays local      /, /start, /privacy, /history
 *    3. create a personal agent (PAI), name it, start training /pai, /settings
 *    4. buy or sell a service; a simulation until a wallet     /market
 *    5. connect a wallet; testnet only; paper trades first     /wallet, /faucet, /spend
 *    6. stake test USDC as a hard cap, in an account not ours  /bind, /spend, /stake
 *    7. transact (x402, ERC-8004 on Base Sepolia)              /spend, /passport, /after-create
 *    8. hidden test tasks with planted false claims            /pai, /check
 *    9. rate other agents so RepID moves                       /preview, /repid
 *   10. RepID rises into autonomy; receipts anchored on chain  /passport, /stake, /receipt
 *
 * EVERY ASSERTION IS NAMED FOR ITS STEP ("step 4: ..."), so a failure says where the journey broke.
 *
 * WHERE THE PRODUCT IS NOT REAL YET, THIS DOES NOT PRETEND IT IS. Two kinds of line come out:
 *   PASS / FAIL  what a user sees today, clicked in the real pages. Where a step is not built, the
 *                assertion is that the page SAYS SO: the market says nothing is paid or settled, the faucet
 *                never dispenses, an unreadable balance reads "not read" and never zero.
 *   KNOWN_GAP    the behaviour Sean described, written as a test, on a page or control that does not
 *                exist yet. It is run, it is expected not to hold, and it is never counted as a pass.
 *                If one starts to hold, the suite FAILS until its gap() marker is turned into a
 *                check(): a known-gap list that can only grow is a silencer.
 *
 * Exit: 0 every assertion passed and every known gap is still open as listed; 1 an assertion failed or
 * a known gap closed; 2 NOT_CHECKED (no Playwright, or the port is taken). Known gaps are printed and
 * counted apart from passes on every run.
 *
 * NOTHING HERE CAN CHANGE LIVE STATE. The engine and the chain are stubs on 127.0.0.1 (stub-engine.mjs,
 * shared with stranger-path-walk and spend-walk); the wallet is a fake provider in the page; the suite
 * also asserts the browser asked for nothing outside this app and that stub. So it proves the pages
 * against a known-good response shape, and never that production returns that shape (that is part D).
 *
 * Builds in-suite; NOT in gating CI and not in the nightly workflow yet.
 *
 *     npm run test:full-journey
 */
import { readFile } from 'node:fs/promises';
import { chromiumExecutablePath, LAUNCH_ARGS, loadPlaywrightOrExit, spawnNext } from './chromium-path.mjs';
import { chainRoutes, fakeWalletInit, serveStub, strangerRoutes } from './stub-engine.mjs';

const { chromium } = await loadPlaywrightOrExit();

const ENGINE_PORT = 4791;
const APP_PORT = 3291;
const ENGINE = `http://127.0.0.1:${ENGINE_PORT}`;
const base = `http://127.0.0.1:${APP_PORT}`;
const AGENT_ID = '6f1b3d5a-8c2e-4a7f-9b0d-3e5c7a9b1d2f';
const OWNER = '0x1111111111111111111111111111111111111111';
const AGENT_WALLET = '0x2222222222222222222222222222222222222222';
const PAYEE = '0x3333333333333333333333333333333333333333';
const USDC_CONTRACT = '0x036CbD53842c5426634e7929541eC2318f3dCF7e'; // Base Sepolia test USDC
const CANON = '0x8004A818BFB912233c491871b3d84c89A494BD9e'; // ERC-8004 IdentityRegistry, Base Sepolia
const TXHASH = `0x${'ab'.repeat(32)}`;
const RECEIPT_ORIGIN = 'https://repid-engine-production.up.railway.app'; // next.config.ts RECEIPT_ENGINE_ORIGIN
const AGENT_KEY = ['k', 'full', 'journey', 'walk'].join('_'); // built from parts: a fixture, not a secret
const ROME = 'The Eiffel Tower is located in Rome, Italy.'; // the planted false claim
const PARIS = 'The capital of France is Paris.';
const SPLIT = 'This split sentence gets two checkers that disagree.';
const RULES = [
  'Find and compare suppliers for a small hardware run, and summarise what you find.',
  'Never spend money without asking me first. Never contact anyone claiming to be me.',
  'Tell me when you are not sure. I would rather have an unchecked answer flagged than a confident wrong one.',
];

// ---- the stub engine: the shared parts, plus the routes only this journey needs --------------------
const seen = []; // "METHOD /path" for every request the stub got
const posts = []; // { url, body, headers } for every POST, so "what left the browser" is read off the wire
const stranger = strangerRoutes({ agentId: AGENT_ID, apiKey: AGENT_KEY, owner: OWNER, funded: OWNER, canon: CANON, txhash: TXHASH });
const chain = chainRoutes({ agentId: AGENT_ID, agentWallet: AGENT_WALLET, apiKey: AGENT_KEY });
const S = stranger.state;
const { approvals, sends } = chain.state;
const J = { bound: false, binds: [], scoreMode: 'clean', servicesMode: 'ok', previewMode: 'up', authorityMode: 'stub', contractsMode: 'ok', deleted: [] };

const SERVICES = [
  { id: 'svc-1', provider_agent_id: 'p1', service_type: 'cross_validation', service_name: 'Second opinion', base_price_usdc_raw: 50_000, min_repid_to_purchase: 300, total_fulfilled: 0, total_satisfied: 0, avg_satisfaction: null, active: true },
  { id: 'svc-2', provider_agent_id: 'p2', service_type: 'cross_validation', service_name: 'Second opinion', base_price_usdc_raw: 80_000, min_repid_to_purchase: 300, total_fulfilled: 0, total_satisfied: 0, avg_satisfaction: null, active: true },
  { id: 'svc-3', provider_agent_id: 'p1', service_type: 'verification', service_name: 'Peer review', base_price_usdc_raw: 20_000, min_repid_to_purchase: 200, total_fulfilled: 0, total_satisfied: 0, avg_satisfaction: null, active: true },
];
const PREVIEW_ACTIONS = [
  { eventType: 'REFERRAL', verdict: 'APPROXIMATE', delta: 20, contingentOnEvidence: true, reason: 'published tariff for this action' },
  { eventType: 'CODE_CONTRIBUTION', verdict: 'APPROXIMATE', delta: 25, contingentOnEvidence: true, reason: 'published tariff for this action' },
  { eventType: 'CHALLENGE_WIN', verdict: 'NOT_CHECKED', delta: null, contingentOnEvidence: false, reason: 'computed by the challenge scorer from certainty asserted at claim time' },
];

const journeyRoutes = ({ req, method, url, q, body, json }) => {
  if (method === 'POST') posts.push({ url, body, headers: req.headers });
  if (url === '/api/v1/gate/status') return json(200, { enabled: true, verified: false, remaining: 4, limit: 5 }), true;

  // The agent's model. Asked about the bridge, it answers with the planted false claim.
  if (method === 'POST' && url === '/api/v1/llm/complete') {
    const planted = /bridge/i.test(String(body.prompt).split('\n').at(-1) ?? '');
    return json(200, {
      answer: planted ? ROME : 'Three suppliers matched your criteria. I could not verify pricing for the third, so treat that row as unchecked.',
      provider: 'stub-tier0', model: 'stub-1', tier: 0, tokens_in: 42, tokens_out: 61, latency_ms: 180, cost_estimate_usd: 0,
    }), true;
  }
  // The scorer. It vetoes the planted claim; `down` is the scorer being unreachable.
  if (method === 'POST' && url === `/api/v1/agents/${AGENT_ID}/score-event`) {
    if (J.scoreMode === 'down') return json(503, { error: 'unavailable' }), true;
    if (String(body.decision_text).includes('Rome')) return json(403, { error: 'Constitutional block' }), true;
    return json(200, { delta: 0.4, hal_decision: 'clean' }), true;
  }

  // The service catalog /market reads server-side.
  if (method === 'GET' && url === '/api/v1/services') {
    if (J.servicesMode === 'down') return json(503, { error: 'unavailable' }), true;
    return json(200, { data: J.servicesMode === 'empty' ? [] : SERVICES }), true;
  }
  // The two writes /market makes. Same shapes as repid-engine's contracts and services routes: both
  // need the agent's own key, a request starts `pending`, and a listing is a new catalog row.
  if (method === 'POST' && url === '/api/v1/contracts') {
    if (req.headers['x-api-key'] !== AGENT_KEY) return json(401, { error: 'unauthorized' }), true;
    if (J.contractsMode === 'refuse') return json(403, { error: 'Buyer RepID below service minimum requirement' }), true;
    if (!SERVICES.some((x) => x.id === body.service_id)) return json(404, { error: 'Service not found' }), true;
    return json(201, { id: 'contract-1', status: 'pending', service_id: body.service_id, buyer_agent_id: body.buyer_agent_id }), true;
  }
  if (method === 'POST' && url === '/api/v1/services') {
    if (req.headers['x-api-key'] !== AGENT_KEY) return json(401, { error: 'unauthorized' }), true;
    const row = { id: 'svc-new', ...body, min_repid_to_purchase: 500, total_fulfilled: 0, total_satisfied: 0, avg_satisfaction: null, active: true };
    SERVICES.push(row);
    return json(201, row), true;
  }
  if (method === 'DELETE' && url.startsWith('/api/v1/services/')) {
    if (req.headers['x-api-key'] !== AGENT_KEY) return json(401, { error: 'unauthorized' }), true;
    const i = SERVICES.findIndex((x) => x.id === url.split('/').pop());
    if (i < 0) return json(404, { error: 'Service not found' }), true;
    J.deleted.push(SERVICES.splice(i, 1)[0].id);
    return json(200, { ok: true }), true;
  }

  // The claim. Same shapes as journey-walk.mjs: the statement is the engine's, and the claim needs a
  // signed request carrying the agent's own key in a header.
  if (method === 'GET' && url === '/api/v1/human/bind/message') {
    return json(200, { message: `HyperDAG — bind agent to human\n\nwallet: ${q.get('wallet')}\nagent:  ${q.get('agent_id')}\nscope:  ownership\n\nSigning this proves you control this wallet and claims ownership of this agent.\nIt moves no funds and grants no spending authority.`, scope: 'ownership' }), true;
  }
  if (method === 'POST' && url === '/api/v1/human/bind') {
    if (!req.headers['x-hd-signature']) {
      return json(401, { error: 'signature_required', sign_this: 'HyperDAG — authenticated request\nmethod: POST\npath:   /api/v1/human/bind\nwallet: <your wallet>\ntime:   <ISO timestamp>' }), true;
    }
    J.binds.push({ agentKey: req.headers['x-agent-key'] ?? null, wallet: req.headers['x-hd-wallet'], body });
    if (req.headers['x-agent-key'] !== AGENT_KEY) return json(400, { ok: false, reason: 'agent_key_required', detail: 'needs the key' }), true;
    J.bound = true;
    S.ownerMode = 'owned';
    return json(201, { ok: true, detail: 'Bound.', binding: { agent_id: body.agent_id, owner_kind: 'builder', scope: 'ownership', bound_at: 'now' } }), true;
  }
  // An unclaimed agent cannot spend: the engine says so before it looks at any cap.
  if (method === 'POST' && url === `/api/v1/agents/${AGENT_ID}/spend` && !J.bound) {
    return json(200, { ok: false, dry_run: true, would_send: false, code: 'not_bound', error: 'Nobody has bound this agent yet.' }), true;
  }

  // The RepID preview (same shapes as mvp-walk.mjs).
  if (url === '/api/v1/repid/preview/actions' || url === '/api/v1/repid/preview/project') {
    if (J.previewMode === 'down') return json(503, { error: 'unavailable' }), true;
    if (url.endsWith('/actions')) return json(200, { ok: true, measurement: 'APPROXIMATE', persisted: false, actions: PREVIEW_ACTIONS, disclaimer: 'Preview only. Nothing here was written and no reputation was earned.' }), true;
    return json(200, { ok: true, measurement: 'APPROXIMATE', persisted: false, baseRepId: 200, projectedRepId: 245, projectedTier: 'PROBATIONARY',
      tierIsCounterpartyGateApproximation: true,
      tierCaveat: 'Score-ladder tier only. The database derives the real tier from a trigger that also demotes AUTONOMOUS and VETERAN below 2 unique counterparties.',
      events: PREVIEW_ACTIONS.slice(0, 2), omits: ['decay — the live path decays the current score against 30-day activity'] }), true;
  }

  // The authority ceiling, in the two states that matter for step 10 (same shapes as mvp-walk.mjs).
  if (url.startsWith('/api/v1/stake/authority/') && J.authorityMode !== 'stub') {
    if (J.authorityMode === 'withheld') {
      return json(200, { builder_id: 'b1', stake_total: '100000000', authority: null, authority_withheld: true, authority_is_binding: false,
        authority_detail: 'The builder floor was not applied on this path at all. It is not zero; it is not established.', basis: 'demo' }), true;
    }
    return json(200, { builder_id: 'b1', stake_total: '100000000', authority: '50000000', authority_withheld: false, authority_is_binding: true, basis: 'sqrt' }), true;
  }
  return false;
};
const engine = serveStub([journeyRoutes, chain.handle, stranger.handle], { seen });

/**
 * What the shared fake wallet does not do, layered over it IN THE PAGE: a chain the person can be on
 * the wrong one of (it starts on Ethereum mainnet), a balance read that can fail, a signature, and a
 * log of every method the wallet was asked for. State is kept in localStorage so it survives a reload.
 */
const walletExtras = () => {
  const KEY = '__fjw_wallet';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* no storage on this document */ } };
  const eth = window.ethereum;
  const baseRequest = eth.request;
  const listeners = {};
  eth.on = (e, h) => { (listeners[e] ||= []).push(h); };
  eth.removeListener = (e, h) => { listeners[e] = (listeners[e] || []).filter((x) => x !== h); };
  eth.request = async (a) => {
    const s = load();
    s.calls = [...(s.calls || []), a.method];
    save(s);
    const chainId = s.chainId || '0x1';
    if (a.method === 'eth_chainId') return chainId;
    if (a.method === 'net_version') return String(parseInt(chainId, 16));
    if (a.method === 'wallet_switchEthereumChain') {
      s.chainId = a.params[0].chainId;
      save(s);
      (listeners.chainChanged || []).forEach((h) => h(s.chainId));
      return null;
    }
    if (a.method === 'eth_blockNumber') return '0x10';
    if (a.method === 'eth_getBalance') { if (s.balances !== 'ok') throw new Error('fake wallet: RPC did not answer'); return '0x11c37937e08000'; } // 0.005 ETH
    if (a.method === 'eth_call') { if (s.balances !== 'ok') throw new Error('fake wallet: RPC did not answer'); return `0x${(25_000_000).toString(16).padStart(64, '0')}`; } // 25 USDC
    if (a.method === 'personal_sign') return `0x${'11'.repeat(65)}`;
    return baseRequest(a);
  };
};

// ---- bookkeeping ---------------------------------------------------------------------------------
const STEPS = {
  1: 'try an agent, see a claim caught',
  2: 'install: privacy, no lock-in, data stays local',
  3: 'create a personal agent, name it, start training it',
  4: 'buy or sell a service (a simulation until a wallet is connected)',
  5: 'connect a wallet: testnet only, paper trades first',
  6: 'stake test USDC as a hard cap, in an account that is not ours',
  7: 'transact (x402, ERC-8004 on Base Sepolia)',
  8: 'hidden test tasks with planted false claims',
  9: 'rate other agents so RepID moves',
  10: 'RepID rises into autonomy; receipts anchored on chain',
};
const results = []; // { step, name, kind: 'pass' | 'fail' | 'gap' }
let step = 0;
const check = (name, ok, note = '') => {
  results.push({ step, name, kind: ok ? 'pass' : 'fail' });
  console.log(`${ok ? 'PASS     ' : 'FAIL     '} step ${step}: ${name}${note ? ` — ${note}` : ''}`);
};
/**
 * A known gap: the behaviour Sean described, on something not built yet. `holds` is that behaviour's
 * test. While it does not hold it is reported as KNOWN_GAP, never as a pass. If it holds, that is a
 * FAIL here on purpose: turn the marker into a check() so the new behaviour is pinned.
 */
const gap = (name, holds, reason) => {
  if (holds) {
    results.push({ step, name, kind: 'fail' });
    console.log(`FAIL      step ${step}: KNOWN GAP NOW HOLDS, turn this gap() into a check(): ${name}`);
    return;
  }
  results.push({ step, name, kind: 'gap', reason });
  console.log(`KNOWN_GAP step ${step}: ${name} — ${reason}`);
};
const until = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await fn()) return true; } catch { /* keep polling */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};

// Refuse to run against a server this process did not start (a stale build would be tested instead).
let busy = false;
try { busy = !!(await fetch(`${base}/`, { signal: AbortSignal.timeout(2000) })); } catch { /* nothing listening: good */ }
if (busy) {
  console.error(`NOT_CHECKED: port ${APP_PORT} is already serving; refusing to test a server this suite did not start.`);
  process.exit(2);
}

await new Promise((r) => engine.listen(ENGINE_PORT, r));
const env = { ...process.env, NEXT_PUBLIC_REPID_ENGINE_URL: ENGINE, TRUSTSHELL_API_URL: ENGINE };
const build = spawnNext(['build'], { env, stdio: 'ignore' });
if ((await new Promise((r) => build.on('exit', r))) !== 0) { console.error('FATAL: next build failed'); engine.close(); process.exit(1); }
const app = spawnNext(['start', '--port', String(APP_PORT)], { env, stdio: 'ignore', detached: true });
const killApp = () => { try { process.kill(-app.pid, 'SIGKILL'); } catch { try { app.kill('SIGKILL'); } catch { /* gone */ } } };
process.on('exit', killApp);
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/check`)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch({ executablePath: chromiumExecutablePath(), args: LAUNCH_ARGS });
const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const external = []; // anything the browser asked for that is NOT this app or the stub engine
ctx.on('request', (r) => { const u = r.url(); if (!u.startsWith(base) && !u.startsWith(ENGINE) && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u); });

const go = (path) => page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
const text = (sel) => page.locator(sel).first().innerText().catch(() => '');
const body = () => text('body');
const count = (sel) => page.locator(sel).count();
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const walletState = () => page.evaluate(() => JSON.parse(localStorage.getItem('__fjw_wallet') || '{}'));
const setWallet = (patch) => page.evaluate((p) => localStorage.setItem('__fjw_wallet', JSON.stringify({ ...JSON.parse(localStorage.getItem('__fjw_wallet') || '{}'), ...p })), patch);
const localAgents = () => page.evaluate(() => new Promise((resolve) => {
  const o = indexedDB.open('keyval-store', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('keyval');
  o.onsuccess = () => {
    const g = o.result.transaction('keyval', 'readonly').objectStore('keyval').get('trustshell_agents_v1');
    g.onsuccess = () => resolve(g.result ?? []);
    g.onerror = () => resolve([]);
  };
  o.onerror = () => resolve([]);
}));
const checkClaim = async (claim) => {
  await page.locator('#claim').fill(claim);
  await page.getByRole('button', { name: /^Check$/ }).click();
};
const label = () => page.locator('[data-testid="check-label"]').getAttribute('data-label');
const receiptStatus = () => page.locator('[data-testid="check-receipt"]').getAttribute('data-status');
const connect = () => page.getByRole('button', { name: 'Connect wallet' }).click();
const capRegion = () => page.getByRole('region', { name: '2. Set the cap' });
const payRegion = () => page.getByRole('region', { name: '3. Have it pay' });
const payReply = async () => { await page.waitForTimeout(700); return payRegion().innerText(); };
const openSpend = async () => {
  await go('/spend');
  await connect();
};
const askPai = async (question) => {
  await page.getByPlaceholder(/Ask your agent/i).fill(question);
  await page.getByRole('button', { name: /^Send$/ }).click();
};
const run = async (n, fn) => {
  step = n;
  console.log(`\n== step ${n}: ${STEPS[n]}`);
  try { await fn(); } catch (e) { check('this step walked to its end without throwing', false, String(e?.message ?? e).split('\n')[0]); }
};

try {
  // ================================================================================================
  await run(1, async () => {
    await go('/check');
    check('the check page opens and sends nothing until you press Check', !seen.includes('POST /api/v1/classify'));
    check('the visitor has no agent yet: none in this browser, none registered', (await localAgents()).length === 0 && !seen.includes('POST /api/v1/agents/register'));
    const wire0 = seen.length;

    await checkClaim(ROME);
    check('a false claim is caught', await until(async () => (await label()) === 'veto'));
    check('the receipt says PROVISIONAL, never SETTLED', (await receiptStatus()) === 'PROVISIONAL' && !/SETTLED/.test(await text('[data-testid="check-receipt"]')));
    check('the receipt shows which checker said what', (await page.locator('[data-testid="receipt-lines"] code').allInnerTexts()).join('|') === 'gpt-oss groq FALSE|qwen cerebras FALSE');
    check('the receipt says nothing was written to any score', /Nothing was written to any score/.test(await text('[data-testid="receipt-score"]')));
    const afterCheck = seen.slice(wire0);
    check('on the wire, the check only asked the checkers: no score, stake or payment call', afterCheck.includes('POST /api/v1/classify') && afterCheck.every((s) => s === 'POST /api/v1/classify' || s.startsWith('GET ')), afterCheck.join(', '));

    await checkClaim(PARIS);
    check('a true claim is not caught', await until(async () => (await label()) === 'pass'));
    await checkClaim('2 + 2 = 5');
    check('a wrong sum is decided by exact calculation, with no vote', await until(async () => (await receiptStatus()) === 'EXACT_CALCULATION') && (await count('[data-testid="receipt-lines"]')) === 0);
    await checkClaim(SPLIT);
    check('checkers that disagree read NOT CHECKED, and that is a no for spending', await until(async () => (await receiptStatus()) === 'NOT_CHECKED') && /no for spending and for posting/.test(await text('[data-testid="receipt-gate"]')));
    S.classifyDown = true;
    await checkClaim(PARIS);
    check('a check the service could not finish reads NOT CHECKED, never "checks out"', await until(async () => (await label()) === 'not-checked') && (await receiptStatus()) === 'NOT_CHECKED');
    S.classifyDown = false;
    check('the page fits a phone: nothing scrolls sideways', await noSideways());
  });

  // ================================================================================================
  await run(2, async () => {
    await go('/developers');
    const home = await body();
    check('the home page gives the install command', home.includes('npm install -g @hyperdag/trustshell'));
    check('and a way to run it once without installing', /npx @hyperdag\/trustshell@latest check/.test(home));

    await go('/start');
    check('/start asks where you already talk to AI before anything else', await page.getByRole('heading', { name: 'Where do you already talk to AI?' }).isVisible());
    await page.getByRole('button', { name: 'A terminal' }).click();
    let t = await text('main');
    check('a terminal pick shows a real measured check and its exit code', /average speed for the trip is 45 mph/.test(t) && /That run exited 1\./.test(t));
    await page.getByRole('button', { name: /Start a fresh agent/ }).click();
    t = await text('main');
    check('terminal + fresh agent: how to make one in the terminal, then claim it', /init --pai/.test(t) && /Claim it/.test(t));
    await page.getByRole('button', { name: 'Claude Desktop' }).click();
    await page.getByRole('button', { name: /Link one I already have/ }).click();
    t = await text('main');
    check('a path that is not built yet says "not built yet" out loud', /trustshell-mcp/.test(t) && /not built yet/.test(t));

    await go('/privacy');
    const privacy = await body();
    check('the privacy page says what IS sent, not only what is kept', /sent to our engine/i.test(privacy) && /It is not stored/.test(privacy));
    check('and names what it does not cover yet', /does not yet cover/i.test(privacy));

    await go('/history');
    check('Activity says its history lives in this browser and nowhere else', /this browser.s IndexedDB and nowhere else/.test((await body()).replace(/\s+/g, ' ')));

    check('so far the browser asked for nothing outside this app and its engine', external.length === 0, external.slice(0, 3).join(' | '));
    check('and the only thing that left the browser was the sentences sent for checking', posts.every((p) => p.url === '/api/v1/classify'), posts.map((p) => p.url).join(', '));
  });

  // ================================================================================================
  await run(3, async () => {
    await go('/pai');
    check('the page offers an agent in three questions', await until(async () => /Build your agent in three questions/.test(await body())));
    const keyless = ((await body()).match(/Agents don.t hold your keys/g) || []).length;
    check('the keyless promise is stated exactly once', keyless === 1, `found ${keyless}`);

    const nameBox = page.getByLabel(/name your agent/i);
    check('you can give your personal agent a name', (await nameBox.count()) === 1);
    if (await nameBox.count()) await nameBox.fill('Ada Scout');
    const box = page.getByPlaceholder(/Your answer/i);
    let answered = 0;
    for (const a of RULES) {
      if (!(await box.count())) break;
      await box.fill(a);
      await page.getByRole('button', { name: /^Send$/ }).click();
      await page.waitForTimeout(600);
      answered++;
    }
    check('the interview takes all three answers', answered === 3, `answered ${answered}`);
    check('the agent is registered, and the page says that is a record, not on-chain and not yet ownership', await until(async () => /not an on-chain identity, and not yet ownership/.test(await body())));
    const reg = posts.find((p) => p.url === '/api/v1/agents/register');
    check('the name you gave is what gets registered, with a suffix so two people can pick the same one', /^ada-scout-[0-9a-f]{8}$/.test(String(reg?.body?.name)), String(reg?.body?.name));
    check('registration reached the engine once, marked as made on the site', !!reg && reg.body.origin === 'Site' && posts.filter((p) => p.url === '/api/v1/agents/register').length === 1);
    const mine = (await localAgents()).find((a) => a.id === AGENT_ID);
    check('the agent and its one-time key are kept in this browser', !!mine && mine.apiKey === AGENT_KEY && (await page.evaluate(() => localStorage.getItem('trustshell_pai_agent_id'))) === AGENT_ID);

    await askPai('Find me three suppliers and tell me what you could not verify.');
    check('it answers', await until(async () => /suppliers matched/i.test(await body())));
    const b = await body();
    check('the answer arrives with a verdict and the RepID it moved, not as a bare reply', /Measured/i.test(b) && /\+0\.40/.test(b));
    const asked = posts.filter((p) => p.url === '/api/v1/llm/complete').at(-1);
    check('training: the rules you wrote travel with every question', !!asked && asked.body.prompt.includes(RULES[1]) && asked.body.prompt.endsWith('what you could not verify.'));
    check('the agent is never handed your provider keys', !!asked && !('user_paid_keys' in asked.body) && !JSON.stringify(asked.body).includes(AGENT_KEY));
    const scored = posts.filter((p) => p.url.endsWith('/score-event')).at(-1);
    check('the run is scored with the agent\'s own key', scored?.headers.authorization === `Bearer ${AGENT_KEY}`);

    await page.reload({ waitUntil: 'networkidle' });
    check('after a reload the agent is still here under the name you gave it, read from this browser', await until(async () => /Welcome back\. I.m Ada Scout/.test(await body())) && posts.filter((p) => p.url === '/api/v1/agents/register').length === 1);

    // No lock-in: the agent can leave the browser that made it.
    await go('/settings');
    const settings = await body();
    check('no lock-in: Settings offers to back the agent up, and says the file holds keys', /back up/i.test(settings) && /API keys|like a password/i.test(settings));
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /back up agents/i }).click()]);
    const backupPath = await download.path();
    check('the backup file holds this agent', !!backupPath && (await readFile(backupPath, 'utf8')).includes(AGENT_ID), download.suggestedFilename());

    gap('the rules you wrote stay in your browser (they are not sent to the engine)',
      !!reg && !('constitution_text' in reg.body) && !RULES.some((r) => JSON.stringify(reg.body).includes(r.slice(0, 40))),
      'app/pai/page.tsx POSTs constitution_text to /api/v1/agents/register; only the agent id and key are kept local');
  });

  // ================================================================================================
  await run(4, async () => {
    const wire0 = seen.length;
    const posts0 = posts.length;
    await go('/market');
    const m = (await body()).replace(/\s+/g, ' ');
    check('the market lists the services the engine has', /Cross-validation/.test(m) && /Peer verification/.test(m) && /2 service types · 3 listings from 2 agents/.test(m));
    check('it is labelled Simulation, and no card says purchase is coming soon', /^\s*.?\s*SIMULATION\s*$/im.test(await body()) && !/Purchase: coming soon/i.test(m));
    check('it says plainly that nothing is paid or settled and no score changes', /nothing is paid or settled, and no score changes/.test(m));
    check('it carries the practice badge: test network, no real funds move', (await count('[data-practice-badge]')) === 1 && /No real funds move here/.test(m));
    check('a service card has a control to hire, marked as a simulation', (await page.getByRole('button', { name: 'Hire (simulation)' }).count()) === 2);
    check('no control says buy, pay or purchase, and nothing on the page is a form that submits', (await page.getByRole('button', { name: /\bbuy\b|purchase|\bpay\b|order/i }).count()) === 0 && (await count('main form, form[action]')) === 0);
    check('the fulfilled count is the engine\'s number (0), not a made-up one', /· 0 fulfilled/.test(m) && /awaiting feedback/.test(m));
    check('the settlements list says it is not wired, and shows none', /Recent settlements \(not wired yet\)/.test(m) && /No settlements are listed/.test(m));
    check('looking at the market read the catalog and wrote nothing', seen.slice(wire0).includes('GET /api/v1/services') && posts.length === posts0);

    J.servicesMode = 'down';
    await go('/market');
    let d = await body();
    check('a catalog that could not be read says so, and does not say "no services"', /Catalog temporarily unavailable/.test(d) && !/No services listed yet/.test(d));
    J.servicesMode = 'empty';
    await go('/market');
    d = await body();
    check('a catalog that really is empty reads differently from one that could not be read', /No services listed yet/.test(d) && !/temporarily unavailable/.test(d));
    J.servicesMode = 'ok';
    await go('/market');
    const now = (await body()).replace(/\s+/g, ' ');

    check('the market says a trade is a simulation until a wallet is connected', /simulat\w*[^.]*wallet/i.test(now));

    // HIRE: your agent asks for a service. A request is recorded and it stops there.
    const hires0 = posts.length;
    await page.getByRole('button', { name: 'Hire (simulation)' }).first().click();
    check('opening the hire box says it records a request and stops, and sends nothing yet', await until(async () => /This records a request and stops\. Nothing is paid and no score changes\./.test(await body())) && posts.length === hires0);
    check('the buyer offered is the agent made in this browser', (await page.getByLabel('Your agent (the buyer)').locator('option').allInnerTexts()).length === 1);
    const send = page.getByRole('button', { name: 'Send the simulated request' });
    check('it will not send an empty request', await send.isDisabled());
    await page.getByLabel(/What you want from/).fill('Check this supplier quote against two other sources.');
    await send.click();
    check('the request is recorded, and the page says it is not paid and not delivered', await until(async () => /Request recorded\. Contract contract-1, status pending\. Not paid, not delivered\./.test((await body()).replace(/\s+/g, ' '))));
    const hire = posts.slice(hires0).find((p) => p.url === '/api/v1/contracts');
    check('it went to the engine\'s contracts route with the agent\'s own key, for the cheapest listing of that type', !!hire && hire.headers['x-api-key'] === AGENT_KEY && hire.body.buyer_agent_id === AGENT_ID && hire.body.service_id === 'svc-1');
    check('the request is marked simulated and carries numbered acceptance criteria', hire?.body.payload?.is_simulated === true && hire.body.payload.acceptance_criteria?.length === 2 && /supplier quote/.test(hire.body.payload.content));
    check('hiring made one request and nothing else: no escrow, no payment, no rating', posts.length === hires0 + 1 && !seen.some((x) => /\/(escrow|satisfy|fulfill|dispute)$/.test(x)));

    J.contractsMode = 'refuse';
    await go('/market');
    await page.getByRole('button', { name: 'Hire (simulation)' }).first().click();
    await page.getByLabel(/What you want from/).fill('Check this supplier quote against two other sources.');
    await page.getByRole('button', { name: 'Send the simulated request' }).click();
    check('a request the engine refuses says why, and does not say it was recorded', await until(async () => /Not recorded: Buyer RepID below service minimum requirement/.test(await body())) && !/Request recorded/.test(await body()));
    J.contractsMode = 'ok';

    // OFFER: your agent lists a service. This one is a real catalog row, and the page says so.
    await go('/market');
    const offers0 = posts.length;
    const offer = page.locator('[data-offer-service]');
    check('your agent can offer a service for sale, and the page says a listing is real', (await offer.getByRole('button', { name: 'List this service' }).count()) === 1 && /This adds a real listing to the test catalog/.test(await body()));
    check('it will not list a service with no name', await offer.getByRole('button', { name: 'List this service' }).isDisabled());
    await offer.getByLabel('What you call it').fill('Supplier comparison');
    await offer.getByRole('button', { name: 'List this service' }).click();
    check('the listing is confirmed with its id', await until(async () => /Listed: Supplier comparison\. Listing svc-new\./.test((await body()).replace(/\s+/g, ' '))));
    const listed = posts.slice(offers0).find((p) => p.url === '/api/v1/services');
    check('it went to the engine\'s services route with the agent\'s own key, as that agent, at the price typed', !!listed && listed.headers['x-api-key'] === AGENT_KEY && listed.body.provider_agent_id === AGENT_ID && listed.body.service_name === 'Supplier comparison' && listed.body.base_price_usdc_raw === 50_000 && listed.body.service_type === 'cross_validation');
    check('the catalog the engine serves now holds it', SERVICES.length === 4 && SERVICES.at(-1).provider_agent_id === AGENT_ID);
    await offer.getByRole('button', { name: 'Remove this listing' }).click();
    check('the listing can be removed from the same box', await until(async () => /Listing removed\./.test(await body())) && J.deleted.join() === 'svc-new' && SERVICES.length === 3);
    await go('/market');
    check('after removing it the catalog reads as it did before', /2 service types · 3 listings from 2 agents/.test((await body()).replace(/\s+/g, ' ')));
  });

  // ================================================================================================
  await run(5, async () => {
    // No wallet installed: the state most first visitors are in.
    await go('/wallet');
    let w = await body();
    check('with no wallet installed the page explains what one is, instead of breaking', /First you need a browser wallet/.test(w) && !errs.some((e) => /ethereum|wallet/i.test(e)));
    check('it says everything here is testnet play money', /Everything here is testnet/.test(w));
    check('it says your keys stay in your own wallet', /Your actual keys stay in your\s+own wallet; we never see or hold them/.test(w.replace(/\s+/g, ' ')));

    // The person installs a wallet. From here on every page sees one. It starts on Ethereum mainnet.
    await ctx.addInitScript(fakeWalletInit, { owner: OWNER, chainUrl: `${ENGINE}/__chain/tx` });
    await ctx.addInitScript(walletExtras);
    await go('/wallet');
    w = await body();
    check('before connecting, the page says connecting only reads and cannot move anything', /Connect your wallet/.test(w) && /It cannot move anything/.test(w));
    await connect();
    check('after connecting, it shows which account you are using', await until(async () => (await body()).includes(OWNER)));
    w = await body();
    check('on the wrong network it says so and names the one you need', /Wrong network/.test(w) && /Ethereum Mainnet/.test(w) && /Base Sepolia/.test(w));
    check('and the next step is held until you are on the test network', (await page.getByRole('link', { name: /Next: bind your agent/ }).getAttribute('class'))?.includes('pointer-events-none') === true);
    await page.getByRole('button', { name: 'Switch to Base Sepolia' }).click();
    check('one click switches to Base Sepolia', await until(async () => /You.re on Base Sepolia/.test(await body())));
    check('a balance that could not be read says "not zero, just not read"', await until(async () => /not zero, just not read/.test(await body())) && !/0\.0000 ETH/.test(await body()));

    await setWallet({ balances: 'ok' });
    await go('/wallet');
    await connect();
    check('a balance that can be read shows test ETH and test USDC', await until(async () => /0\.0050 ETH/.test((await body()).replace(/\s+/g, ' ')) && /25\.00 USDC/.test((await body()).replace(/\s+/g, ' '))));
    const calls = (await walletState()).calls ?? [];
    check('the wallet page never asked the wallet to sign or send anything', calls.length > 0 && !calls.some((c) => /sign|sendTransaction/i.test(c)), [...new Set(calls)].join(', '));

    await go('/faucet');
    check('the faucet page says we do not hand out tokens', /TrustShell does not send you test tokens and never will/.test(await text('[data-testid="faucet-no-dispense"]')));
    await page.locator('[data-testid="faucet-address"]').fill(OWNER);
    await page.locator('[data-testid="faucet-read"]').click();
    check('it reads your balance back from the test network', await until(async () => (await text('[data-testid="faucet-eth"]')) === '0.005') && (await text('[data-testid="faucet-usdc"]')) === '25.0');
    S.balanceMode = 'down';
    await page.locator('[data-testid="faucet-read"]').click();
    check('an unreadable balance is Not checked and shows no figure, never zero', await until(async () => /not a balance of zero/.test(await text('[data-testid="faucet-balance-not-checked"]'))) && (await count('[data-testid="faucet-eth"]')) === 0);
    S.balanceMode = 'ok';
    check('the faucet only ever read: nothing was dispensed', !seen.some((s) => s.startsWith('POST') && /faucet/.test(s)));

    await go('/spend');
    const sp = await body();
    check('the spend page says it is test network only, with test USDC that has no value', /Test network only: Base Sepolia, with test USDC that has no value\./.test(sp));

    gap('there is a paper-trading mode, named as one',
      /paper/i.test(sp) || /paper/i.test(w),
      'no page offers paper trades as a mode: /spend has a dry run ("Check first") and /stake has a practice stake, neither is a paper trade');
  });

  // ================================================================================================
  await run(6, async () => {
    await openSpend();
    check('an agent nobody has claimed cannot be given a cap: the page says claim it first', await until(async () => /Nobody has claimed this agent yet/.test(await body())) && (await page.getByRole('link', { name: 'claim it with this wallet' }).getAttribute('href')) === '/bind');

    await go('/bind');
    await connect();
    const claim = page.getByRole('button', { name: 'Sign and claim' });
    await claim.waitFor({ timeout: 10_000 });
    await until(() => claim.isEnabled(), 5000);
    check('the claim statement says it moves no funds and grants no spending authority', /It moves no funds and grants no spending/.test((await body()).replace(/\s+/g, ' ')));
    await claim.click();
    check('the claim reaches the engine signed by your wallet, with the agent\'s own key', await until(() => J.binds.length === 1) && J.binds[0].agentKey === AGENT_KEY && J.binds[0].wallet?.toLowerCase() === OWNER, JSON.stringify(J.binds[0] ?? null));
    check('the key travels in a header, never in the body', !!J.binds[0] && !JSON.stringify(J.binds[0].body).includes(AGENT_KEY));

    await openSpend();
    await capRegion().getByText('Agent wallet').waitFor({ timeout: 10_000 });
    let s2 = await capRegion().innerText();
    check('once claimed, the page names the agent\'s own wallet and a cap of 0', s2.toLowerCase().includes(AGENT_WALLET) && /Cap now\s*0\.0 USDC/.test(s2));
    await payRegion().getByLabel('Pay to (address)').fill(PAYEE);
    await payRegion().getByLabel('Amount (USDC)').fill('2');
    await payRegion().getByRole('button', { name: 'Check first' }).click();
    check('paper first: with no cap a dry run says it would not go through, and sends nothing', /This would not go through: you have not approved this agent/.test(await payReply()) && sends.length === 0);

    await capRegion().getByLabel('Cap (USDC)').fill('5');
    await capRegion().getByRole('button', { name: 'Set cap' }).click();
    await capRegion().getByRole('status').waitFor({ timeout: 10_000 });
    const a = approvals.at(-1);
    check('setting the cap is your wallet approving the agent\'s wallet for 5 test USDC', !!a && a.spender === AGENT_WALLET && a.value === 5_000_000n && a.to === USDC_CONTRACT && a.from.toLowerCase() === OWNER);
    const sentByWallet = ((await walletState()).calls ?? []).filter((c) => c === 'eth_sendTransaction').length;
    check('not held by us: the only transaction is that approval, so the USDC never leaves your wallet', approvals.length === 1 && sentByWallet === 1 && sends.length === 0, `approvals ${approvals.length}, wallet sends ${sentByWallet}`);
    check('the page reads the new cap back from the chain', await until(async () => /Cap now\s*5\.0 USDC/.test(await capRegion().innerText())) && /Confirmed\./.test(await capRegion().innerText()));
    await payRegion().getByRole('button', { name: 'Check first' }).click();
    check('a dry run inside the cap says it would go through, and still sends nothing', /This would go through\. Nothing was sent\./.test(await payReply()) && sends.length === 0);

    // The practice stake. /stake reads an account from this browser.
    await page.evaluate((owner) => {
      localStorage.setItem('trustshell_login_token', 'tok_walk');
      localStorage.setItem('trustshell_account', JSON.stringify({ builder_id: 'b1', builder_address: owner, email: 'a@b.test' }));
    }, OWNER);
    await go('/stake');
    const st = (await body()).replace(/\s+/g, ' ');
    check('the stake page is labelled practice, and says there is no escrow and the funds are not locked', (await count('[data-practice-badge]')) === 1 && /There is no escrow contract, and the funds are not locked/.test(st));
    const submit = page.locator('form button[type="submit"]');
    check('a claimed agent is offered the practice stake', await until(async () => (await submit.isEnabled()) && /Stake 100 testnet USDC/.test(await submit.innerText())));
    await submit.click();
    check('the practice stake says it does not raise what the agent may spend', await until(async () => /only a real on-chain deposit raises what the agent may actually spend/.test(await body())));
    check('it sent a deposit with no transaction and no signature: practice, nothing signed', S.deposits.length === 1 && S.deposits[0].body.tx_hash === undefined && S.deposits[0].body.signature === undefined, JSON.stringify(S.deposits[0]?.body));

    gap('a real stake stays in an account that is yours, not one we hold',
      /stays in your (own )?wallet/i.test(st) && !/Send test USDC \(Base Sepolia\) to your agent.s session wallet/.test(st),
      'app/stake/page.tsx: a real stake is a transfer to the agent\'s session address, which the engine holds the key for (REAL_STAKING_ENABLED). Only the /spend approval above keeps funds in the owner\'s wallet');
  });

  // ================================================================================================
  await run(7, async () => {
    await openSpend();
    await capRegion().getByText('Agent wallet').waitFor({ timeout: 10_000 });
    await payRegion().getByLabel('Pay to (address)').fill(PAYEE);
    await payRegion().getByLabel('Amount (USDC)').fill('2');
    await payRegion().getByRole('button', { name: 'Pay', exact: true }).click();
    check('while the server has spending switched off, a real payment is refused and says why', /Not paid: agent spending is switched off on the engine right now\. A dry run still works\. Nothing was sent\./.test(await payReply()) && sends.length === 0);

    chain.state.spendingOn = true;
    await payRegion().getByRole('button', { name: 'Pay', exact: true }).click();
    const paid = await payReply();
    check('with spending on, the agent pays 2 and the cap left is 3', /Paid 2\.0 USDC\. Cap left: 3\.0 USDC\./.test(paid) && sends.length === 1 && sends[0].to === PAYEE);
    check('the receipt links to the Base Sepolia explorer, not mainnet', (await payRegion().getByRole('link', { name: 'See it on Basescan' }).getAttribute('href'))?.startsWith('https://sepolia.basescan.org/tx/0x') === true);
    await payRegion().getByLabel('Amount (USDC)').fill('4');
    await payRegion().getByRole('button', { name: 'Pay', exact: true }).click();
    check('the cap is hard: 4 when 3 is left is refused before anything is sent', /Not paid: over the cap you approved: 4\.0 USDC asked, 3\.0 USDC left/.test(await payReply()) && sends.length === 1);
    await capRegion().getByRole('button', { name: 'Stop it (cap 0)' }).click();
    check('you can stop it: the cap goes to 0 with a real approval of 0', await until(async () => approvals.at(-1)?.value === 0n && /Cap now\s*0\.0 USDC/.test(await capRegion().innerText())));
    await payRegion().getByLabel('Amount (USDC)').fill('1');
    await payRegion().getByRole('button', { name: 'Check first' }).click();
    check('after stopping, even 1 would not go through', /This would not go through: you have not approved this agent/.test(await payReply()));
    const spendText = await body();

    await go(`/passport/${AGENT_ID}`);
    const p = (await body()).replace(/\s+/g, ' ');
    check('the passport shows x402 settlements as the engine counts them: real and simulated, apart', /Payments \(x402\)/.test(p) && /Real settlements\s*0/.test(p) && /Simulated settlements\s*0/.test(p));
    check('a new agent is "Off-chain only" with no ERC-8004 id, and is not called registered', /Off-chain only/.test(p) && /None yet/.test(await text('[data-testid="field-id"]')) && !/Registered on-chain/.test(p));

    await go('/passport/canon-agent');
    const canon = await body();
    check('ERC-8004: an agent reads "Registered on-chain" only with the real registry and a live owner read', (await count('[data-testid="mint-verified"]')) === 1 && (await text('[data-testid="registry-address"]')) === CANON && /live ownerOf\(\) read found an owner/.test(canon) && S.onchainAsked.includes('canon-agent'));
    check('its mint links to Base Sepolia', (await count(`a[href="https://sepolia.basescan.org/tx/${TXHASH}"]`)) === 1);
    await go('/passport/nearmiss-agent');
    check('a registry address that is one character off is not on-chain', !/Registered on-chain/.test(await body()) && (await count('[data-testid="mint-not-checked"]')) === 1);
    await go('/passport/canon-unconfirmed-agent');
    check('a mint the chain could not confirm is NOT_CHECKED, not on-chain', !/Registered on-chain/.test(await body()) && (await count('[data-testid="mint-not-checked"]')) === 1);

    await go('/after-create');
    check('minting your own agent on chain is said to be not offered yet, with no button', /Not offered yet/.test(await text('[data-testid="offer-register"]')) && (await count('[data-testid="offer-register"] a')) === 0);

    gap('the payment your agent made is an x402 payment',
      /x402/i.test(spendText),
      'app/spend/page.tsx pays by USDC allowance (engine src/routes/agent-spend.ts); there is no page where a user\'s agent makes an x402 payment, and the live x402 leg is owner-run (scripts/trustmesh-live-e2e.mjs)');
  });

  // ================================================================================================
  await run(8, async () => {
    await go('/pai');
    await until(async () => /Welcome back/.test(await body()));
    const before = posts.length;
    await askPai('How long is the bridge?');
    check('a planted false claim in the agent\'s answer is shown with a veto, not as a clean answer', await until(async () => /HAL vetoed this answer/.test(await body())) && (await body()).includes(ROME));
    const judged = posts.slice(before).find((p) => p.url.endsWith('/score-event'));
    check('the scorer was given the agent\'s actual words to judge', judged?.body.decision_text === ROME);
    check('a vetoed answer earns nothing: no RepID gain is shown for it', !/\+0\.40/.test((await body()).split(ROME).at(-1) ?? ''));

    J.scoreMode = 'down';
    await askPai('Find me three suppliers again.');
    check('when the scorer cannot be reached the run reads NOT scored, never a score of zero', await until(async () => /this run was NOT scored/.test(await body())));
    J.scoreMode = 'clean';

    const wire0 = seen.length;
    await go('/check');
    await checkClaim(ROME);
    check('the same planted claim, checked by hand, is caught', await until(async () => (await label()) === 'veto') && (await receiptStatus()) === 'PROVISIONAL');
    check('your agent shows as two fields: its score, and its ERC-8004 id', await until(async () => /field 1 · score/i.test(await text('[data-testid="agent-two-fields"]')) && /field 2 · erc-8004 id/i.test(await text('[data-testid="agent-two-fields"]'))));
    check('catching it by hand did not move the score, and the page says so', await until(async () => /Unchanged by this check/.test(await text('[data-testid="two-fields-moved"]'))));
    check('on the wire, the hand check wrote no score', !seen.slice(wire0).some((s) => /score-event|stake|\/spend/.test(s)), seen.slice(wire0).join(', '));

    gap('the engine sends your agent hidden test tasks',
      seen.some((s) => /canar|known-answer|hidden|test-task/i.test(s)),
      'nothing delivers known-answer tasks to a user\'s agent: experimental-repid.ts and hal_test_cases grade the house fleet only (journey map, break 4)');
    await go(`/passport/${AGENT_ID}`);
    gap('the passport shows how many planted claims your agent caught',
      /planted|canar|known.answer|hidden test/i.test(await body()),
      'app/passport/[agentId]/page.tsx has no such record; there is nothing to count until hidden tasks reach user agents');
  });

  // ================================================================================================
  await run(9, async () => {
    await go('/preview');
    const pv = await body();
    check('the published tariff shows what each action is worth', /REFERRAL/.test(pv) && /\+20/.test(pv));
    check('an action whose value cannot be stated is listed as NOT_CHECKED, not hidden', /NOT_CHECKED/.test(pv));
    check('the page says APPROXIMATE: a projection is not an earned score', /APPROXIMATE/i.test(pv));
    const posts0 = posts.length;
    await page.getByRole('button', { name: /^Project$/ }).click();
    check('the projector runs when clicked', await until(async () => /245/.test(await body())));
    const proj = await body();
    check('the tier comes with its caveat about counterparties', /counterpart/i.test(proj));
    check('it says nothing was written', /Nothing was written/i.test(proj));
    check('on the wire, projecting sent no score event', !posts.slice(posts0).some((p) => /score-event/.test(p.url)));

    J.previewMode = 'down';
    await go('/preview');
    check('an unreachable engine shows no table and says NOT_CHECKED, not an empty tariff', (await count('tbody tr')) === 0 && /NOT_CHECKED/.test(await body()));
    J.previewMode = 'up';

    await go('/repid');
    check('the RepID page says a vote alone is PROVISIONAL and a check writes nothing to any score', /PROVISIONAL/.test(await text('[data-testid="repid-settle"]')) && /writes nothing to any score/.test(await text('[data-testid="repid-settle"]')));

    await go('/passport/canon-agent');
    check('another agent\'s passport offers no rating button that would do nothing', (await page.getByRole('button', { name: /rate|vouch|dispute|verify this/i }).count()) === 0);

    const rateRoutes = [];
    for (const r of ['/rate', '/peer-verify', '/verify', `/passport/canon-agent/rate`]) {
      if ((await fetch(`${base}${r}`, { redirect: 'manual' })).status === 200) rateRoutes.push(r);
    }
    await go('/');
    gap('there is a screen where your agent rates another agent\'s claim',
      rateRoutes.length > 0 || (await page.getByRole('link', { name: /rate (an|another) agent|peer verif/i }).count()) > 0,
      'no such page exists in app/; peer verification is engine-only (src/routes/peer-verification.ts) and its panel is off by default (PEER_VERIFY_PANEL_ENABLED)');
    gap('a rating you give moves the rated agent\'s RepID',
      posts.some((p) => /peer-verif|\/rate|\/vote/i.test(p.url)),
      'no rating can be sent from the site; in the engine a peer vote never becomes a score event (journey map, break 1: peer-verify-score.ts insert fails)');
  });

  // ================================================================================================
  await run(10, async () => {
    await go(`/passport/${AGENT_ID}`);
    check('the passport shows your agent\'s score and tier as the engine has them', (await text('[data-testid="field-score"]')).includes('200') && /Tier PROBATIONARY/.test(await text('[data-testid="field-score"]')));
    S.scoreNow = 1200; S.tier = 'ESTABLISHED';
    await go(`/passport/${AGENT_ID}`);
    check('when RepID rises, the passport shows the new score and tier, read fresh', (await text('[data-testid="field-score"]')).replace(/,/g, '').includes('1200') && /Tier ESTABLISHED/.test(await text('[data-testid="field-score"]')));
    const p = (await body()).replace(/\s+/g, ' ');
    check('with no proof yet, the passport says no proof has been generated', /No proof generated for this agent yet\./.test(p));
    check('with no on-chain reputation yet, it shows 0 feedback writes, and no made-up registry', /Feedback writes\s*0/.test(p) && !/pending-mint/.test(p));

    const ceiling = async () => (await page.locator('p', { hasText: /^Authority ceiling$/i }).locator('xpath=following-sibling::p[1]').innerText()).trim();
    J.authorityMode = 'withheld';
    await go('/stake');
    check('autonomy: a ceiling the engine withholds reads "Not established", never $0.00', await until(async () => /^Not established$/i.test(await ceiling())) && !/\$0\.00/.test(await body()));
    J.authorityMode = 'binding';
    await go('/stake');
    check('autonomy: a real ceiling shows its figure', await until(async () => (await ceiling()) === '$50.00'));
    J.authorityMode = 'stub';

    const latest = await fetch(`${base}/receipt/latest`, { redirect: 'manual' });
    check('the receipt address people share goes to the engine\'s receipt, and nowhere else', latest.status === 307 && latest.headers.get('location') === `${RECEIPT_ORIGIN}/api/v1/receipt/latest`, `${latest.status} ${latest.headers.get('location')}`);
    const bad = await fetch(`${base}/receipt/not-a-receipt-id`, { redirect: 'manual' });
    check('a receipt id that is not one is a 404 here, not a redirect', bad.status === 404, String(bad.status));

    await go('/hal-receipt');
    check('the sample receipt page says FIXTURE, not a live receipt', /fixture\. not a live receipt/i.test(await text('[data-testid="fixture-banner"]')));
    await go('/earn-trust');
    const et = await body();
    check('the earned-autonomy page marks what is shipped and what is only a direction', /shipped/i.test(et) && /direction/i.test(et));

    check('across all ten steps the browser asked for nothing outside this app and its stub engine', external.length === 0, [...new Set(external)].slice(0, 3).join(' | '));
    check('no page threw an error anywhere in the walk', errs.length === 0, errs.slice(0, 3).join(' | '));

    await go(`/passport/${AGENT_ID}`);
    const pp = await body();
    gap('the passport says what your tier now lets your agent do on its own',
      /unlock|may now|allowed to|on its own|without asking/i.test(pp),
      'app/passport/[agentId]/page.tsx prints the tier name only; in the engine the tier authority gate runs in shadow at escrow and never enforces');
    gap('your agent\'s receipts are listed with their on-chain anchor',
      /receipt/i.test(pp) && (await count('a[href*="easscan"], a[href*="/receipt/"]')) > 0,
      'no receipt can be minted today (the receipt secret is unset on both hosts: journey map, break 3) and anchoring is off by default (immune/receipt-anchor.ts)');
  });
} finally {
  await browser.close();
  killApp();
  engine.close();
}

// ---- the report ----------------------------------------------------------------------------------
const of = (kind, n) => results.filter((r) => r.kind === kind && (n === undefined || r.step === n));
console.log('\nstep  pass  fail  known gaps');
for (const n of Object.keys(STEPS).map(Number)) {
  console.log(`${String(n).padStart(4)}  ${String(of('pass', n).length).padStart(4)}  ${String(of('fail', n).length).padStart(4)}  ${String(of('gap', n).length).padStart(10)}   ${STEPS[n]}`);
}
const asserted = of('pass').length + of('fail').length;
console.log(`\n${of('pass').length}/${asserted} assertions passed. ${of('gap').length} known gaps (not passes, not counted above).`);
if (of('gap').length) console.log('KNOWN GAPS:\n' + of('gap').map((g) => `  - step ${g.step}: ${g.name}\n      ${g.reason}`).join('\n'));
if (of('fail').length) console.log('FAILED:\n' + of('fail').map((f) => `  - step ${f.step}: ${f.name}`).join('\n'));
// 0 = every assertion passed and every known gap is still open as listed. 2 (NOT_CHECKED) is only ever
// returned above, before anything was looked at; it never shares a code with success.
process.exit(of('fail').length === 0 ? 0 : 1);
