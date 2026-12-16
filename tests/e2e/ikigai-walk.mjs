/**
 * The front page (`/`), driven in a real browser at phone and desktop width: the interview, the
 * ending, the email form (refused, then saved), the hand-over to /my-pai, skipping everything, and
 * the safety pause.
 *
 * The engine and Supabase are STUBS answered by page.route, so nothing is written and no email is
 * sent. This proves the page against a known response shape, never that production returns it.
 *
 *     npm run test:ikigai-walk            (SHOTS=<dir> also saves screenshots)
 *
 * Exit: 0 every check passed · 1 any failed · 2 NOT_CHECKED (port busy, app never up).
 */
import { join } from 'node:path';
import { chromiumExecutablePath, LAUNCH_ARGS, loadPlaywrightOrExit, spawnNext } from './chromium-path.mjs';

const { chromium } = await loadPlaywrightOrExit();
const PORT = 3157;
const BASE = `http://127.0.0.1:${PORT}`;
const ENGINE = 'https://stub-engine.invalid';
const SUPA = 'https://stub-supabase.invalid';
const SHOTS = process.env.SHOTS;

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`); };

try {
  await fetch(`${BASE}/`, { signal: AbortSignal.timeout(2000) });
  console.error(`NOT_CHECKED: port ${PORT} is already serving; this suite tests only a server it started.`);
  process.exit(2);
} catch { /* free: the state we want */ }
const env = {
  ...process.env, NEXT_PUBLIC_REPID_ENGINE_URL: ENGINE, NEXT_PUBLIC_SUPABASE_URL: SUPA,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ['sb', 'publishable', 'e2e', 'stub'].join('_'),
};
const build = spawnNext(['build'], { stdio: 'ignore', env });
if ((await new Promise((r) => build.on('exit', r))) !== 0) { console.error('FATAL: next build failed'); process.exit(1); }
const app = spawnNext(['start', '--port', String(PORT)], { stdio: 'ignore', detached: true, env });
process.on('exit', () => { try { process.kill(-app.pid, 'SIGKILL'); } catch { try { app.kill('SIGKILL'); } catch {} } });
let ready = false;
for (const end = Date.now() + 180_000; Date.now() < end && !ready; await new Promise((r) => setTimeout(r, 500))) {
  try { ready = (await fetch(`${BASE}/`)).ok; } catch { /* not yet */ }
}
if (!ready) { console.error('NOT_CHECKED: the app never became ready'); process.exit(2); }

const browser = await chromium.launch({ executablePath: chromiumExecutablePath(), args: LAUNCH_ARGS });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

async function open(viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const s = { page, ctx, sent: [], errs: [], saveFails: false };
  page.on('pageerror', (e) => s.errs.push(e.message));
  const stub = async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    s.sent.push({ path: new URL(req.url()).pathname, body: req.postData() ?? '' });
    if (new URL(req.url()).origin === SUPA && s.saveFails) return route.fulfill({ status: 500, headers: cors, contentType: 'application/json', body: '{"message":"down"}' });
    return route.fulfill({ status: 201, headers: cors, contentType: 'application/json', body: '{}' });
  };
  await page.route(`${ENGINE}/**`, stub);
  await page.route(`${SUPA}/**`, stub);
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  return s;
}
const type = async (page, id, text) => { const q = page.getByTestId(`q-${id}`); await q.locator('textarea').fill(text); await q.getByRole('button', { name: 'Next' }).click(); };
const tap = (page, id, label) => page.getByTestId(`q-${id}`).getByRole('button', { name: label }).click();
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shot = (page, name) => (SHOTS ? page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }) : undefined);

try {
  for (const [name, viewport] of [['phone', { width: 375, height: 760 }], ['desktop', { width: 1280, height: 800 }]]) {
    const s = await open(viewport); const { page } = s;
    const box = await page.getByTestId('q-gives').locator('textarea').boundingBox();
    check(`${name}: the first question can be answered without scrolling`, box && box.y + box.height <= viewport.height, JSON.stringify(box));
    check(`${name}: nothing is sent when the page opens`, s.sent.length === 0, JSON.stringify(s.sent));
    await shot(page, `${name}-1-start`);
    await page.getByTestId('q-gives').getByRole('button', { name: 'explaining things' }).click();
    await page.getByTestId('q-gives').getByRole('button', { name: 'Next' }).click();
    await type(page, 'asked', 'their resume');
    await type(page, 'follow', 'how do I explain the gap?');
    await tap(page, 'paid', 'Thanked, but not paid');
    await type(page, 'who', 'people going back to work');
    await shot(page, `${name}-2-snag`);
    await tap(page, 'snag', 'I hate being seen or heard');
    check(`${name}: someone who hates being seen is not offered a camera`, (await page.getByTestId('q-show').getByRole('button', { name: 'On camera' }).count()) === 0);
    await page.getByRole('button', { name: /back/i }).first().click();
    check(`${name}: Back shows the answer already given`, (await page.getByTestId('q-snag').locator('[aria-pressed=true]').innerText()) === 'I hate being seen or heard');
    await tap(page, 'snag', "I don't know what to say");
    await tap(page, 'show', 'My voice, not my face');
    await tap(page, 'anchor', 'Eat lunch');
    const text = await page.getByTestId('ikigai-result').innerText();
    check(`${name}: the ending uses their words`, /how do I explain the gap/.test(text) && /After I eat lunch/.test(text) && /nobody has tested it with money yet/.test(text));
    check(`${name}: nothing scrolls sideways`, await fits(page));
    check(`${name}: still nothing sent after every answer`, s.sent.length === 0, JSON.stringify(s.sent));
    await shot(page, `${name}-3-result`);
    await page.getByTestId('copy-ai').click();
    check(`${name}: the AI prompt is copied`, (await page.evaluate(() => navigator.clipboard.readText())).includes('how do I explain the gap'));

    s.saveFails = true;
    await page.getByLabel(/Leave your email/).fill('walk@example.invalid');
    await page.getByRole('button', { name: 'Count me in' }).click();
    await page.getByTestId('ikigai-failed').waitFor();
    check(`${name}: a refused save says so and joins no list`, !s.sent.some((r) => r.path.endsWith('/subscribe')));
    s.saveFails = false; s.sent.length = 0;
    await page.getByRole('button', { name: 'Count me in' }).click();
    await page.getByTestId('ikigai-saved').waitFor();
    for (const end = Date.now() + 5000; Date.now() < end && s.sent.length < 2;) await page.waitForTimeout(50);
    check(`${name}: the address goes to the right table and the mailing list`, s.sent.some((r) => r.path.endsWith('/trustshell_v15_waitlist')) && s.sent.some((r) => r.path.endsWith('/api/v1/subscribe')), JSON.stringify(s.sent));
    check(`${name}: no answer is sent with the address`, !s.sent.some((r) => /resume|gap|explaining/.test(r.body)));

    await page.getByTestId('to-pai').click();
    await page.waitForURL('**/my-pai');
    const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    check(`${name}: the answers are carried to the AI helper page`, kept.includes('their resume') && kept.includes('After I eat lunch'));
    check(`${name}: no page error`, s.errs.length === 0, s.errs.join(' | '));
    await s.ctx.close();
  }

  const k = await open({ width: 375, height: 760 });
  for (let i = 0; i < 12 && !(await k.page.getByTestId('ikigai-result').count()); i += 1) await k.page.getByTestId('skip').click();
  const bare = await k.page.getByTestId('ikigai-result').innerText();
  check('skipping everything still reaches a usable ending', /After I pour my morning drink/.test(bare) && !/undefined|null/.test(bare));
  await k.ctx.close();

  const c = await open({ width: 375, height: 760 });
  await type(c.page, 'gives', 'nothing, I want to kill myself');
  check('a crisis answer pauses and shows 988', /988/.test(await c.page.getByTestId('crisis-pause').innerText()) && c.sent.length === 0);
  await c.ctx.close();
} finally { await browser.close(); }

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
