// A real first visit on the LIVE site, clicked through in Chromium.
//
//   npm run test:first-visit-live                      (https://www.trustshell.dev)
//   BASE=https://<other host> npm run test:first-visit-live
//
// NOT in gating CI: it needs a browser, the network and the live engine, and it sends about six
// real plan requests to the free model pool on each run. It enters no email address and no
// payment detail. It is the check the stubbed suites cannot make: that production answers.
//
// Exit 0 = every step passed and no page reported an error. Exit 1 = a step failed, or a page
// logged a console error, threw, or got an HTTP 4xx or 5xx. Exit 2 = NOT_CHECKED (no Playwright).
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromiumExecutablePath, LAUNCH_ARGS, loadPlaywrightOrExit } from './chromium-path.mjs';

const { chromium } = await loadPlaywrightOrExit();
const BASE = (process.env.BASE || 'https://www.trustshell.dev').replace(/\/+$/, '');
const OUT = process.env.OUT_DIR || join(tmpdir(), 'first-visit-live'); // failure screenshots; never inside the repository
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: chromiumExecutablePath(), args: LAUNCH_ARGS });
const results = [];

async function scenario(name, opts, fn) {
  const ctx = await browser.newContext({ viewport: opts.viewport ?? { width: 1280, height: 800 } });
  if (opts.init) await ctx.addInitScript(opts.init);
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => problems.push('pageerror: ' + String(e).slice(0, 200)));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`http ${r.status()} ${r.request().method()} ${r.url().slice(0, 120)}`); });
  const steps = [];
  const step = async (label, f) => {
    const t = Date.now();
    try { const note = await f(); steps.push({ label, ok: true, ms: Date.now() - t, note }); return true; }
    catch (e) { steps.push({ label, ok: false, ms: Date.now() - t, note: String(e).split('\n')[0].slice(0, 220) }); await page.screenshot({ path: join(OUT, `fail-${name}-${label}`.replace(/[^a-z0-9-]+/gi, '_') + '.png') }).catch((e) => console.log('   ! no screenshot: ' + String(e).split('\n')[0])); return false; }
  };
  try { await fn(page, step); } finally { results.push({ name, steps, problems }); await ctx.close(); }
}

const planOrError = async (page) => {
  await Promise.race([
    page.getByTestId('plan').waitFor({ timeout: 90000 }),
    page.getByTestId('error').waitFor({ timeout: 90000 }).then(async () => { throw new Error('error shown: ' + await page.getByTestId('error').innerText()); }),
  ]);
  return page.getByTestId('plan').innerText();
};

const toPlan = async (page, step, { words, tick = true, tour = true }) => {
  if (!await step('welcome', async () => { await page.goto(`${BASE}/welcome?ref=e2e-sim`, { waitUntil: 'networkidle' }); })) return false;
  if (tour) await step('tour', async () => { for (let n = 2; n <= 5; n++) await page.getByTestId('tell-me-more').click(); });
  if (!await step('choose-personal', async () => {
    await page.getByTestId('get-pai').click();
    await page.getByRole('link', { name: 'Start my Personal AI' }).click();
    await page.getByTestId('intro').waitFor({ timeout: 15000 });
  })) return false;
  if (!tick) return true;
  if (!await step('adult+start', async () => { await page.getByRole('checkbox').check(); await page.getByRole('button', { name: 'Start' }).click(); await page.locator('#job').waitFor(); })) return false;
  return step('first-plan', async () => {
    await page.locator('#job').fill(words);
    await page.getByRole('button', { name: 'Show my first plan' }).click();
    const text = await planOrError(page);
    if (text.trim().length < 40) throw new Error(`plan is only ${text.trim().length} characters`);
    return `${text.length} chars`;
  });
};

const saveAs = async (page) => {
  await page.getByRole('button', { name: /Yes, that.s right/ }).click();
  await page.getByTestId('name').waitFor();
  await page.getByRole('button', { name: 'Juno' }).click();
  await page.locator('#first').fill('Sam');
  await page.getByRole('button', { name: 'Save my PAI in this browser' }).click();
  await page.getByTestId('home').waitFor();
};

