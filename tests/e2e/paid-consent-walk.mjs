/**
 * The browser half of D-216, driven against a mock engine that enforces the real contract.
 *
 * WHY A MOCK AND NOT THE LIVE ENGINE. The thing under test is whether the page speaks the
 * protocol correctly, and the sharpest way to check that is to have the other end refuse
 * anything wrong. The live engine would also spend money and need credentials; this mock
 * spends nothing and asserts more, because it can inspect the bodies it receives.
 *
 * THE ASSERTION THAT MATTERS is #6: the redemption body must equal the body that produced
 * the 402, except for paid_consent. The engine hashes eleven request fields plus the gate
 * token into the binding and refuses a decision whose binding does not match, so a page
 * that rebuilds its request at approval time gets 403 paid_consent_invalid — which reads
 * like a consent bug and is really a mismatched hash. Nothing in a single-request test can
 * catch that; it needs the two bodies compared.
 *
 * Exit 0 VERIFIED · 2 NOT_CHECKED (no Playwright, or a port is occupied) · 1 FAILED.
 * A leaked server exits 2, NOT 0: the run could not finish its own cleanup, so the next run
 * will meet an occupied port and report NOT_CHECKED with no idea why. [Grok review, 6fbe73f]
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { loadPlaywright } from './chromium-path.mjs';

const APP_PORT = 3302;
const ENGINE_PORT = 3303;
const base = `http://127.0.0.1:${APP_PORT}`;
// The engine mounts llmRouter at /api and the handler declares '/v1/llm/complete'
// (repid-engine src/index.ts:761, src/routes/route.ts:229). Anything else is a 404 there.
const ENGINE_PATH = '/api/v1/llm/complete';
const wrongPaths = [];
const ok = [];
const gaps = [];
let leaked = '';

const t = (label, pass, detail = '') => (pass ? ok : gaps).push(`${label}${detail ? ` — ${detail}` : ''}`);

// ---------------------------------------------------------------- the mock engine
// It records every body it is sent so the test can assert on them afterwards.
const seen = [];
let mode = 'free'; // 'free' | 'paid'
let paidCalls = 0;
const OFFER = {
  id: 'offer-0000-1111-2222', provider: 'deepseek', model: 'deepseek-chat',
  payer: 'user', max_usd: 0.25, max_tokens: 1024, expires_at: 0,
};

const cors = (res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'content-type, x-agent-gate-token, authorization');
  res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
};

const engine = createServer((req, res) => {
  if (req.method === 'OPTIONS') { cors(res); res.writeHead(204); res.end(); return; }
  if (req.url !== ENGINE_PATH) {
    wrongPaths.push(req.url);
    cors(res); res.writeHead(404); res.end(JSON.stringify({ error: 'no_such_route' })); return;
  }
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    let body = null;
    try { body = JSON.parse(raw); } catch { body = { unparseable: raw }; }
    seen.push({ body, headers: req.headers });
    res.setHeader('content-type', 'application/json');
    cors(res);

    if (mode === 'die_before_offer') { req.socket.destroy(); return; }
    if (mode === 'free') { res.writeHead(200); res.end(JSON.stringify({ answer: 'free answer', provider: 'cerebras' })); return; }

    const decision = body?.paid_consent;
    if (decision === undefined) {
      OFFER.expires_at = Date.now() + 120_000;
      res.writeHead(402); res.end(JSON.stringify({ error: 'paid_consent_required', offer: OFFER })); return;
    }
    if (decision.approved === false) { res.writeHead(403); res.end(JSON.stringify({ error: 'paid_declined' })); return; }
    if (decision.id !== OFFER.id) { res.writeHead(403); res.end(JSON.stringify({ error: 'paid_consent_invalid' })); return; }
    if (mode === 'die_after_approve') {
      // The approval was valid and accepted. The engine may well have called the provider;
      // the socket dies before any answer comes back, so spend status is genuinely unknown.
      // paidCalls is deliberately NOT incremented: the assertion is on what the PAGE says,
      // not on a counter that would beg the question.
      req.socket.destroy();
      return;
    }
    paidCalls += 1;
    res.writeHead(200); res.end(JSON.stringify({ answer: 'paid answer', provider: OFFER.provider, model: OFFER.model }));
  });
});

const listen = (server, port) => new Promise((resolve) => {
  server.once('error', () => resolve(false));
  server.listen(port, '127.0.0.1', () => resolve(true));
});

if (!(await listen(engine, ENGINE_PORT))) {
  console.log(`NOT_CHECKED: port ${ENGINE_PORT} is occupied, so the mock engine could not start.`);
  process.exit(2);
}

// ---------------------------------------------------------------- build + serve the site
// NEXT_PUBLIC_* is inlined by static analysis of literal references, and agent-gate.ts reads
// process.env.NEXT_PUBLIC_REPID_ENGINE_URL literally, so a build-time value reaches the browser.
const env = { ...process.env, NEXT_PUBLIC_REPID_ENGINE_URL: `http://127.0.0.1:${ENGINE_PORT}` };
const b = spawn('npx', ['next', 'build'], { stdio: 'inherit', env });
if ((await new Promise((r) => b.on('exit', r))) !== 0) { console.error('build failed'); engine.close(); process.exit(1); }

const app = spawn('npx', ['next', 'start', '-p', String(APP_PORT)], { stdio: 'ignore', env, detached: true });
const stop = () => {
  try { process.kill(-app.pid, 'SIGKILL'); return; } catch { /* no process group: fall through */ }
  try { app.kill('SIGKILL'); } catch (e) {
    leaked = `could not stop the server on port ${APP_PORT} (pid ${app.pid}): ${e?.message ?? e}`;
    console.error(`WARNING: ${leaked}`);
  }
};

