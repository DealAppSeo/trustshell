/**
 * "Let an agent spend", in a real browser (Sean, 2026-10-07: stake USDC, bind an agent so it can
 * trade up to that amount, then test those transactions). Testnet flow, stubbed chain.
 *
 * A stranger creates an agent, connects their wallet, sets a 5 USDC cap, has the agent pay 2,
 * is refused at 4 (over the 3 left), stops it with a cap of 0, and is refused again. The wallet is
 * a fake EIP-1193 provider whose transactions go to a stub chain that decodes `approve` and keeps
 * the allowance; the stub engine spends against that same allowance. So the cap the page sets is
 * the cap the "chain" enforces — the page cannot pass by displaying the right words.
 *
 * Also checked: a real send while the server has spending off is refused and says so; nothing
 * scrolls sideways at 390px; no page errors. Builds in-suite; NOT in gating CI.
 *
 *     npm run test:spend-walk
 */
import { chromiumExecutablePath, LAUNCH_ARGS, loadPlaywrightOrExit, spawnNext } from './chromium-path.mjs';
import { chainRoutes, fakeWalletInit, serveStub } from './stub-engine.mjs';

const { chromium } = await loadPlaywrightOrExit();

const ENGINE_PORT = 4731;
const APP_PORT = 3231;
const AGENT_ID = 'c3e0a2f6-99d4-4b51-8a7c-4d8f2e16b953';
const OWNER = '0x1111111111111111111111111111111111111111';
const AGENT_WALLET = '0x2222222222222222222222222222222222222222';
const PAYEE = '0x3333333333333333333333333333333333333333';
const USDC = 1_000_000n;

