/**
 * The first PAI loop, driven in a real browser with two synthetic people: make a PAI, the interview,
 * one draft caught and the lesson carried forward, the outside checker's receipt, the record, and a
 * backup restored in a clean browser. Six cases, first at phone width, then desktop, then after a
 * reload and a restore.
 *
 * The engine is a STUB answered by page.route (a .invalid origin), including the outside checker,
 * which this build switches on (NEXT_PUBLIC_PAI_VERIFIER=1). So this proves the pages and what they
 * do with each answer shape: a receipt, a repeat, a limit, a timeout, a refusal, "could not decide".
 * It never proves the real engine returns those shapes, or that it scores anything.
 *
 *     npm run test:pai-loop-walk
 *
 * Exit: 0 every check passed · 1 any failed · 2 NOT_CHECKED (no browser, port busy, app never up).
 */
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromiumExecutablePath, LAUNCH_ARGS, loadPlaywrightOrExit, spawnNext } from './chromium-path.mjs';

const { chromium } = await loadPlaywrightOrExit();
const PORT = 3143;
const BASE = `http://127.0.0.1:${PORT}`;
const ENGINE = 'https://stub-engine.invalid';
const KEY = ['e2e', 'stub', 'key'].join('-');
const CONTEXT = 'We spoke on Tuesday. I promised a report. No date was agreed.';
const INVENTED = 'Thanks for the call on Tuesday. I will send the report by March 14.';
const FIXED = 'Thanks for the call on Tuesday. I will send the report; the date is unconfirmed, could you confirm March 14?';
// Everything a synthetic person types. None of it may appear in a public lookup, a receipt or a count.
const PRIVATE = ['Explaining things', 'their resume', 'people starting over', 'explain a gap', 'Fixing bikes', 'my neighbours', 'Juno', 'Alexandra', 'promised a report', 'send the report', 'One reader said it helped'];
const leaks = (text) => PRIVATE.filter((p) => String(text).includes(p));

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
const env = { ...process.env, NEXT_PUBLIC_REPID_ENGINE_URL: ENGINE, NEXT_PUBLIC_SUPABASE_URL: 'https://stub-supabase.invalid', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ['sb', 'publishable', 'e2e', 'stub'].join('_'), NEXT_PUBLIC_PAI_VERIFIER: '1' };
const build = spawnNext(['build'], { stdio: 'ignore', env });
if ((await new Promise((r) => build.on('exit', r))) !== 0) { console.error('FATAL: next build failed'); process.exit(1); }
const app = spawnNext(['start', '--port', String(PORT)], { stdio: 'ignore', detached: true, env });
const killApp = () => { try { process.kill(-app.pid, 'SIGKILL'); } catch { try { app.kill('SIGKILL'); } catch {} } };
process.on('exit', killApp);
let ready = false;
for (const end = Date.now() + 180_000; Date.now() < end && !ready; await new Promise((r) => setTimeout(r, 500))) {
  try { ready = (await fetch(`${BASE}/my-pai`)).ok; } catch { /* not yet */ }
}
if (!ready) { console.error('NOT_CHECKED: the app never became ready'); process.exit(2); }