let ready = false;
let lastErr = 'never answered';
for (let i = 0; i < 60; i += 1) {
  try { if ((await fetch(`${base}/ask`)).ok) { ready = true; break; } } catch (e) { lastErr = e?.message ?? String(e); }
  await new Promise((r) => setTimeout(r, 1000));
}
if (!ready) {
  stop(); engine.close();
  console.log(`NOT_CHECKED: the site never came up on port ${APP_PORT} (last error: ${lastErr}).`);
  process.exit(2);
}

const pw = await loadPlaywright();
if (!pw) {
  stop(); engine.close();
  console.log('NOT_CHECKED: Playwright is not available here.');
  process.exit(2);
}

const browser = await pw.chromium.launch();
try {
  // ---- 1. free path spends nothing
  mode = 'free'; seen.length = 0;
  let page = await browser.newPage();
  await page.goto(`${base}/ask`);
  await page.fill('[data-testid="ask-input"]', 'what is a repid');
  await page.click('[data-testid="ask-send"]');
  await page.waitForSelector('[data-testid="answer"]', { timeout: 15000 });
  const freeKind = await page.textContent('[data-testid="answer-kind"]');
  t('free answer spends nothing', /Nothing was spent/.test(freeKind ?? ''), freeKind?.trim());
  t('the answer reads as text, not raw JSON',
    (await page.textContent('[data-testid="answer-text"]'))?.trim() === 'free answer');
  t('no offer shown on a free answer', (await page.locator('[data-testid="offer"]').count()) === 0);
  t('free path made no paid call', paidCalls === 0, `paidCalls=${paidCalls}`);
  // Codex, #819: the counter alone was near-vacuous here, since the mock's free branch
  // cannot increment it. Counting requests makes the failure it guards reachable.
  t('THE FREE PATH SENT THE ENGINE EXACTLY ONE REQUEST — a second would be an unasked redemption',
    seen.length === 1, `requests=${seen.length}`);
  await page.close();

  // ---- 2. paid path shows the OFFER's terms
  mode = 'paid'; seen.length = 0;
  page = await browser.newPage();
  await page.goto(`${base}/ask`);
  await page.fill('[data-testid="ask-input"]', 'price a rare thing');
  await page.click('[data-testid="ask-send"]');
  await page.waitForSelector('[data-testid="offer"]', { timeout: 15000 });
  t("offer names the offer's provider", (await page.textContent('[data-testid="offer-provider"]'))?.trim() === OFFER.provider);
  t("offer names the offer's model, not the request's",
    (await page.textContent('[data-testid="offer-model"]'))?.trim() === OFFER.model);
  const usd = await page.textContent('[data-testid="offer-max-usd"]');
  t('cost reads as a ceiling, not a price', /at most \$0\.25/.test(usd ?? ''), usd?.trim());
  t('payer is disclosed', (await page.textContent('[data-testid="offer-payer"]'))?.trim() === 'you');
  const exp = await page.textContent('[data-testid="offer-expiry"]');
  t('expiry counts down', /^\d+s$/.test(exp?.trim() ?? ''), exp?.trim());
  t('402 made no paid call', paidCalls === 0, `paidCalls=${paidCalls}`);

  // ---- 3. no provider key is ever sent
  const keyish = seen.some((s) => JSON.stringify(s.body).match(/user_paid_keys|api[_-]?key|sk-/i));
  t('no provider key in any request body', !keyish);
  t('THE CLIENT USES THE ENGINE\'S REAL PATH', wrongPaths.length === 0,
    wrongPaths.length ? `404'd on ${[...new Set(wrongPaths)].join(', ')}` : ENGINE_PATH);

  // ---- 4. decline yields zero paid calls
  await page.click('[data-testid="offer-decline"]');
  await page.waitForSelector('[data-testid="declined"]', { timeout: 15000 });
  t('decline is reported as declined', (await page.locator('[data-testid="declined"]').count()) === 1);
  t('DECLINE MADE ZERO PAID CALLS', paidCalls === 0, `paidCalls=${paidCalls}`);
  t('the offer is gone after declining', (await page.locator('[data-testid="offer"]').count()) === 0);

  // ---- 5. the redemption body equals the body that produced the 402, but for paid_consent
  const asked = seen.filter((s) => s.body?.paid_consent === undefined);
  const settled = seen.filter((s) => s.body?.paid_consent !== undefined);
  t('one ask and one settle reached the engine', asked.length === 1 && settled.length === 1,
    `asked=${asked.length} settled=${settled.length}`);
  if (asked.length === 1 && settled.length === 1) {
    const strip = (o) => { const c = { ...o }; delete c.paid_consent; return JSON.stringify(Object.keys(c).sort().map((k) => [k, c[k]])); };
    t('REDEMPTION RESENDS THE IDENTICAL QUESTION', strip(asked[0].body) === strip(settled[0].body),
      'a rebuilt body would not match the engine\'s binding hash');
    t('the gate-token header is identical on both',
      asked[0].headers['x-agent-gate-token'] === settled[0].headers['x-agent-gate-token']);
    t('consent_session is a shape the engine accepts',
      /^[a-f0-9]{32,128}$/.test(String(asked[0].body?.consent_session ?? '')));
  }
  await page.close();

  // ---- 5b. editing the question closes its offer, so nobody approves a question they are not looking at
  seen.length = 0; paidCalls = 0;
  page = await browser.newPage();
  await page.goto(`${base}/ask`);
  await page.fill('[data-testid="ask-input"]', 'price a rare thing');
  await page.click('[data-testid="ask-send"]');
  await page.waitForSelector('[data-testid="offer"]', { timeout: 15000 });
  await page.fill('[data-testid="ask-input"]', 'a different question');
  t('editing the question closes the offer', (await page.locator('[data-testid="offer"]').count()) === 0);
  t('and sends nothing', seen.length === 1 && paidCalls === 0, `requests=${seen.length} paidCalls=${paidCalls}`);
  await page.close();

  // ---- 6. approve permits exactly one paid call
  seen.length = 0; paidCalls = 0;
  page = await browser.newPage();
  await page.goto(`${base}/ask`);
  await page.fill('[data-testid="ask-input"]', 'price a rare thing');
  await page.click('[data-testid="ask-send"]');
  await page.waitForSelector('[data-testid="offer"]', { timeout: 15000 });
  await page.click('[data-testid="offer-approve"]');
  await page.waitForSelector('[data-testid="answer"]', { timeout: 15000 });
  const paidKind = await page.textContent('[data-testid="answer-kind"]');
  t('a paid answer says so', /paid provider you approved/.test(paidKind ?? ''), paidKind?.trim());
  t('ONE APPROVAL PERMITTED EXACTLY ONE PAID CALL', paidCalls === 1, `paidCalls=${paidCalls}`);
  t('the offer is gone after approving, so it cannot be clicked twice',
    (await page.locator('[data-testid="offer-approve"]').count()) === 0);
  await page.close();

  // ---- 7. AN ERROR AFTER APPROVAL MUST NOT CLAIM NOTHING WAS SPENT
  // Codex found this on #819: the error view said "Nothing was spent." on every path, including
  // after the user had already approved. At that point the engine may have reached the provider
  // and only the answer is lost, so the truthful report is "unknown" -- NOT_CHECKED, not a
  // verified negative, and it is the one screen where that distinction is about money.
  mode = 'die_after_approve'; seen.length = 0; paidCalls = 0;
  page = await browser.newPage();
  await page.goto(`${base}/ask`);
  await page.fill('[data-testid="ask-input"]', 'price a rare thing');
  await page.click('[data-testid="ask-send"]');
  await page.waitForSelector('[data-testid="offer"]', { timeout: 15000 });
  await page.click('[data-testid="offer-approve"]');
  await page.waitForSelector('[data-testid="error"]', { timeout: 20000 });
  const afterApprove = (await page.textContent('[data-testid="error-spend"]'))?.trim() ?? '';
  t('AFTER APPROVAL A FAILURE DOES NOT CLAIM NOTHING WAS SPENT',
    !/Nothing was spent/.test(afterApprove), afterApprove.slice(0, 80));
  t('after approval a failure reports the spend as unknown',
    /cannot tell whether the paid call went through/.test(afterApprove), afterApprove.slice(0, 80));
  await page.close();

  // ---- 8. and the same screen BEFORE approval still says nothing was spent, because that is true
  mode = 'die_before_offer'; seen.length = 0;
  page = await browser.newPage();
  await page.goto(`${base}/ask`);
  await page.fill('[data-testid="ask-input"]', 'what is a repid');
  await page.click('[data-testid="ask-send"]');
  await page.waitForSelector('[data-testid="error"]', { timeout: 20000 });
  const beforeApprove = (await page.textContent('[data-testid="error-spend"]'))?.trim() ?? '';
  t('before approval a failure DOES say nothing was spent, which is the true claim',
    /Nothing was spent/.test(beforeApprove), beforeApprove.slice(0, 80));
  await page.close();
} catch (e) {
  gaps.push(`threw: ${e?.message ?? e}`);
  try {
    const pages = browser.contexts().flatMap((c) => c.pages());
    for (const pg of pages) {
      const txt = (await pg.textContent('[data-testid="ask-page"]'))?.replace(/\s+/g, ' ').slice(0, 300);
      gaps.push(`page showed instead: ${txt ?? '(no ask-page)'}`);
    }
  } catch { /* the dump is a courtesy; its own failure must not mask the real one */ }
} finally {
  await browser.close();
  stop();
  engine.close();
}

for (const line of ok) console.log(`  OK   ${line}`);
for (const line of gaps) console.error(`  GAP  ${line}`);
if (gaps.length) { console.error(`FAILED: ${gaps.length} gap(s)`); process.exit(1); }
if (leaked) {
  console.log(`NOT_CHECKED: every assertion passed, but ${leaked}`);
  console.log(`  Clear it before the next run:  pkill -f next-server`);
  process.exit(2);
}
console.log(`VERIFIED: ${ok.length} assertions — decline spends nothing, one approval buys one call, the offer's own terms are shown.`);
process.exit(0);