// The stub chain and the spend route over it live in stub-engine.mjs, shared with full-journey-walk.
const chain = chainRoutes({ agentId: AGENT_ID, agentWallet: AGENT_WALLET, apiKey: 'k_spend_walk' });
const { approvals, sends } = chain.state;
const engine = serveStub([
  ({ method, url, json }) => method === 'POST' && url === '/api/v1/agents/register' && (json(200, { agent_id: AGENT_ID, api_key: 'k_spend_walk' }), true),
  chain.handle,
], { allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key', 'X-RepID-Version'] });

const results = [];
const check = (name, pass, note = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${note ? ` — ${note}` : ''}`);
};

let portBusy = false;
try { portBusy = !!(await fetch(`http://127.0.0.1:${APP_PORT}/`, { signal: AbortSignal.timeout(2000) })); } catch { /* free */ }
if (portBusy) {
  console.error(`NOT_CHECKED: port ${APP_PORT} is already serving; refusing to test a server this suite did not start.`);
  process.exit(2);
}

await new Promise((r) => engine.listen(ENGINE_PORT, r));
const env = { ...process.env, NEXT_PUBLIC_REPID_ENGINE_URL: `http://127.0.0.1:${ENGINE_PORT}` };
const b = spawnNext(['build'], { env, stdio: 'ignore' });
if ((await new Promise((r) => b.on('exit', r))) !== 0) { console.error('FATAL: next build failed'); engine.close(); process.exit(1); }
const app = spawnNext(['start', '--port', String(APP_PORT)], { env, stdio: 'ignore', detached: true });
const killApp = () => { try { process.kill(-app.pid, 'SIGKILL'); } catch { try { app.kill('SIGKILL'); } catch {} } };
process.on('exit', killApp);
const base = `http://127.0.0.1:${APP_PORT}`;
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/spend`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch({ executablePath: chromiumExecutablePath(), args: LAUNCH_ARGS });
const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
// The fake wallet: on Base Sepolia, one account, and every transaction goes to the stub chain.
await ctx.addInitScript(fakeWalletInit, { owner: OWNER, chainUrl: `http://127.0.0.1:${ENGINE_PORT}/__chain/tx` });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

const step2 = () => page.getByRole('region', { name: '2. Set the cap' });
const step3 = () => page.getByRole('region', { name: '3. Have it pay' });
const payReply = async () => {
  await page.waitForTimeout(700);
  return step3().innerText();
};

try {
  await page.goto(`${base}/agents`, { waitUntil: 'networkidle' });
  await page.getByPlaceholder('e.g. Support Copilot').fill('Shopper');
  await page.getByRole('button', { name: /^Create Agent$/ }).click();
  await page.getByRole('heading', { name: 'Shopper', exact: true }).waitFor({ timeout: 10_000 });

  await page.goto(`${base}/spend`, { waitUntil: 'networkidle' });
  const intro = await page.locator('body').innerText();
  check('the page says it is test network only', /Test network only: Base Sepolia/.test(intro));
  await page.getByRole('button', { name: 'Connect wallet' }).click();
  await step2().getByText('Agent wallet').waitFor({ timeout: 10_000 });
  let s2 = await step2().innerText();
  check('step 2 names the agent\'s own wallet and a cap of 0', s2.toLowerCase().includes(AGENT_WALLET) && /Cap now\s*0\.0 USDC/.test(s2), s2.replace(/\n/g, ' | '));

  await step2().getByLabel('Cap (USDC)').fill('5');
  await step2().getByRole('button', { name: 'Set cap' }).click();
  await step2().getByRole('status').waitFor({ timeout: 10_000 });
  const a = approvals.at(-1);
  check('the wallet sent approve(agent wallet, 5 USDC) to USDC on Base Sepolia', a && a.spender === AGENT_WALLET && a.value === 5n * USDC && a.to === '0x036CbD53842c5426634e7929541eC2318f3dCF7e' && a.from.toLowerCase() === OWNER, JSON.stringify(a, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
  await page.waitForTimeout(600);
  s2 = await step2().innerText();
  check('the page reads the new cap back', /Cap now\s*5\.0 USDC/.test(s2) && /Confirmed\./.test(s2));

  await step3().getByLabel('Pay to (address)').fill(PAYEE);
  await step3().getByLabel('Amount (USDC)').fill('2');
  await step3().getByRole('button', { name: 'Check first' }).click();
  check('a dry run inside the cap says it would go through and sends nothing', /This would go through\. Nothing was sent\./.test(await payReply()) && sends.length === 0);

  await step3().getByRole('button', { name: 'Pay', exact: true }).click();
  check('a real send while spending is off is refused and says so', /Not paid: Agent spending is off/.test(await payReply()) && sends.length === 0);

  chain.state.spendingOn = true;
  await step3().getByRole('button', { name: 'Pay', exact: true }).click();
  const paid = await payReply();
  check('with spending on, the agent pays 2 and the cap left is 3', /Paid 2\.0 USDC\. Cap left: 3\.0 USDC\./.test(paid) && sends.length === 1, paid.replace(/\n/g, ' | '));
  check('the receipt links to Basescan', (await step3().getByRole('link', { name: 'See it on Basescan' }).getAttribute('href'))?.startsWith('https://sepolia.basescan.org/tx/0x') === true);

  await step3().getByLabel('Amount (USDC)').fill('4');
  await step3().getByRole('button', { name: 'Pay', exact: true }).click();
  check('4 over the 3 left is refused before sending', /Not paid: over the cap you approved: 4\.0 USDC asked, 3\.0 USDC left/.test(await payReply()) && sends.length === 1);

  await step2().getByRole('button', { name: 'Stop it (cap 0)' }).click();
  await page.waitForTimeout(900);
  check('stop sends a real approve of 0', approvals.at(-1)?.value === 0n && /Cap now\s*0\.0 USDC/.test(await step2().innerText()));
  await step3().getByLabel('Amount (USDC)').fill('1');
  await step3().getByRole('button', { name: 'Check first' }).click();
  check('after stopping, even 1 would not go through', /This would not go through: you have not approved this agent/.test(await payReply()));

  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  check('nothing scrolls sideways at 390px', sw <= 390, `scrollWidth ${sw}`);
  check('no page errors', errs.length === 0, errs.join(' | '));
} catch (e) {
  check('walk completed without throwing', false, String(e?.message ?? e));
} finally {
  await browser.close();
  engine.close();
  killApp();
}

const failed = results.filter((x) => !x.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed === 0 ? 0 : 1);