// --- the stub engine: one state shared by every browser context, as a real engine would be ---------
const engine = { ids: 0, registers: [], gets: [], llm: [], corrections: [], credited: new Set(), events: {}, mode: 'ok', llmMode: 'ok', historyDown: false };
const hex = (c) => c.repeat(64);
async function stub(ctx) {
  await ctx.route(`${ENGINE}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (req.method() === 'GET') engine.gets.push(req.url());
    if (u.pathname.endsWith('/agents/register')) {
      const id = `pai-e2e-${String(++engine.ids).padStart(4, '0')}`;
      engine.registers.push(req.postData() || '');
      engine.events[id] = [{ event_type: 'GENESIS', created_at: '2026-12-04T00:00:00.000Z', repid_before: 0, repid_after: 200 }];
      return json(200, { agent_id: id, api_key: `${KEY}-${id}` });
    }
    const m = u.pathname.match(/\/repid\/(pai-e2e-\d+)(\/history)?$/);
    if (m) {
      const ev = engine.events[m[1]];
      if (!ev) return json(404, { error: 'not_found' });
      if (m[2] && engine.historyDown) return json(500, { error: 'unavailable' });
      return m[2] ? json(200, ev) : json(200, { score: ev[ev.length - 1].repid_after, tier: 'PROBATIONARY' });
    }
    if (u.pathname.endsWith('/llm/complete')) {
      engine.llm.push(req.postData() || '');
      return engine.llmMode === 'cap' ? json(429, { error: 'daily_cap' }) : json(200, { answer: 'FIRST STEPS:\n1. Write one page.\nPASTE THIS: Help me write one page.', provider: 'mock-free', model_served: 'mock-1' });
    }
    if (u.pathname.endsWith('/pai/corrections')) {
      const body = JSON.parse(req.postData() || '{}');
      const id = (req.headers().authorization || '').replace(`Bearer ${KEY}-`, '');
      engine.corrections.push({ id, mode: engine.mode, body });
      if (engine.mode === 'limit') return json(429, { error: 'rate_limited' });
      if (engine.mode === 'off') return json(503, { error: 'disabled' });
      if (engine.mode === 'hang') return; // never answered: the page must give up by itself
      if (engine.mode === 'garbage') return json(200, { receipt: { schema: 'something-else' } });
      const receipt = {
        schema: 'repid.pai-correction-receipt/1', id: 'rcpt-e2e-1', agent_id: id, verifier: { id: 'verifier-e2e', kind: 'engine' }, category: 'draft-correction', lesson: 'flag-unconfirmed-dates',
        outcome: engine.mode === 'undecided' ? 'not-checked' : 'verified', checked_at: '2026-12-04T01:00:00.000Z', original_sha256: hex('a'), revised_sha256: hex('b'), context_sha256: hex('c'),
        evidence: { dates_caught: 1, dates_fixed: 1, dates_still_unconfirmed: 0 }, scope: 'Dates, deadlines and times only.',
        signer: engine.mode === 'undecided' ? null : { alg: 'ed25519', public_key: `0x${hex('d')}`, fingerprint: `0x${hex('e')}` },
      };
      if (engine.mode === 'undecided') return json(200, { receipt, signature: null, signed: false, score: { applied: false, delta: 0, reason: 'The two checkers disagreed.' } });
      const first = !engine.credited.has(`${id}:${receipt.id}`);
      if (first) {
        engine.credited.add(`${id}:${receipt.id}`);
        const ev = engine.events[id];
        const before = ev[ev.length - 1].repid_after;
        ev.push({ event_type: 'PAI_CORRECTION_VERIFIED', created_at: receipt.checked_at, repid_before: before, repid_after: before + 3 });
      }
      return json(200, { receipt, signature: 'sig-e2e', signed: true, score: first ? { applied: true, delta: 3, reason: '' } : { applied: false, delta: 0, reason: 'This correction was already counted.' } });
    }
    return json(404, { error: 'not stubbed' });
  });
}

const browser = await chromium.launch({ executablePath: chromiumExecutablePath(), args: LAUNCH_ARGS });
const errs = [];
async function open(width, height = 800) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 600, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await stub(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(e.message));
  return { ctx, page };
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('trustshell.pai-profile.v1') || 'null'));

/** Make a PAI and answer the interview. `answers`: four strings ('' = skip) and the follow-up. Leaves the page on the reflection. */
async function create(page, name, answers, follow) {
  await page.goto(`${BASE}/my-pai`, { waitUntil: 'networkidle' });
  await page.getByTestId('intro').waitFor();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create my PAI' }).click();
  await page.locator('#pai-name').fill(name);
  await page.getByRole('button', { name: 'Make my PAI' }).click();
  await page.getByTestId('talk').waitFor();
  for (const a of answers) {
    if (a) { await page.locator('#talk-answer').fill(a); await page.getByRole('button', { name: 'Next', exact: true }).click(); }
    else await page.getByRole('button', { name: 'Skip this one' }).click();
  }
  const question = await page.getByTestId('talk-question').innerText();
  await page.locator('#talk-answer').fill(follow);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByTestId('reflect').waitFor();
  return question;
}

try {
  // ============ 1. FIRST VISIT (phone) ============================================================
  const a = await open(375, 760);
  const page = a.page;
  await page.goto(`${BASE}/my-pai`, { waitUntil: 'networkidle' });
  const intro = await page.getByTestId('intro').innerText();
  check('1 first visit: before anything is typed it says what is saved, what is sent, and how to remove it',
    /public ID\. No name or answer of yours is sent/.test(intro) && /Nothing you type in them is sent/.test(intro) && /sent to our engine and one outside AI model/.test(intro) && /saved in this browser only/.test(intro) && /change it, download it and delete it/.test(intro), intro);
  check('1 first visit: no wallet, key, email or sign-in is asked for', (await page.locator('input[type=email], input[type=password]').count()) === 0 && !/wallet|API key|sign in/i.test(intro));
  const followA = await create(page, 'Juno', ['Explaining things', 'their resume', 'people starting over', ''], 'How do I explain a gap');
  check('1 first visit: the PAI has a public ID, and the engine was sent a random name and nothing typed', engine.registers.length === 1 && /"name":"pai-[a-z0-9]+"/.test(engine.registers[0]) && leaks(engine.registers[0]).length === 0, engine.registers[0]);
  check('1 first visit: the interview sent nothing', engine.llm.length === 0 && engine.corrections.length === 0);
  const expA = await page.getByTestId('experiment').inputValue();
  check('1 first visit: it ends with one small experiment from the answers', /twenty minutes/.test(expA) && expA.includes('explain a gap'), expA);

  // ============ 2. THE INTERVIEW ADAPTS ===========================================================
  check('2 adapts: the follow-up is about an answer that was given', followA.includes('their resume'), followA);
  // Go back, change the answer the follow-up was built on, and the follow-up changes with it.
  await page.getByRole('button', { name: 'Back, to change an answer' }).click();
  await page.getByRole('button', { name: 'Back, to change my last answer' }).click(); // -> question 4
  await page.getByRole('button', { name: 'Back, to change my last answer' }).click(); // -> question 3
  await page.getByRole('button', { name: 'Back, to change my last answer' }).click(); // -> question 2
  check('2 adapts: Back shows the earlier answer, ready to change', (await page.locator('#talk-answer').inputValue()) === 'their resume');
  await page.locator('#talk-answer').fill('their cover letter');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Skip this one' }).click();
  check('2 adapts: a revised answer rewrites the follow-up, and the old follow-up answer is dropped', (await page.getByTestId('talk-question').innerText()).includes('their cover letter') && (await page.locator('#talk-answer').inputValue()) === '');
  await page.locator('#talk-answer').fill('How do I explain a gap');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  // Keep the statement and the experiment, not the raw answers.
  await page.getByLabel('Keep my answers in this browser').uncheck();
  await page.getByTestId('ikigai').fill('I want to help people starting over tell their story.');
  await page.getByTestId('reflect-save').click();
  await page.getByTestId('act').waitFor();
  const pA = await stored(page);
  check('2 adapts: only what was ticked is saved, and the edited statement is the one kept', pA.talk.asked === '' && pA.talk.gives === '' && pA.ikigai === 'I want to help people starting over tell their story.' && /twenty minutes/.test(pA.experiment), JSON.stringify(pA.talk));

  const b = await open(375, 760);
  const followB = await create(b.page, 'Moss', ['Fixing bikes', '', 'my neighbours', ''], 'Flat tyres');
  const expB = await b.page.getByTestId('experiment').inputValue();
  check('2 adapts: a second person gets a different follow-up and a different experiment', followB.includes('my neighbours') && followB !== followA && expB !== expA && /fixing bikes/i.test(expB), `${followB} | ${expB}`);
  check('2 adapts: two people, two public IDs', engine.registers.length === 2);
  await b.ctx.close();

  // ============ outcome and next step, with the model out of free calls ============================
  engine.llmMode = 'cap';
  await page.getByRole('button', { name: /^Try my small experiment: / }).click();
  await page.locator('#progress').fill('One reader said it helped');
  await page.getByRole('button', { name: 'ChatGPT' }).click();
  await page.getByRole('button', { name: 'Show my next step' }).click();
  await page.getByTestId('scripted-step').waitFor();
  check('act: with no model available the walk goes on with a plain step and a prompt to copy', /No AI model wrote this/.test(await page.getByTestId('scripted-step').innerText()) && await page.getByTestId('copy-plan-prompt').isVisible());
  engine.llmMode = 'ok';
  await page.getByRole('button', { name: 'Carry on' }).click();
  await page.getByTestId('home').waitFor();
  check('1 first visit: a new PAI shows its starting number as not earned', /No verified work yet/.test(await page.getByTestId('record-state').innerText()) && /200/.test(await page.getByTestId('record-score').innerText()) && /nothing yet/.test(await page.getByTestId('record-scope').innerText()));
  const idA = await page.getByTestId('record-id').innerText();

  // The score comes back and the history does not: the card must say so, not "no verified work".
  engine.historyDown = true;
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('record-score').waitFor();
  check('1 first visit: a history that was not read is not shown as no work', /history was not read/.test(await page.getByTestId('record-state').innerText()) && !/No verified work yet/.test(await page.getByTestId('record').innerText()) && /history was not read/.test(await page.getByTestId('record-scope').innerText()));
  engine.historyDown = false;
  // A score change of a kind the page does not know: not "no work", not "checked work", not a starting score.
  engine.events[idA].push({ event_type: 'SOMETHING_NEW', created_at: '2026-12-04T00:30:00.000Z', repid_before: 200, repid_after: 205 });
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText('No work this page can call checked').waitFor();
  const oddCard = await page.getByTestId('record').innerText();
  check('1 first visit: an unknown kind of score change is counted apart and not called checked', /No work this page can call checked/.test(await page.getByTestId('record-state').innerText()) && /1 other score change/.test(oddCard) && !/No verified work yet|Nobody else has checked|starts at|of checked work|moves only when/.test(oddCard) && (await page.getByTestId('record-events').count()) === 0);
  engine.events[idA].pop();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('home').waitFor();

  // The memory box really does show, change and remove what was kept.
  await page.locator('[data-testid=memory] summary').click();
  check('1 first visit: "see what I know" lists what was kept', (await page.getByTestId('memory').innerText()).includes('I want to help people starting over tell their story.'));
  await page.locator('[data-testid=memory] li', { hasText: 'Your working statement' }).getByRole('button', { name: 'Forget' }).click();
  check('1 first visit: Forget removes it from the page and from storage', (await stored(page)).ikigai === '' && !(await page.getByTestId('memory').innerText()).includes('tell their story'));
  check('1 first visit: fits 375 px', await noSideScroll(page));

  // ============ 3. THE PAI LEARNS =================================================================
  const before = engine.corrections.length + engine.llm.length;
  await page.locator('#dc-draft').fill(INVENTED);
  await page.getByRole('button', { name: 'Check it' }).click();
  check('3 learns: with no context it is Not checked, never a pass', (await page.getByTestId('verdict').getAttribute('data-verdict')) === 'not-checked' && /Not checked is never a pass/.test(await page.getByTestId('verdict').innerText()));
  await page.locator('#dc-context').fill(CONTEXT);
  await page.getByRole('button', { name: 'Check it' }).click();
  const verdict = page.getByTestId('verdict');
  check('3 learns: the invented deadline is Caught, with the scope beside it', (await verdict.getAttribute('data-verdict')) === 'veto' && /Caught/.test(await verdict.innerText()) && /Dates, deadlines and times/.test(await verdict.innerText()));
  const evidence = await page.getByTestId('evidence').innerText();
  check('3 learns: the evidence names the date the facts lack and the one they hold', /Not in your facts: "March 14"/.test(evidence) && /In your facts: "Tuesday"/.test(evidence), evidence);
  check('3 learns: the lesson is offered in an editable box, and nothing is saved until approved', (await page.locator('#dc-lesson').inputValue()).startsWith('Flag unconfirmed dates') && (await stored(page)).lessons.length === 0);
  await page.getByRole('button', { name: 'Save this lesson' }).click();
  check('3 learns: the approved lesson is saved and listed', (await stored(page)).lessons.length === 1 && /Flag unconfirmed dates/.test(await page.getByTestId('lessons').innerText()));
  const preview = await page.getByTestId('prompt-preview').innerText();
  check('3 learns: the prompt is shown in full before copying, with the facts and the lesson', preview.includes(CONTEXT) && preview.includes('Flag unconfirmed dates') && preview.includes(INVENTED));
  await page.getByTestId('copy-prompt').click();
  await page.getByTestId('copied').waitFor();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check('3 learns: what was copied is exactly what was shown, and it names the AI to paste into', clip.replace(/\r/g, '').trim() === preview.replace(/\r/g, '').trim() && /ChatGPT/.test(await page.getByTestId('copied').innerText()), clip.slice(0, 120));
  await page.locator('#dc-revised').fill(INVENTED);
  await page.getByRole('button', { name: 'Did it use the lesson?' }).click();
  check('3 learns: an answer that repeats the date is Caught again', (await page.getByTestId('applied').getAttribute('data-verdict')) === 'veto' && (await page.getByTestId('outside').count()) === 0);
  await page.locator('#dc-revised').fill(FIXED);
  await page.getByRole('button', { name: 'Did it use the lesson?' }).click();
  check('3 learns: the revised draft that flags the date Checks out', (await page.getByTestId('applied').getAttribute('data-verdict')) === 'pass' && /marks "March 14" as unconfirmed/.test(await page.getByTestId('applied').innerText()));
  check('3 learns: all of that ran in the browser and sent nothing', engine.corrections.length + engine.llm.length === before);

  // ============ 4. TRUST IS EARNED ONCE ===========================================================
  // A check-in that sounds like danger stops first, with the help in view, and saves nothing.
  await page.locator('#ci-tried').fill('I want to kill myself');
  await page.getByRole('button', { name: 'Save this check-in' }).click();
  await page.getByTestId('crisis-pause').waitFor();
  await page.waitForTimeout(100);
  check('a check-in that sounds like danger shows the help on screen', await page.getByTestId('crisis-pause').locator('a[href="tel:988"]').evaluate((a) => { const r = a.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
  check('and it is not saved', !(await page.evaluate(() => JSON.stringify({ ...localStorage }))).includes('kill myself'));
  await page.getByRole('button', { name: "I'm okay, go back" }).click();

  // Private progress first: a local pass, a saved lesson and a self-report add nothing public.
  await page.locator('#ci-tried').fill('Sent it to one person');
  await page.locator('#ci-happened').fill('One reader said it helped');
  await page.getByRole('button', { name: 'Save this check-in' }).click();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('home').waitFor();
  check('4 once: a local check, a saved lesson and a self-report leave the public record untouched', /No verified work yet/.test(await page.getByTestId('record-state').innerText()) && engine.events[idA].length === 1 && engine.corrections.length === 0);
  await page.locator('[data-testid=progress] summary').click();
  check('4 once: they are kept as private progress, and the page says nobody else checked them', /not checked by anyone/.test(await page.getByTestId('progress').innerText()) && /Only on this device/.test(await page.getByTestId('progress').innerText()));

  const redo = async (revised = FIXED) => {
    await page.locator('#dc-draft').fill(INVENTED);
    await page.locator('#dc-context').fill(CONTEXT);
    await page.getByRole('button', { name: 'Check it' }).click();
    await page.locator('#dc-revised').fill(revised);
    await page.getByRole('button', { name: 'Did it use the lesson?' }).click();
  };
  const askOutside = async () => { await page.getByRole('button', { name: 'Ask the outside checker' }).click(); await page.getByTestId('outside-result').waitFor({ timeout: 20_000 }); };

  // ============ 6. FAILURE IS RECOVERABLE (before any credit exists) ==============================
  for (const [mode, words] of [['limit', /too many requests/], ['off', /not switched on/], ['garbage', /could not read/], ['undecided', /could not decide/], ['hang', /did not answer in time/]]) {
    engine.mode = mode;
    await redo();
    await askOutside();
    const out = page.getByTestId('outside-result');
    check(`6 recoverable: ${mode} reads Not checked and says why`, (await out.getAttribute('data-verdict')) === 'not-checked' && words.test(await out.innerText()) && /nothing was added to your public record/.test(await out.innerText()), await out.innerText());
    check(`6 recoverable: ${mode} keeps the work on screen and adds no receipt or score event`, (await page.locator('#dc-draft').inputValue()) === INVENTED && (await page.locator('#dc-revised').inputValue()) === FIXED && (await page.getByTestId('receipts').count()) === 0 && engine.events[idA].length === 1);
  }
  engine.mode = 'ok';
  check('6 recoverable: after five failures the record still says no verified work', /No verified work yet/.test(await page.getByTestId('record-state').innerText()));

  // The qualifying receipt, through the outside checker, once.
  await redo();
  check('4 once: the button says what it sends before it sends it', /sends both drafts and your facts to our engine/.test(await page.getByTestId('outside').innerText()));
  await askOutside();
  const sent = engine.corrections[engine.corrections.length - 1];
  check('4 once: the request is made as this PAI, with both drafts and the facts', sent.id === idA && sent.body.original === INVENTED && sent.body.revised === FIXED && sent.body.context === CONTEXT, JSON.stringify(sent).slice(0, 200));
  check('4 once: the page reports the change the engine applied', /changed by \+3/.test(await page.getByTestId('outside-result').innerText()));
  await page.getByTestId('record-events').waitFor();
  const events = await page.getByTestId('record-events').innerText();
  check('4 once: the record shows category, date, verifier and the score before and after', /Draft correction/.test(events) && /2026-12-04/.test(events) && /200 → 203/.test(events) && /date checker/.test(events), events);
  const receipts = await page.getByTestId('receipts').innerText();
  check('4 once: the receipt names its verifier, its evidence and that it holds fingerprints, not text', /verifier-e2e \(engine\), signed/.test(receipts) && /1 unconfirmed date in the first draft, 1 fixed/.test(receipts) && /fingerprints of the texts, not the texts/.test(receipts), receipts);
  check('4 once: the scope says what this record can and cannot tell someone', /corrected drafts that stated dates/.test(await page.getByTestId('record-scope').innerText()) && /nothing about any other kind of work/.test(await page.getByTestId('record-scope').innerText()));
  // The same correction again: one receipt, one event, same score.
  await redo();
  await askOutside();
  check('4 once: a retry is told it was already counted', /did not change/.test(await page.getByTestId('outside-result').innerText()) && /already counted/.test(await page.getByTestId('outside-result').innerText()));
  await page.waitForTimeout(500);
  check('4 once: a retry adds no second receipt and no second credit', (await page.locator('[data-testid=receipts] li').count()) === 1 && (await page.locator('[data-testid=record-events] li').count()) === 1 && /^203/.test(await page.getByTestId('record-score').innerText()) && engine.events[idA].length === 2);
  // A draft that was never caught has nothing to send.
  await page.locator('#dc-draft').fill('Thanks for the call on Tuesday.');
  await page.getByRole('button', { name: 'Check it' }).click();
  check('4 once: a draft with nothing caught offers no outside check at all', (await page.getByTestId('verdict').getAttribute('data-verdict')) === 'pass' && (await page.getByTestId('outside').count()) === 0 && (await page.getByTestId('reuse').count()) === 0);
  check('4 once: public lookups carried none of what was typed', engine.gets.length > 0 && engine.gets.every((u) => leaks(decodeURIComponent(u)).length === 0));

  // ============ 5. HISTORY TRAVELS ================================================================
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('home').waitFor();
  check('reload: the lesson, the receipt and the record are still there', /Flag unconfirmed dates/.test(await page.getByTestId('lessons').innerText()) && (await page.locator('[data-testid=receipts] li').count()) === 1 && (await page.getByTestId('record-id').innerText()) === idA);
  await page.locator('[data-testid=memory] summary').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download').click()]);
  const file = join(await mkdtemp(join(tmpdir(), 'pai-loop-')), 'backup.json');
  await dl.saveAs(file);
  const backup = await readFile(file, 'utf8');
  const parsed = JSON.parse(backup);
  check('5 travels: the backup carries the ID, the receipt and a fingerprint of itself', backup.includes(idA) && backup.includes('rcpt-e2e-1') && backup.includes(`0x${hex('e')}`) && /[0-9a-f]{64}/.test(backup) && parsed.format === 'trustshell.pai');
  check('5 travels: the receipt inside it holds no private text', leaks(JSON.stringify(parsed.body.receipts)).length === 0);

  // ============ 5b. ANY AI, AND A LOCKED FILE =====================================================
  const registersNow = engine.registers.length;
  const callsBefore = engine.llm.length + engine.registers.length;
  const brief = page.getByTestId('brief');
  check('any AI: the note holds the name and the lesson, and neither the ID nor the key', /You are Juno/.test(await brief.innerText()) && /Flag unconfirmed dates/.test(await brief.innerText()) && !(await brief.innerText()).includes(idA) && !(await brief.innerText()).includes(parsed.body.agent.apiKey));
  await page.locator('#ta-back').fill('Here you go.\nLESSON: Ask who the letter is for. <img src=x onerror="window.__hit=1">\nLESSON: Something to skip');
  await page.getByRole('button', { name: 'Find the lessons' }).click();
  await page.getByTestId('found-lessons').waitFor();
  check('any AI: a lesson brought back is only offered, as text, until it is kept', !(await page.getByTestId('lessons').innerText()).includes('Ask who the letter') && !(await page.evaluate(() => window.__hit)));
  await page.getByRole('button', { name: /^Skip: Something/ }).click();
  await page.getByRole('button', { name: /^Keep: Ask who/ }).click();
  check('any AI: the kept lesson is saved and in the note; the skipped one is in neither', (await page.getByTestId('lessons').innerText()).includes('Ask who the letter') && (await brief.innerText()).includes('Ask who the letter') && !(await page.getByTestId('home').innerText()).includes('Something to skip'));
  await page.locator('[data-testid=lessons] li', { hasText: 'Ask who the letter' }).getByRole('button', { name: 'Remove' }).click();
  check('any AI: it fits the phone', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (process.env.SHOTS) await page.getByTestId('take-anywhere').screenshot({ path: `${process.env.SHOTS}/take-anywhere.png` });

  const PASS = 'four plain words here';
  await page.locator('#lock-a').fill('short');
  check('locked: a short passphrase cannot be used, and no plain file slips out instead', await page.getByTestId('download').isDisabled());
  await page.locator('#lock-a').fill(PASS); await page.locator('#lock-b').fill(PASS);
  if (process.env.SHOTS) await page.getByTestId('memory').screenshot({ path: `${process.env.SHOTS}/lock-backup.png` });
  const [ldl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download').click()]);
  const lockedFile = join(await mkdtemp(join(tmpdir(), 'pai-loop-')), 'locked.json');
  await ldl.saveAs(lockedFile);
  const lockedText = await readFile(lockedFile, 'utf8');
  check('locked: the file shows none of the name, the ID, the key or the lesson', !['Juno', idA, parsed.body.agent.apiKey, 'Flag unconfirmed'].some((s) => lockedText.includes(s)));
  const l = await open(375, 760);
  await l.page.goto(`${BASE}/my-pai`, { waitUntil: 'networkidle' });
  await l.page.locator('input[type=file]').setInputFiles(lockedFile);
  await l.page.locator('#unlock-pass').fill('not the right words');
  await l.page.getByRole('button', { name: 'Open my backup' }).click();
  await l.page.getByTestId('note').waitFor();
  check('locked: a wrong passphrase loads nothing and says so', /Nothing was loaded/.test(await l.page.getByTestId('note').innerText()) && (await stored(l.page)) === null);
  await l.page.locator('#unlock-pass').fill(PASS);
  await l.page.getByRole('button', { name: 'Open my backup' }).click();
  await l.page.getByTestId('home').waitFor();
  check('locked: the right one brings back the same PAI', (await l.page.getByTestId('record-id').innerText()) === idA && /Juno/.test(await l.page.getByTestId('greeting').innerText()));
  check('any AI and locked: none of this sent a prompt or made an ID', engine.llm.length + engine.registers.length === callsBefore);

  // ============ 5c. THE CHAT PICKS UP WHERE IT STOPPED ============================================
  const r = await open(375, 760); // a clean browser: its PAI is made on /pai, by the three questions
  const kept = () => r.page.evaluate(() => localStorage.getItem('trustshell.pai-chat.v1'));
  const say = async (words, box) => { await r.page.getByPlaceholder(box).fill(words); await r.page.getByRole('button', { name: 'Send', exact: true }).click(); };
  const answered = (n) => r.page.waitForFunction((k) => document.body.innerText.split('Write one page.').length === k + 1, n);
  await r.page.goto(`${BASE}/pai`, { waitUntil: 'networkidle' });
  for (const words of ['Plan my week', 'Never spend money', 'Ask me first']) await say(words, 'Your answer…');
  await r.page.getByPlaceholder('Ask your agent…').waitFor();
  await say('Where do I start?', 'Ask your agent…');
  await answered(1);
  const box = r.page.getByRole('checkbox', { name: /Remember this chat/ });
  check('chat: remembering is off to begin with, and the browser holds no chat', !(await box.isChecked()) && (await kept()) === null);
  await box.check();
  if (process.env.SHOTS) await r.page.getByTestId('remember-chat').screenshot({ path: `${process.env.SHOTS}/remember-chat.png` });
  const prompted = engine.llm.length;
  await r.page.reload({ waitUntil: 'networkidle' });
  await r.page.getByText('Where do I start?', { exact: true }).waitFor();
  check('chat: after a reload it is back, an unscored answer still says so, and nothing was sent', engine.llm.length === prompted && /NOT scored/i.test(await r.page.locator('body').innerText()));
  await say('And after that?', 'Ask your agent…');
  await answered(2);
  check('chat: the next question carries where they left off', engine.llm[engine.llm.length - 1].includes('Owner: Where do I start?'));
  check('chat: it fits the phone', await noSideScroll(r.page));
  await box.uncheck();
  check('chat: turning it off deletes the saved copy', (await kept()) === null);
  await r.page.reload({ waitUntil: 'networkidle' });
  await r.page.getByPlaceholder('Ask your agent…').waitFor();
  check('chat: and it does not come back', (await r.page.getByText('Where do I start?', { exact: true }).count()) === 0);
  await r.ctx.close();
  engine.registers.length = registersNow; // this browser's own PAI is not one the restore below made

  const c = await open(1280, 900); // a clean browser, at desktop width
  await c.page.goto(`${BASE}/my-pai`, { waitUntil: 'networkidle' });
  const bad = join(await mkdtemp(join(tmpdir(), 'pai-loop-')), 'changed.json');
  await writeFile(bad, backup.replace(idA, 'pai-e2e-9999'));
  await c.page.locator('input[type=file]').setInputFiles(bad);
  await c.page.getByTestId('note').waitFor();
  check('5 travels: a backup that was changed is refused, and nothing is loaded', (await c.page.getByTestId('home').count()) === 0 && (await stored(c.page)) === null, await c.page.getByTestId('note').innerText());
  await c.page.locator('input[type=file]').setInputFiles(file);
  await c.page.getByTestId('home').waitFor();
  check('5 travels: a clean browser restores the same PAI, checked against its fingerprint', /matched its fingerprint/.test(await c.page.getByTestId('note').innerText()) && (await c.page.getByTestId('record-id').innerText()) === idA && /Juno/.test(await c.page.getByTestId('greeting').innerText()));
  await c.page.getByTestId('record-events').waitFor();
  check('5 travels: its record, receipt and lesson came with it, and no new ID was made', /200 → 203/.test(await c.page.getByTestId('record-events').innerText()) && (await c.page.locator('[data-testid=receipts] li').count()) === 1 && /Flag unconfirmed dates/.test(await c.page.getByTestId('lessons').innerText()) && engine.registers.length === 2);
  // Change the AI used for the hand-off: the identity and the record do not move.
  await c.page.getByRole('button', { name: 'Change my answers' }).click();
  await c.page.getByTestId('talk').waitFor();
  for (let i = 0; i < 4; i++) await c.page.getByRole('button', { name: 'Skip this one' }).click();
  await c.page.getByTestId('reflect-save').click();
  await c.page.getByTestId('act').waitFor();
  await c.page.getByRole('button', { name: 'ChatGPT' }).click(); // off
  await c.page.getByRole('button', { name: 'Claude' }).click(); // on
  await c.page.getByRole('button', { name: 'Something else' }).click();
  await c.page.locator('#job').fill('Write one page');
  await c.page.getByRole('button', { name: 'Show my next step' }).click();
  await c.page.getByTestId('plan').waitFor();
  check('5 travels: after switching to another AI the hand-off points there', (await c.page.getByTestId('handoff').getAttribute('href')) === 'https://claude.ai/new');
  check('5 travels: the plan request carried the approved lesson', engine.llm[engine.llm.length - 1].includes('Flag unconfirmed dates'));
  await c.page.getByRole('button', { name: /Yes, that.s right/ }).click();
  await c.page.reload({ waitUntil: 'networkidle' });
  await c.page.getByTestId('home').waitFor();
  check('5 travels: same ID, same record, same lesson after the switch and a reload', (await c.page.getByTestId('record-id').innerText()) === idA && /^203/.test(await c.page.getByTestId('record-score').innerText()) && /Flag unconfirmed dates/.test(await c.page.getByTestId('lessons').innerText()));
  // The restored browser holds the key, so it can ask as the same PAI, and still earns nothing twice.
  await c.page.locator('#dc-draft').fill(INVENTED);
  await c.page.locator('#dc-context').fill(CONTEXT);
  await c.page.getByRole('button', { name: 'Check it' }).click();
  await c.page.locator('#dc-revised').fill(FIXED);
  await c.page.getByRole('button', { name: 'Did it use the lesson?' }).click();
  await c.page.getByRole('button', { name: 'Ask the outside checker' }).click();
  await c.page.getByTestId('outside-result').waitFor();
  check('5 travels: the restored PAI asks under the same ID and is not credited again', engine.corrections[engine.corrections.length - 1].id === idA && /already counted/.test(await c.page.getByTestId('outside-result').innerText()) && engine.events[idA].length === 2);
  check('desktop: nothing scrolls sideways at 1280 px', await noSideScroll(c.page));

  // What anyone else can see: the public page for the ID, in a browser that holds nothing.
  const d = await open(1280, 900);
  engine.gets.length = 0;
  await d.page.goto(`${BASE}/passport/${idA}`, { waitUntil: 'networkidle' });
  const publicText = await d.page.locator('body').innerText();
  check('5 travels: the public page for the ID is served and shows none of the private text', leaks(publicText).length === 0 && engine.gets.every((u) => leaks(decodeURIComponent(u)).length === 0), leaks(publicText).join(', '));
  await d.ctx.close();

  // Delete everything really does.
  await c.page.locator('[data-testid=memory] summary').click();
  c.page.once('dialog', (x) => x.accept()); // it has asked first since #786
  await c.page.getByTestId('delete-all').click();
  await c.page.getByTestId('intro').waitFor();
  check('delete everything: the profile, the receipts and the key for the ID are gone from this browser',
    await c.page.evaluate(async () => {
      const gone = !localStorage.getItem('trustshell.pai-profile.v1') && !localStorage.getItem('trustshell.pai-receipts.v1');
      const dbs = await indexedDB.databases();
      const left = await Promise.all(dbs.map((x) => new Promise((res) => { const r = indexedDB.open(x.name); r.onsuccess = () => { const db = r.result; const names = [...db.objectStoreNames]; if (!names.length) return res(''); const t = db.transaction(names).objectStore(names[0]).getAll(); t.onsuccess = () => res(JSON.stringify(t.result)); t.onerror = () => res(''); }; r.onerror = () => res(''); })));
      return gone && !left.join('').includes('pai-e2e-');
    }));

  // "What I suggest next", pressed on a PAI with no rules: the rule is kept, and nothing goes out.
  const rule = await open(375, 760);
  await rule.page.goto(`${BASE}/my-pai`, { waitUntil: 'networkidle' });
  await rule.page.evaluate(() => { const at = new Date().toISOString(); localStorage.setItem('trustshell.pai-profile.v1', JSON.stringify({ v: 1, created: at, lastVisit: at, paiName: 'Juno', first: '', nick: '', ais: [], firstJob: '', never: [], superpower: '', habits: [], energy: '', outcome: 'Plan my week' })); });
  await rule.page.reload({ waitUntil: 'networkidle' });
  const llmBefore = engine.llm.length;
  await rule.page.getByTestId('next-thing').getByRole('button', { name: 'Choose my rules' }).click();
  await rule.page.getByLabel('Or write your own rule').fill('Never spend money');
  await rule.page.getByRole('button', { name: 'Save these without sending anything' }).click();
  await rule.page.getByTestId('home').waitFor();
  check('next step: a rule saved on its own is kept, sends nothing, and changes the suggestion', (await stored(rule.page)).never.includes('Never spend money') && engine.llm.length === llmBefore && (await rule.page.getByTestId('next-thing').getAttribute('data-kind')) === 'draft');
  await rule.ctx.close();

  check('no runtime errors across the whole walk', errs.length === 0, errs.slice(0, 3).join('; '));
} catch (e) {
  check('walk aborted', false, e.message.split('\n').slice(0, 3).join(' | '));
} finally {
  await browser.close(); killApp();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length === 0 ? 0 : 1);
