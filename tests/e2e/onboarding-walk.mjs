/**
 * The plain-language onboarding path, driven in a real phone-width browser, end to end:
 *
 *   tour (/what-is-trustshell) -> choice (/get-pai) -> Personal AI (/my-pai): make the PAI and its public ID, the
 *   interview one question at a time, one outcome, a first plan, a correction, saved in this browser, still there after a reload; forget, delete, share,
 *   the optional email code; the safety pause; what the page says when the engine refuses or is gone.
 *   Then the Professional enquiry (/professional), and that the builders' path (/pai) is one link away.
 *
 * The engine and Supabase are STUBS answered by page.route: the build is given two .invalid origins,
 * so nothing is written anywhere and no email is sent. This proves the pages and their client paths
 * against a known response shape, never that production returns that shape.
 *
 *     npm run test:onboarding-walk
 *
 * Exit: 0 every check passed · 1 any failed · 2 NOT_CHECKED (no browser, port busy, app never up).
 */
import { chromiumExecutablePath, LAUNCH_ARGS, loadPlaywrightOrExit, spawnNext } from './chromium-path.mjs';

const { chromium } = await loadPlaywrightOrExit();
const PORT = 3141;
const BASE = `http://127.0.0.1:${PORT}`;
const ENGINE = 'https://stub-engine.invalid';
const SUPA = 'https://stub-supabase.invalid';
const PLAN = 'FIRST STEPS:\n1. List what is due this week.\n2. Pick the three that matter.\n3. Block one hour for each.\nWHAT I ASSUMED: You work weekdays.\nPASTE THIS: Help me plan my week. <img src=x onerror="window.__hit=1">';

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
};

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
const killApp = () => { try { process.kill(-app.pid, 'SIGKILL'); } catch { try { app.kill('SIGKILL'); } catch {} } };
process.on('exit', killApp);

let ready = false;
for (const end = Date.now() + 180_000; Date.now() < end && !ready; await new Promise((r) => setTimeout(r, 500))) {
  try { ready = (await fetch(`${BASE}/what-is-trustshell`)).ok; } catch { /* not yet */ }
}
if (!ready) { console.error('NOT_CHECKED: the app never became ready'); process.exit(2); }

