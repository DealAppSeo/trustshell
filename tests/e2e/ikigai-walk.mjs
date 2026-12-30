/**
 * The short interview (/ikigai), driven in a real browser at phone and desktop width: the interview, the
 * colors, the music and the questions that bring earlier answers back, the ending, the email form (refused, then saved), the hand-over to /my-pai and Back to the plan, skipping everything, and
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

async function open(viewport, path = '/ikigai') {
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
    if (new URL(req.url()).pathname.endsWith('/llm/complete')) return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"answer":"1. Ask a neighbor <b>first</b>","provider":"stub-model"}' });
    return route.fulfill({ status: 201, headers: cors, contentType: 'application/json', body: '{}' });
  };
  await page.route(`${ENGINE}/**`, stub);
  await page.route(`${SUPA}/**`, stub);
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  return s;
}
const type = async (page, id, text) => { const q = page.getByTestId(`q-${id}`); await q.locator('textarea').fill(text); await q.getByRole('button', { name: 'Next' }).click(); };
const tap = (page, id, label) => page.getByTestId(`q-${id}`).getByRole('button', { name: label }).click();
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const hue = (page) => page.locator('[data-hue]').getAttribute('data-hue');
const shot = (page, name) => (SHOTS ? page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }) : undefined);

try {
  for (const [name, viewport] of [['phone', { width: 375, height: 760 }], ['desktop', { width: 1280, height: 800 }]]) {
    const l = await open(viewport, '/');
    check(`${name}: the front page says ikigai and offers the interview, and nothing scrolls sideways`, (await l.page.getByTestId('find-ikigai').isVisible()) && (await fits(l.page)));
    await shot(l.page, `${name}-0-front`);
    await l.ctx.close();

    const s = await open(viewport); const { page } = s;
    const box = await page.getByTestId('q-gives').locator('textarea').boundingBox();
    check(`${name}: the first question can be answered without scrolling`, box && box.y + box.height <= viewport.height, JSON.stringify(box));
    check(`${name}: nothing is sent when the page opens`, s.sent.length === 0, JSON.stringify(s.sent));
    await shot(page, `${name}-1-start`);
    const before = await hue(page);
    check(`${name}: no music, and no word of it, before the question about it`, (await page.getByTestId('music').count()) === 0 && !/music/i.test(await page.locator('main').innerText()));
    await page.getByTestId('q-gives').locator('textarea').fill('cooking');
    check(`${name}: the color does not move while typing`, (await hue(page)) === before, `${before} -> ${await hue(page)}`);
    await page.getByTestId('q-gives').locator('textarea').fill('');
    await page.getByTestId('q-gives').getByRole('button', { name: 'explaining things' }).click(); // into an empty box, one tap is the answer
    await page.getByTestId('q-asked').waitFor();
    check(`${name}: the next question brings the answer back`, /You said "explaining things"/.test(await page.getByTestId('echo').innerText()));
    await shot(page, `${name}-1c-asked`);
    check(`${name}: the color has not moved on the second screen`, (await hue(page)) === before);
    await type(page, 'asked', 'their resume');
    await type(page, 'follow', 'how do I explain the gap?');
    await tap(page, 'paid', 'Thanked, but not paid');
    await type(page, 'who', 'people going back to work');
    check(`${name}: nothing changes before the color question`, (await hue(page)) === before);
    await tap(page, 'feel', 'Blue and calm');
    const half = await hue(page);
    check(`${name}: the music is offered once they have answered, and is off until asked for`, (await page.getByTestId('music').getAttribute('aria-pressed')) === 'false');
    await page.getByTestId('music').click();
    check(`${name}: the next screen is part of the way there`, half !== before && half !== '235', half);
    check(`${name}: an answer from four questions ago comes back`, /Back at the start you said "explaining things"/.test(await page.getByTestId('echo').innerText()));
    await shot(page, `${name}-2-snag`);
    await tap(page, 'snag', 'I hate being seen or heard');
    check(`${name}: the music keeps playing on the next question`, (await page.getByTestId('music').getAttribute('aria-pressed')) === 'true');
    check(`${name}: the screen after that has arrived`, (await hue(page)) === '235', await hue(page));
    check(`${name}: someone who hates being seen is not offered a camera`, (await page.getByTestId('q-show').getByRole('button', { name: 'On camera' }).count()) === 0);
    await page.getByRole('button', { name: /back/i }).first().click();
    check(`${name}: Back shows the answer already given`, (await page.getByTestId('q-snag').locator('[aria-pressed=true]').innerText()) === 'I hate being seen or heard');
    await tap(page, 'snag', "I don't know what to say");
    await tap(page, 'show', 'My voice, not my face');
    await tap(page, 'anchor', 'Eat lunch');
    check(`${name}: making the AI helper comes before the long plan`, (await page.getByTestId('to-pai').boundingBox()).y < (await page.getByTestId('full-plan').boundingBox()).y && !(await page.getByTestId('paid-path').isVisible()));
    await shot(page, `${name}-3-result`);
    await page.getByTestId('full-plan').locator('summary').click();
    const text = await page.getByTestId('ikigai-result').innerText();
    check(`${name}: the ending opens with the side hustle, before the picture`, text.indexOf('One side hustle to try') > 0 && text.indexOf('One side hustle to try') < text.indexOf('What your answers made'));
    check(`${name}: the ending uses their words`, /how do I explain the gap/.test(text) && /After I eat lunch/.test(text) && /nobody has tested it with money yet/.test(text));
    check(`${name}: the ending shows this week, later, and the picture they made`, /This week: find out if someone will pay/.test(text) && /Later: something that can pay you again/.test(text) && (await page.getByTestId('made').locator('path').count()) === 9);
    const four = await page.getByTestId('circles').innerText();
    check(`${name}: the four parts of an ikigai hold their own words, and the unpaid one stays open`, /explaining things/.test(four) && /their resume/.test(four) && /people going back to work/.test(four) && /Still open\. People have thanked you/.test(four), four);
    check(`${name}: the page never explains where the color or the tune came from`, !/color comes from|tune is|one for each answer/i.test(text));
    // The drawn ikigai. This walk answers `thanked`, so the paid part is OPEN -- the one case where
    // a pretty picture is tempted to claim an ikigai nobody earned. Checked against the real render,
    // because geometry asserted in a unit test says nothing about where the browser put the words.
    const venn = page.getByTestId('venn');
    check(`${name}: the picture does not claim an ikigai while a part is open`, (await venn.getAttribute('data-found')) === 'no', String(await venn.getAttribute('data-found')));
    const known = await venn.locator('circle[data-known]').evaluateAll((cs) => cs.map((c) => c.getAttribute('data-known')));
    check(`${name}: three parts are drawn answered and the unpaid one is drawn open`, known.join(',') === 'yes,yes,yes,no', known.join(','));
    const cap = await page.getByTestId('venn-caption').innerText();
    check(`${name}: the share sentence is not offered while a part is open`, /still open/i.test(cap) && !/found my ikigai/i.test(cap), cap);
    const spoken = await venn.getAttribute('aria-label');
    check(`${name}: a screen reader is told the same thing, not more`, /still open/i.test(spoken) && !/All four parts are answered/.test(spoken), String(spoken).slice(0, 120));
    // Label collision at real font metrics: no two lobes' words may overlap, and none may escape.
    const clash = await venn.evaluate((svg) => {
      const groups = [...svg.querySelectorAll('g')].filter((g) => g.querySelector('text'));
      const boxes = groups.map((g) => [...g.querySelectorAll('text')].map((t) => t.getBoundingClientRect()));
      const box = svg.getBoundingClientRect();
      const out = [];
      for (const bs of boxes) for (const b of bs) {
        if (b.left < box.left - 0.5 || b.right > box.right + 0.5 || b.top < box.top - 0.5 || b.bottom > box.bottom + 0.5) out.push('escapes');
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        for (const a of boxes[i]) for (const b of boxes[j]) {
          if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) out.push(`overlap ${i}x${j}`);
        }
      }
      return out;
    });
    check(`${name}: no lobe's words overlap another's, and none escape the picture`, clash.length === 0, clash.join(' '));
    await shot(page, `${name}-5-venn`);

    check(`${name}: the main gig card says nothing until both numbers are in`, (await page.getByTestId('gig-sum').innerText()) === '');
    await page.getByLabel('What you need each month').fill('3,000');
    await page.getByLabel('What one person might pay you in a month').fill('150');
    check(`${name}: the main gig card divides their two numbers`, (await page.getByTestId('gig-sum').innerText()) === 'That is 20 people paying you each month. Start with one.', await page.getByTestId('gig-sum').innerText());
    check(`${name}: no AI is offered to someone who left no blanks`, (await page.getByTestId('ask-ai').count()) === 0);
    await page.getByTestId('music').click();
    check(`${name}: the music stops when asked`, (await page.getByTestId('music').getAttribute('aria-pressed')) === 'false');
    check(`${name}: nothing scrolls sideways`, await fits(page));
    check(`${name}: still nothing sent after every answer`, s.sent.length === 0, JSON.stringify(s.sent));
    await shot(page, `${name}-4-plan`);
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
    check(`${name}: the AI helper page says the answers came along`, await page.getByTestId('answers-here').waitFor({ timeout: 10_000 }).then(() => true, () => false)); // the address changes before the page is drawn
    check(`${name}: the answers are carried to the AI helper page`, kept.includes('their resume') && kept.includes('After I eat lunch'));
    for (const [how, press] of [['the browser Back', () => page.goBack()], ['the Back on the page', () => page.getByTestId('bar-back').click()]]) {
      await press();
      const again = await page.getByTestId('ikigai-result').innerText({ timeout: 5000 }).catch(() => 'no plan on the page');
      check(`${name}: ${how} shows the finished plan again, in their words`, /Help people going back to work with this: their resume\./.test(again) && /After I eat lunch/.test(again), again.slice(0, 200));
      await shot(page, `${name}-5-back`);
      if (!(await page.getByTestId('to-pai').count())) break;
      await page.getByTestId('to-pai').click();
      await page.waitForURL('**/my-pai');
    }
    await page.goBack();
    await page.getByRole('button', { name: /back/i }).first().click();
    check(`${name}: from the plan that came back, the last answer is still there to change`, (await page.getByTestId('q-anchor').locator('[aria-pressed=true]').innerText({ timeout: 5000 }).catch(() => 'no last question')) === 'Eat lunch');
    await page.goto(BASE, { waitUntil: 'networkidle' });
    check(`${name}: opening the site afresh starts afresh`, (await page.getByTestId('find-ikigai').isVisible()) && (await page.getByTestId('ikigai-result').count()) === 0);
    check(`${name}: no page error`, s.errs.length === 0, s.errs.join(' | '));
    await s.ctx.close();
  }

  const v = await open({ width: 375, height: 760 }, '/ikigai?ref=evie-a');
  await v.page.getByTestId('from-evie').waitFor();
  check('a visit from an Evie video is greeted, and reports only the video tag and the step', v.sent.length === 1 && v.sent[0].path.endsWith('/track') && /"ref_code":"evie-a:tour_view"/.test(v.sent[0].body), JSON.stringify(v.sent));
  await v.ctx.close();

  const k = await open({ width: 375, height: 760 });
  for (let i = 0; i < 12 && !(await k.page.getByTestId('ikigai-result').count()); i += 1) await k.page.getByTestId('skip').click();
  const bare = await k.page.getByTestId('ikigai-result').innerText();
  check('skipping everything still reaches a usable ending', /After something I already do every day/.test(bare) && !/undefined|null/.test(bare));
  check('an AI is offered when blanks were left, and nothing was sent before the button', (await k.page.getByTestId('ask-ai').count()) === 1 && k.sent.length === 0);
  await k.page.getByLabel('What are you stuck on?').fill('nobody asks me for anything');
  await k.page.getByRole('button', { name: 'Ask an AI for ideas' }).click();
  await k.page.getByTestId('ai-ideas').waitFor();
  check('the AI gets the note, and its reply is shown as plain text', k.sent.length === 1 && /nobody asks me for anything/.test(k.sent[0].body) && (await k.page.getByTestId('ai-ideas').innerText()).includes('<b>first</b>'), JSON.stringify(k.sent));
  await k.ctx.close();

  const c = await open({ width: 375, height: 760 });
  for (let i = 0; i < 8 && !(await c.page.getByTestId('q-feel').count()); i += 1) await c.page.getByTestId('skip').click();
  await tap(c.page, 'feel', 'Blue and calm');
  await c.page.getByTestId('music').click();
  await c.page.getByTestId('q-snag').locator('textarea').fill('nothing, I want to kill myself');
  await c.page.getByTestId('q-snag').getByRole('button', { name: 'Use my words' }).click();
  check('a crisis answer pauses and shows 988', /988/.test(await c.page.getByTestId('crisis-pause').innerText()) && c.sent.length === 0);
  await c.page.getByRole('button', { name: /go back/ }).click();
  check('the music stopped when it paused', (await c.page.getByTestId('music').getAttribute('aria-pressed')) === 'false');
  await c.ctx.close();
} finally { await browser.close(); }

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