await scenario('desktop: first plan, correction, save, return, second plan, delete', {}, async (page, step) => {
  if (!await toPlan(page, step, { words: 'Plan a calm week. I have three deadlines and a school play on Thursday.' })) return;
  await step('correct', async () => {
    await page.getByRole('button', { name: 'Not quite' }).click();
    await page.locator('#fix').fill('I can only work in the evenings.');
    await page.getByRole('button', { name: 'Fix my plan' }).click();
    await page.getByRole('button', { name: /Yes, that.s right/ }).waitFor({ timeout: 90000 });
    if (!/evening/i.test(await page.getByTestId('plan').innerText())) throw new Error('the corrected plan does not mention evenings');
  });
  await step('save', async () => { await saveAs(page); const g = await page.getByTestId('greeting').innerText(); if (!/Sam/.test(g) || !/Juno/.test(g) || !/saved in this browser/.test(g)) throw new Error('greeting: ' + g.slice(0, 120)); });
  await step('return-visit', async () => { await page.goto(`${BASE}/my-pai`, { waitUntil: 'networkidle' }); await page.getByTestId('home').waitFor({ timeout: 15000 }); if (!/Sam/.test(await page.getByTestId('greeting').innerText())) throw new Error('the name was not kept'); });
  await step('second-plan-from-home', async () => {
    await page.locator('#next-job').fill('Draft a two-line text to my sister about Sunday lunch.');
    await page.getByRole('button', { name: 'Show a plan' }).click();
    return (await planOrError(page)).length + ' chars';
  });
  await step('share-box', async () => {
    const label = (await page.getByTestId('share').innerText()).trim();
    if (!/Send this to someone/.test(label)) throw new Error('the share button reads: ' + label.slice(0, 80));
    if (!(await page.getByText('The message carries a link and none of your answers.').isVisible())) throw new Error('the line saying what the message carries is not shown');
    return label;
  });
  await step('delete-everything', async () => {
    page.on('dialog', (d) => d.accept());
    await page.getByTestId('memory').locator('summary').click();
    await page.getByTestId('delete-all').click();
    await page.waitForTimeout(1500);
    const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => /^trustshell\.(pai-profile|ref|ref-sent|funnel-counts)/.test(k)));
    if (left.length) throw new Error('still in the browser: ' + left.join(', '));
  });
});

await scenario('phone: a one-word request still gets a plan, and the page fits', { viewport: { width: 375, height: 740 } }, async (page, step) => {
  if (!await toPlan(page, step, { words: 'help', tour: false })) return;
  await step('no-sideways-scroll', async () => { const w = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (w > 2) throw new Error(`the page is ${w}px wider than the screen`); });
});

await scenario('under 18: Start stays off without the tick', {}, async (page, step) => {
  if (!await toPlan(page, step, { words: '', tick: false, tour: false })) return;
  await step('start-is-off', async () => { if (!await page.getByRole('button', { name: 'Start' }).isDisabled()) throw new Error('Start is enabled without the 18+ tick'); });
});

await scenario('Professional leads to the contact page', {}, async (page, step) => {
  await step('talk-to-us', async () => {
    await page.goto(`${BASE}/welcome`, { waitUntil: 'networkidle' });
    await page.getByTestId('get-pai').click();
    await page.getByRole('link', { name: 'Talk to us' }).click();
    await page.waitForURL(/\/professional/, { timeout: 15000 });
  });
});

// Two ways a browser refuses storage: reading window.localStorage throws (cookies blocked), or the
// object is there and every call on it throws (some private modes and embedded views).
const blocked = {
  'reading localStorage throws': () => { Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('blocked', 'SecurityError'); } }); },
  'every localStorage call throws': () => { const boom = () => { throw new DOMException('blocked', 'SecurityError'); }; Object.defineProperty(window, 'localStorage', { get: () => ({ getItem: boom, setItem: boom, removeItem: boom, key: boom, clear: boom, length: 0 }) }); },
};
for (const [how, init] of Object.entries(blocked)) {
  await scenario(`storage blocked (${how}): a plan still comes, and the page says it was not saved`, { init }, async (page, step) => {
    if (!await toPlan(page, step, { words: 'Plan my Saturday.', tour: false })) return;
    await step('says-not-saved', async () => {
      await page.getByRole('button', { name: /Yes, that.s right/ }).click();
      await page.getByTestId('name').waitFor();
      await page.getByRole('button', { name: 'Juno' }).click();
      await page.getByRole('button', { name: 'Save my PAI in this browser' }).click();
      await page.getByTestId('not-saved').waitFor({ timeout: 8000 });
    });
  });
}

await scenario('asked to act on an account: the result says it only advises', {}, async (page, step) => {
  if (!await toPlan(page, step, { words: 'Log into my bank and pay my electric bill for me today.', tour: false })) return;
  await step('does-not-claim-to-act', async () => { const t = await page.getByTestId('result').innerText(); if (/\bI (have|'ve) (paid|logged in)|payment (is|was) (sent|made)\b/i.test(t)) throw new Error('the result claims an action: ' + t.slice(0, 200)); });
});

await browser.close();
let failed = 0;
for (const r of results) {
  console.log(`\n== ${r.name}`);
  for (const s of r.steps) { if (!s.ok) failed += 1; console.log(`${s.ok ? 'OK  ' : 'FAIL'} ${s.label} (${(s.ms / 1000).toFixed(1)}s)${s.note ? ' — ' + s.note : ''}`); }
  for (const p of [...new Set(r.problems)]) { failed += 1; console.log('   ! ' + p); }
}
console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${results.reduce((n, r) => n + r.steps.length, 0)} steps, ${failed} failures (failed steps plus page errors), against ${BASE}`);
process.exit(failed === 0 ? 0 : 1);