const browser = await chromium.launch({ executablePath: chromiumExecutablePath(), args: LAUNCH_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 760 }, hasTouch: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));

  // --- stubs -------------------------------------------------------------------------------
  const prompts = [];
  const registers = [];
  const engineCalls = [];
  let engineMode = 'ok';
  let verifyMode = 'ok';
  let mailMode = 'test';
  const mails = [];
  await page.route(`${ENGINE}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url()).pathname;
    engineCalls.push(u);
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.endsWith('/llm/complete')) {
      if (engineMode === 'gone') return route.abort('failed');
      if (engineMode === 'cap') return json(429, { error: 'daily_cap' });
      prompts.push(String(JSON.parse(req.postData() || '{}').prompt ?? ''));
      return json(200, { answer: PLAN, provider: 'mock-free', model_served: 'mock-1' });
    }
    if (u.endsWith('/agents/register')) { registers.push(JSON.parse(req.postData() || '{}')); return json(200, { agent_id: 'pai-e2e-0001', api_key: ['e2e', 'stub', 'key'].join('-') }); }
    if (u.endsWith('/repid/pai-e2e-0001')) return json(200, { score: 200, tier: 'PROBATIONARY' });
    if (u.endsWith('/repid/pai-e2e-0001/history')) return json(200, [{ event_type: 'GENESIS', created_at: '2026-12-04T00:00:00.000Z', repid_before: 0, repid_after: 200 }]);
    if (u.endsWith('/agent-gate/request-otp')) return json(200, { ok: true });
    if (u.endsWith('/agent-gate/verify-otp')) return verifyMode === 'ok' ? json(200, { token: 'e2e-gate' }) : json(400, { error: 'bad_code' });
    if (u.endsWith('/leads/professional')) {
      mails.push(JSON.parse(req.postData() || '{}'));
      return mailMode === 'sent' ? json(200, { ok: true, mode: 'live' }) : json(200, { ok: true, mode: 'test' });
    }
    if (u.endsWith('/agents/pai-e2e-0001/score-event')) return json(200, { delta: 1, hal_decision: 'clean' });
    return json(404, { error: 'not stubbed' });
  });
  const posts = [];
  let supaMode = 'refuse';
  await page.route(`${SUPA}/**`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    posts.push({ url: req.url(), body: req.postData() });
    if (supaMode === 'refuse') return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ code: '42501', message: 'refused' }) });
    return route.fulfill({ status: 201, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });

  const text = () => page.locator('main').innerText();
  const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const counts = () => page.evaluate(() => JSON.parse(localStorage.getItem('trustshell.funnel-counts.v1') || '{}'));

  // --- the tour ----------------------------------------------------------------------------
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  const moved = await fetch(`${BASE}/welcome?ref=aideaguy`, { redirect: 'manual' });
  check('the old /welcome address redirects and keeps the query', moved.status === 308 && /\/what-is-trustshell\?ref=aideaguy$/.test(moved.headers.get('location') ?? ''), `${moved.status} ${moved.headers.get('location')}`);
  const res = await page.goto(`${BASE}/what-is-trustshell?ref=aideaguy`, { waitUntil: 'networkidle' });
  check('tour: the first screen is served', res?.status() === 200, String(res?.status()));
  check('tour: it opens on the tagline and a hero', (await text()).includes('Agents earning trust, before autonomy.') && (await page.locator('h1').count()) === 1);
  const foreign = requests.filter((u) => !u.startsWith(BASE) && !u.startsWith('data:'));
  // This visit carries a shared-link tag, so the tour's first step is sent to the engine: one address, nothing else.
  const track = `${ENGINE}/api/v1/track`;
  check('tour: with a shared-link tag, loading it sends the step to the engine and asks no other host for anything', foreign.length >= 1 && foreign.every((u) => u === track), foreign.join(', '));
  {
    // A visit with no tag counts nothing, so it must ask no other host at all. A fresh context: nothing stored, no stubs.
    const clean = await page.context().browser().newContext({ viewport: page.viewportSize() });
    const bare = await clean.newPage();
    const seen = [];
    bare.on('request', (r) => seen.push(r.url()));
    await bare.goto(`${BASE}/what-is-trustshell`, { waitUntil: 'networkidle' });
    const out = seen.filter((u) => !u.startsWith(BASE) && !u.startsWith('data:'));
    check('tour: with no shared-link tag, loading it asks no other host for anything', out.length === 0, out.join(', '));
    await clean.close();
  }
  {
    // The front door (PR #785): the site address opens on the Personal AI landing. Its sample card leads into the
    // interview (driven by ikigai-walk.mjs) on the same page, and the tour is one link away from there.
    const door = await page.context().browser().newContext({ viewport: page.viewportSize() });
    const front = await door.newPage();
    const r = await front.goto(`${BASE}/`, { waitUntil: 'networkidle' });
    const t = await front.locator('body').innerText();
    check('front door: the site address opens on the Personal AI landing', r?.status() === 200 && (await front.getByTestId('pai-landing').count()) === 1 && (await front.getByTestId('q-gives').count()) === 0);
    check('front door: its heading is "Meet your Personal AI"', await front.getByRole('heading', { level: 1, name: 'Meet your Personal AI', exact: true }).isVisible());
    const tagline = (await front.getByTestId('pai-tagline').innerText()).trim();
    check('front door: its tagline is "An AI that\'s on your side"', tagline === "An AI that's on your side", tagline);
    check('front door: no terminal command on it', !/npx |npm i|--claims/.test(t), t.match(/npx .{0,40}|npm i.{0,30}/)?.[0] ?? '');
    check('front door: its browser title is in plain words', (await front.title()) === 'Meet your Personal AI | TrustShell', await front.title());
    // The page counts the visit, so the sample's privacy line may only speak about the choices made in it.
    const privacy = (await front.getByTestId('pai-sample-privacy').innerText()).trim();
    check('front door: the sample\'s privacy line speaks only about its choices', /choices/i.test(privacy) && !/nothing sent|nothing is sent/i.test(privacy), privacy);
    // Someone who came from a video for their ikigai: one tap to the first question, from the card and from the section.
    for (const way of ['start-ikigai', 'find-ikigai']) {
      await front.getByTestId(way).click();
      await front.getByTestId('q-gives').waitFor();
      check(`front door: ${way} opens the interview in one tap`, (await front.getByTestId('pai-landing').count()) === 0);
      await front.getByTestId('to-landing').click();
      await front.getByTestId('pai-landing').waitFor();
    }
    check('front door: the ikigai section gives a source for its number', (await front.getByTestId('ikigai-door').getByRole('link', { name: 'Gallup, 2026' }).count()) === 1);
    check('front door: nothing scrolls sideways', await front.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await front.getByTestId('pai-sample').getByRole('button', { name: 'Grow my business' }).click();
    await front.getByTestId('pai-sample').getByRole('button', { name: 'A past customer' }).click();
    check('front door: the sample ends on one step for today', await front.getByTestId('pai-sample').getByRole('heading', { name: 'One step for today' }).isVisible());
    await front.getByTestId('start-interview').click();
    await front.getByTestId('q-gives').waitFor();
    check('front door: the sample opens the interview on its first question', (await front.getByTestId('q-gives').count()) === 1 && (await front.getByTestId('pai-landing').count()) === 0);
    const tourLink = front.getByRole('link', { name: 'See what TrustShell is' });
    check('front door: the first question has a link to the tour', (await tourLink.count()) === 1);
    await tourLink.click();
    await front.waitForURL('**/what-is-trustshell');
    check('front door: one link leads to the tour', (await front.getByTestId('get-pai').count()) === 1);
    await front.goBack();
    await front.waitForURL(`${BASE}/`);
    check('front door: Back from the tour shows one developer link', (await front.getByTestId('for-developers').count()) === 1);
    await front.getByTestId('for-developers').click();
    await front.waitForURL('**/developers');
    check('front door: one link leads developers to the page that used to be the home page', await front.getByRole('heading', { level: 1, name: 'Check what your AI agent did, not what it says it did.' }).isVisible());
    await door.close();
  }
  check('tour: nothing scrolls sideways at 375 px', await noSideScroll());
  check('tour: it asks for no email, name or sign-in', (await page.locator('input').count()) === 0);
  const heroes = [await page.locator('h1').innerText()];
  for (let n = 2; n <= 5; n++) {
    await page.getByTestId('tell-me-more').click();
    await page.waitForTimeout(150);
    heroes.push(await page.locator('h1').innerText());
    check(`tour: screen ${n} still offers Get my PAI`, await page.getByTestId('get-pai').isVisible());
  }
  check('tour: five different screens', new Set(heroes).size === 5, heroes.join(' | '));
  check('tour: the last screen has one button, no "Tell me more"', (await page.getByTestId('tell-me-more').count()) === 0);
  check('tour: the last screen still fits 375 px', await noSideScroll());
  // The browser's own Back leaves the tour in one press since #816; backnav-walk.mjs holds that.
  await page.getByTestId('tour-back').click();
  await page.waitForTimeout(200);
  check('tour: the Back control on the page goes to the screen before, untouched', (await page.locator('h1').innerText()) === heroes[3], await page.locator('h1').innerText());
  await page.getByTestId('not-for-me').click();
  check('leaving: the one-tap card opens and does not cover the page', await page.getByTestId('leaving-card').isVisible() && await page.getByTestId('get-pai').isVisible());
  await page.getByRole('button', { name: 'It might cost too much' }).click();
  check('leaving: the answer is thanked and counted', await page.getByTestId('leaving-thanks').isVisible() && (await counts()).exit_cost === 1);
  check('tell a friend: the ref on the address was kept', (await page.evaluate(() => localStorage.getItem('trustshell.ref.v1'))) === 'aideaguy');

  // --- choice ------------------------------------------------------------------------------
  await page.getByTestId('get-pai').click();
  await page.waitForURL('**/get-pai');
  check('choice: its browser title is in plain words', (await page.title()) === 'TrustShell: pick your starting point', await page.title());
  check('choice: two starting points, Personal and Professional', await page.getByTestId('choice-personal').isVisible() && await page.getByTestId('choice-professional').isVisible());
  check('choice: the builders\' path is one link away', (await page.locator('a[href="/pai"]').count()) === 1);
  const paiPage = await page.request.get(`${BASE}/pai`);
  check('choice: /pai, the builders\' path, is served', paiPage.status() === 200, String(paiPage.status()));
  await page.getByRole('link', { name: 'Start my Personal AI' }).click();
  await page.waitForURL('**/my-pai');
  check('my PAI: its browser title is in plain words', (await page.title()) === 'TrustShell: my Personal AI', await page.title());

  // --- the interview -----------------------------------------------------------------------
  await page.getByTestId('intro').waitFor();
  check('interview: Create my PAI waits for the 18+ tick', await page.getByRole('button', { name: 'Create my PAI' }).isDisabled());
  check('interview: it says where the words go before the first question', /sent to our engine and one outside AI model/.test(await text()) && /Nothing you type in them is sent/.test(await text()));
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create my PAI' }).click();
  await page.getByTestId('name').waitFor();
  await page.getByRole('button', { name: 'Juno' }).click();
  await page.locator('#first').fill('Alexandra');
  await page.locator('#nick').fill('Alex');
  await page.getByRole('button', { name: 'Make my PAI' }).click();
  await page.getByTestId('talk').waitFor();
  check('naming: the engine was asked for an ID under a random name, with none of the typed names', registers.length === 1 && /^pai-[a-z0-9]+$/.test(registers[0].name) && !/Juno|Alex/.test(JSON.stringify(registers[0])), JSON.stringify(registers));
  check('naming: a new PAI says "No verified work yet" beside its starting number', /No verified work yet/.test(await page.getByTestId('record-state').innerText()) && (await page.getByTestId('record-score').innerText()).startsWith('200'));

  // One question at a time; nothing typed here goes anywhere.
  const sentBefore = engineCalls.length;
  check('interview: one question on screen, no email asked', (await page.locator('#talk-answer').count()) === 1 && (await page.locator('input[type=email]').count()) === 0);
  for (const a of ['Explaining things', 'their resume', 'people starting over']) { await page.locator('#talk-answer').fill(a); await page.getByRole('button', { name: 'Next', exact: true }).click(); }
  await page.getByRole('button', { name: 'Skip this one' }).click();
  check('interview: the follow-up quotes an answer that was given', (await page.getByTestId('talk-question').innerText()).includes('their resume'));
  await page.locator('#talk-answer').fill('How do I explain a gap');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByTestId('reflect').waitFor();
  check('interview: it ends on a reflection, a statement to edit and one experiment', (await page.getByTestId('reflection').innerText()).includes('their resume') && (await page.getByTestId('ikigai').inputValue()).length > 20 && /twenty minutes/.test(await page.getByTestId('experiment').inputValue()));
  check('interview: nothing was sent to the engine while answering', engineCalls.length === sentBefore, engineCalls.slice(sentBefore).join(' '));
  await page.getByTestId('reflect-save').click();
  await page.getByTestId('act').waitFor();
  await page.getByRole('button', { name: 'Something else' }).click();

  // The safety pause comes before anything is sent.
  await page.locator('#job').fill('I do not want to be here anymore');
  await page.getByRole('button', { name: 'Show my next step' }).click();
  check('safety: a crisis phrase pauses and shows 988', await page.getByTestId('crisis-pause').isVisible() && /988/.test(await page.getByTestId('crisis-pause').innerText()));
  check('safety: nothing was sent to the engine', prompts.length === 0 && !engineCalls.some((u) => u.endsWith('/llm/complete')));
  await page.getByRole('button', { name: /go back/ }).click();

  // The engine refusing, then gone: never a model's plan, always a reason, and a plain step so the walk goes on.
  await page.locator('#job').fill('Plan my week');
  await page.locator('#progress').fill('Three things done by Friday');
  await page.getByRole('button', { name: 'ChatGPT' }).click();
  await page.getByRole('button', { name: 'Never spend money' }).click();
  await page.getByLabel('Or write your own AI').fill('Le Chat');
  await page.getByLabel('Or write your own rule').fill('Never email my boss');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/my-pai-own-answers.png`, fullPage: true });
  engineMode = 'cap';
  await page.getByRole('button', { name: 'Show my next step' }).click();
  await page.getByTestId('error').waitFor();
  check('engine: the daily limit is named, and no model plan is shown', /resets tomorrow/.test(await page.getByTestId('error').innerText()) && (await page.getByTestId('plan').count()) === 0);
  check('engine: a plain step built from the visitor\'s words stands in, and says no model wrote it', /No AI model wrote this/.test(await page.getByTestId('scripted-step').innerText()) && (await page.getByTestId('scripted-step').innerText()).includes('Plan my week'));
  const ownKept = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  check('write-in: the visitor\'s own AI and rule are kept beside the tapped ones', ownKept.includes('Le Chat') && ownKept.includes('Never email my boss') && ownKept.includes('ChatGPT'));
  engineMode = 'gone';
  await page.getByTestId('ask-again').click();
  await page.waitForTimeout(1200);
  check('engine: unreachable reads as "could not reach", and no model plan is shown', /Could not reach the engine/.test(await page.getByTestId('error').innerText()) && (await page.getByTestId('plan').count()) === 0);

  engineMode = 'ok';
  await page.getByTestId('ask-again').click();
  await page.getByTestId('plan').waitFor();
  check('first result: the plan is on screen', (await page.getByTestId('plan').innerText()).includes('List what is due this week.'));
  check('first result: the request carried the visitor\'s words and choices', prompts[0]?.includes('Plan my week') && prompts[0].includes('Three things done by Friday') && prompts[0].includes('ChatGPT') && prompts[0].includes('Never spend money'), prompts[0]?.slice(0, 300));
  check('first result: it names the model and says nobody checked it', /mock-free/.test(await text()) && /nobody has checked it/.test(await text()));
  check('first result: model text is shown as text, never run as HTML', (await page.locator('[data-testid=plan] img').count()) === 0 && !(await page.evaluate(() => window.__hit)));
  check('first result: no email was asked before it', (await page.locator('input[type=email]').count()) === 0 && (await counts()).first_result_shown === 1);
  await page.getByTestId('copy-plan-prompt').click();
  await page.waitForTimeout(200);
  check('first result: the prompt can be copied, and the AI chosen is one link away', (await page.evaluate(() => navigator.clipboard.readText())).startsWith('Help me plan my week.') && (await page.getByTestId('handoff').getAttribute('href')) === 'https://chatgpt.com/');
  check('first result: fits 375 px', await noSideScroll());

  await page.getByRole('button', { name: 'Not quite' }).click();
  await page.locator('#fix').fill('I work nights');
  await page.getByRole('button', { name: 'Fix my plan' }).click();
  await page.waitForTimeout(800);
  check('correction: the second request carries the correction and the earlier answer', prompts.length === 2 && prompts[1].includes('I work nights') && prompts[1].includes('List what is due this week.'), String(prompts.length));
  check('naming: no plan request carries a name typed on the name form', prompts.length === 2 && !prompts.some((p) => /Juno|Alex/.test(p)), prompts.find((p) => /Juno|Alex/.test(p))?.slice(0, 600));

  await page.getByRole('button', { name: /Yes, that.s right/ }).click();
  await page.getByTestId('home').waitFor();
  check('naming: the PAI uses its name and the nickname', /Good to see you, Alex\. I.m Juno\./.test(await page.getByTestId('greeting').innerText()), await page.getByTestId('greeting').innerText());
  check('naming: it says where it is saved', /saved in this browser/.test(await page.getByTestId('greeting').innerText()));

  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('home').waitFor();
  check('return: after a reload it greets by nickname with no questions asked again', /Good to see you, Alex\. I.m Juno\./.test(await page.getByTestId('greeting').innerText()) && (await counts()).return_resumed >= 1);

  await page.locator('[data-testid=memory] summary').click();
  const mem = await page.getByTestId('memory').innerText();
  check('memory: it lists what it knows, in the visitor\'s words', mem.includes('Plan my week') && mem.includes('Never spend money') && mem.includes('ChatGPT') && mem.includes('Alexandra') && mem.includes('their resume'));
  await page.locator('[data-testid=memory] li', { hasText: 'What it calls you' }).getByRole('button', { name: 'Forget' }).click();
  check('memory: forgetting the nickname falls back to the first name', /Good to see you, Alexandra\./.test(await page.getByTestId('greeting').innerText()));
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('trustshell.pai-profile.v1')));
  check('memory: the forgotten field is gone from storage too', stored.nick === '' && stored.first === 'Alexandra');

  await page.evaluate(() => navigator.clipboard.writeText('cleared')); // the plan prompt copied earlier is not the share message
  await page.getByTestId('share').click();
  await page.getByTestId('note').waitFor({ timeout: 5000 }).catch(() => {});
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  const shared = clip && clip !== 'cleared' ? clip : (await page.getByTestId('note').innerText().catch(() => ''));
  check('gift: no card is drawn while the class page is not public', (await page.getByTestId('gift').count()) === 0);
  check('tell a friend: the message carries a /what-is-trustshell?ref= link', /\/what-is-trustshell\?ref=[a-z0-9]{6,}/.test(shared), shared.slice(0, 160));
  check('tell a friend: it carries none of the visitor\'s answers', !/Plan my week|Alexandra|nights|resume/.test(shared));

  // The same PAI answers in the chat, under the rules saved here; no second PAI is made.
  await page.getByTestId('talk-to-pai').click();
  await page.getByPlaceholder('Ask your agent…').waitFor();
  check('one PAI: the chat opens as the same PAI, by name, with no new interview', (await page.locator('h1').innerText()) === 'Juno' && registers.length === 1);
  const asked = prompts.length;
  await page.getByPlaceholder('Ask your agent…').fill('I do not want to be here anymore');
  await page.getByRole('button', { name: 'Send' }).click();
  check('one PAI: a crisis phrase pauses the chat and sends nothing', await page.getByTestId('crisis-pause').isVisible() && prompts.length === asked);
  await page.getByRole('button', { name: /go back/ }).click();
  await page.getByPlaceholder('Ask your agent…').fill('What first?');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByText('HAL found nothing to flag').waitFor();
  check('one PAI: the message carries the rules saved on /my-pai', prompts.length === asked + 1 && prompts.at(-1).includes('Never spend money') && prompts.at(-1).includes('Never email my boss'), prompts.at(-1)?.slice(0, 300));
  await page.goto(`${BASE}/my-pai`, { waitUntil: 'networkidle' });
  await page.getByTestId('home').waitFor(); await page.locator('[data-testid=memory] summary').click();

  await page.locator('[data-testid=email] summary').click();
  await page.getByLabel('Email', { exact: true }).fill('walker@example.com');
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('Code from the email').waitFor();
  verifyMode = 'bad';
  await page.getByLabel('Code from the email').fill('000000');
  await page.getByRole('button', { name: 'Check the code' }).click();
  await page.getByTestId('email-failed').waitFor();
  check('email: a wrong code is refused and nothing is marked checked', (await page.getByTestId('email-done').count()) === 0);
  verifyMode = 'ok';
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('Code from the email').fill('123456');
  await page.getByRole('button', { name: 'Check the code' }).click();
  await page.getByTestId('email-done').waitFor();
  check('email: a right code is accepted', (await counts()).email_verified === 1);
  check('email: it says it does not move the PAI to another device', /does not move your PAI to another device yet/.test(await page.getByTestId('email').innerText()));

  const c = await counts();
  check('counting: the steps of this walk were counted', c.interview_started === 1 && c.first_result_corrected === 1 && c.profile_saved === 1 && c.share_tap === 1 && c.crisis_pause === 1, JSON.stringify(c));
  check('counting: no typed text is in the counts', c.pai_id_created === 1 && c.talk_done === 1 && !/Plan my week|Alex|walker@|nights|their resume/.test(JSON.stringify(c)));

  // Seed what other pages keep: a sign-in, an email, and the key vault (IndexedDB).
  const idb = (mode, run) => page.evaluate(([mode, run]) => new Promise((done, fail) => {
    const open = indexedDB.open('keyval-store');
    open.onupgradeneeded = () => open.result.createObjectStore('keyval');
    open.onsuccess = () => { const s = open.result.transaction('keyval', mode).objectStore('keyval'); const q = run === 'put' ? s.put({ sealed: 'x' }, 'trustshell_vault_v1') : s.getAllKeys(); q.onsuccess = () => done(q.result); q.onerror = () => fail(q.error); };
  }), [mode, run]);
  await page.evaluate(() => { localStorage.setItem('trustshell_login_token', 't'); localStorage.setItem('trustshell_gate_email', 'walker@example.invalid'); });
  await idb('readwrite', 'put');
  page.once('dialog', (d) => d.dismiss());
  await page.getByTestId('delete-all').click();
  check('delete everything: saying no keeps it all', (await page.evaluate(() => localStorage.getItem('trustshell_login_token'))) === 't' && (await idb('readonly', 'keys')).includes('trustshell_vault_v1'));
  page.once('dialog', (d) => d.accept());
  await page.getByTestId('delete-all').click();
  await page.getByTestId('intro').waitFor();
  check('delete everything: the key vault and every other TrustShell key are gone', (await idb('readonly', 'keys')).length === 0 && (await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('trustshell')))).length === 0);
  check('delete everything: back to the start, nothing left in storage', (await page.evaluate(() => localStorage.getItem('trustshell.pai-profile.v1'))) === null);

  // --- Professional ------------------------------------------------------------------------
  // Delete everything (above) also forgot where this visitor came from, as the privacy page says it does.
  check('delete: the ref and the step counts are gone too', await page.evaluate(() => !localStorage.getItem('trustshell.ref.v1') && !localStorage.getItem('trustshell.funnel-counts.v1')));
  // A fresh arrival from AIdeaGuy, so the enquiry below can carry that ref.
  await page.goto(`${BASE}/what-is-trustshell?ref=aideaguy`, { waitUntil: 'networkidle' });
  await page.goto(`${BASE}/professional`, { waitUntil: 'networkidle' });
  check('professional: its browser title is in plain words', (await page.title()) === 'TrustShell: Professional AI', await page.title());
  check('professional: it promises no reply time', !/business day|within \d|24 hours/i.test(await text()));
  await page.locator('#pro-name').fill('Dana');
  await page.locator('#pro-email').fill('Dana@Corp.com');
  await page.locator('#pro-note').fill('Board packs');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByTestId('pro-failed').waitFor();
  check('professional: a refused save reads Not saved, never Saved', (await page.getByTestId('pro-saved').count()) === 0);
  supaMode = 'ok';
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByTestId('pro-saved').waitFor();
  const last = posts[posts.length - 1];
  let row = null;
  try { row = JSON.parse(last.body); } catch { /* reported below */ }
  check('professional: it writes to the signup table and no other', posts.every((p) => new URL(p.url).pathname === '/rest/v1/trustshell_v15_waitlist'), posts.map((p) => p.url).join(' '));
  check('professional: the row has the email, the source, and name, note and ref in metadata',
    row?.email === 'dana@corp.com' && row.source === 'trustshell.dev/professional' && row.metadata?.kind === 'professional' && row.metadata.name === 'Dana' && row.metadata.note === 'Board packs' && row.metadata.ref === 'aideaguy', last?.body);
  check('professional: it says no automatic email is sent', /No automatic email is sent yet/.test(await page.getByTestId('pro-saved').innerText()));
  check('professional: the engine was asked once for the confirmation, and a refused save asked for none', mails.length === 1 && mails[0].email === 'dana@corp.com', JSON.stringify(mails));
  const before = posts.length;
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#pro-name').fill('Dana');
  await page.locator('#pro-email').fill('dana@corp.com');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByTestId('pro-saved').waitFor();
  check('professional: the same address sent twice is one enquiry', posts.length === before, `${posts.length - before} extra`);
  check('professional: and one confirmation request, not two', mails.length === 1, `${mails.length}`);
  // Only when the engine says the email really went out does the page say so.
  mailMode = 'sent';
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#pro-name').fill('Lee');
  await page.locator('#pro-email').fill('lee@corp.com');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByTestId('pro-mailed').waitFor();
  check('professional: with mail switched on it says a confirmation was sent', (await page.getByTestId('pro-not-mailed').count()) === 0);
  check('professional: fits 375 px', await noSideScroll());

  check('no runtime errors across the whole walk', errs.length === 0, errs.slice(0, 3).join('; '));
} catch (e) {
  check('walk aborted', false, e.message.split('\n')[0]);
} finally {
  await browser.close(); killApp();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length === 0 ? 0 : 1);
