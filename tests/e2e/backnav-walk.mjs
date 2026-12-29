/**
 * BACK NAVIGATION: leaving the tour must cost ONE press.
 *
 * WHY THIS SUITE EXISTS. app/what-is-trustshell/page.tsx is a five-screen tour and it used to
 * advance with `history.pushState`, one entry per screen, with a header comment saying the screen
 * number lived in the address "so the browser's own Back button works and is never intercepted".
 * Measured in Chromium against a production build: advancing the whole tour then took FIVE Back
 * presses to leave the page. A visitor who reads to the end and reaches for Back to return where
 * they came from instead walked the tour again, one screen at a time -- on the page that is a
 * stranger's first impression. The browser's own control was the trap, not the escape.
 *
 * It is `replaceState` now, and `back()` is the visible step-back that replaces what the browser
 * button used to do. Both halves are pinned here, because either alone is a regression: restore
 * pushState and Back traps again; drop the control and there is no way back a screen at all.
 *
 * It also pins the theme surviving a Back across the paper/dark boundary. That was the first
 * hypothesis for this defect and it was WRONG -- app/paper.css selects on
 * `:root:has(> body > header[data-look='paper'])`, a direct-child chain re-stamped by
 * components/top-nav.tsx from usePathname(), and it already works in both directions. It is
 * asserted so it keeps working, not because it was ever broken.
 *
 * NOT in gating CI: it needs a browser and a server. Run it directly:
 *   PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers npm run test:backnav-walk
 * Exit 0 VERIFIED · 2 NOT_CHECKED (no Playwright, or the port is occupied) · 1 FAILED.
 */
import { chromiumExecutablePath, LAUNCH_ARGS, loadPlaywrightOrExit, spawnNext } from './chromium-path.mjs';

const { chromium } = await loadPlaywrightOrExit();
const APP_PORT = 3301;
const TOUR = '/what-is-trustshell';
// The tour page itself: absent from lib/look.ts OLD_DARK_PAGES, so paper on main with no other PR
// merged. It was /glossary, which only becomes paper once #813 lands -- that made this suite depend
// on another open PR, which is exactly what a standalone regression test must not do.
const PAPER = TOUR;
const DARK = '/';                   // in that list, and tests/look.test.ts pins it as 'dark'
const CREAM = 'rgb(252, 250, 243)'; // app/paper.css --background #fcfaf3
const BLACK = 'rgb(10, 10, 10)';    // app/globals.css --background #0a0a0a

const findings = [];
let leaked = '';  // set when the server could not be stopped; it must reach the verdict line, not only stderr
const note = (ok, what, detail = '') => {
  findings.push({ ok, what, detail });
  console.log(`${ok ? 'OK  ' : 'GAP '} ${what}${detail ? ` — ${detail}` : ''}`);
};

// Refuse a server this process did not start: it would assert against a stale build and report
// safety it never measured. Same reasoning as tests/e2e/mvp-walk.mjs, which found that the hard way.
let portBusy = false;
try {
  portBusy = !!(await fetch(`http://127.0.0.1:${APP_PORT}/`, { signal: AbortSignal.timeout(2000) }));
} catch { /* nothing listening — the state we want */ }
if (portBusy) {
  console.error(`NOT_CHECKED: port ${APP_PORT} is already serving. This suite refuses to test a`);
  console.error('  server it did not start — it would silently assert against a stale build.');
  console.error('  Clear it first:  pkill -f next-server');
  process.exit(2);
}

const env = { ...process.env, NEXT_PUBLIC_REPID_ENGINE_URL: 'http://127.0.0.1:4799' };
const b = spawnNext(['build'], { env, stdio: 'ignore' });
if ((await new Promise((r) => b.on('exit', r))) !== 0) { console.error('build failed'); process.exit(1); }
const app = spawnNext(['start', '--port', String(APP_PORT)], { env, stdio: 'ignore', detached: true });
// A failed kill leaves a next-server holding the port, and the next run then refuses with
// NOT_CHECKED rather than asserting against a stale build. That guard works, but it fires one run
// LATER and reads as a mystery. So say it here, on the run that caused it. [Codex review of d4fe2ec]
const killApp = () => {
  try { process.kill(-app.pid, 'SIGKILL'); return; } catch { /* no process group: fall through */ }
  try { app.kill('SIGKILL'); } catch (e) {
    leaked = `could not stop the server on port ${APP_PORT} (pid ${app.pid}): ${e?.message ?? e}`;
    console.error(`WARNING: ${leaked}`);
    console.error('  It is probably still holding the port. Clear it:  pkill -f next-server');
  }
};
process.on('exit', killApp);
const base = `http://127.0.0.1:${APP_PORT}`;
// A server that never answers must be NOT_CHECKED, not a cascade of assertion failures against a
// dead port -- which is how the empty catch alone read. [Grok review of 0444a0e]
let ready = false;
let lastErr = '';
for (let i = 0; i < 120; i++) {
  try { if ((await fetch(`${base}${TOUR}`)).ok) { ready = true; break; } } catch (e) { lastErr = e?.message ?? String(e); }
  await new Promise((r) => setTimeout(r, 500));
}
if (!ready) {
  console.error(`NOT_CHECKED: the server never answered ${base}${TOUR} within 60s.`);
  if (lastErr) console.error(`  last error: ${lastErr}`);
  killApp();
  process.exit(2);
}

const browser = await chromium.launch({ executablePath: chromiumExecutablePath(), args: LAUNCH_ARGS });
const page = await browser.newPage();

try {
  // --- 1. Advance the whole tour, then ONE Back press must leave it. ---
  await page.goto(`${base}${TOUR}`, { waitUntil: 'networkidle' });
  const entry = await page.evaluate(() => history.length);
  let advanced = 0;
  for (let i = 0; i < 10; i++) {
    const more = page.getByTestId('tell-me-more');
    if ((await more.count()) === 0) break;              // absent on the last screen
    await more.click();
    await page.waitForTimeout(250);
    advanced++;
  }
  note(advanced >= 2, `the tour advances (${advanced} screens)`, `ended at ${page.url().replace(base, '')}`);
  const grew = (await page.evaluate(() => history.length)) - entry;
  note(grew === 0, 'advancing adds NO history entries', `history.length grew by ${grew} across ${advanced} screens`);

  await page.goBack({ waitUntil: 'commit' });
  await page.waitForTimeout(700);
  note(!page.url().includes(TOUR), 'ONE Back press leaves the tour',
    `after 1 press: ${page.url().replace(base, '') || '(blank)'}`);

  // --- 2. The in-page control is the step-back the browser button used to be. ---
  await page.goto(`${base}${TOUR}`, { waitUntil: 'networkidle' });
  note((await page.getByTestId('tour-back').count()) === 0,
    'screen 1 offers no Back control', 'nothing to step back to there');
  await page.getByTestId('tell-me-more').click();
  await page.waitForTimeout(250);
  const onTwo = page.url();
  const backBtn = page.getByTestId('tour-back');
  note((await backBtn.count()) === 1, 'screen 2 offers a Back control', onTwo.replace(base, ''));
  if ((await backBtn.count()) === 1) {
    await backBtn.click();
    await page.waitForTimeout(300);
    note(page.url().includes('s=1'), 'the Back control steps back a screen and updates ?s',
      `${onTwo.replace(base, '')} -> ${page.url().replace(base, '')}`);

    // The URL alone is not the screen. <main> carries data-testid="tour-<id>", and the first two
    // TOUR ids are 'what' then 'get', so a render that did not follow the address is visible here.
    // Asserting the address only would pass a bug where replaceState moved and the view did not.
    const shown = await page.getAttribute('main[data-testid^="tour-"]', 'data-testid');
    note(shown === 'tour-what', 'and the RENDERED screen goes back, not just the address',
      `<main> is ${shown}, expected tour-what`);

    // tour_back must actually be counted. The commit registers it in lib/onboarding.ts EVENTS
    // because countEvent guards on that array at RUNTIME too -- unregistered, the call is a silent
    // no-op. tour_more is read beside it as a control: if the store were simply broken, both would
    // be missing, which is a different fault from a missing registration.
    const counts = await page.evaluate((k) => {
      try { return JSON.parse(localStorage.getItem(k) ?? '{}'); } catch { return null; }
    }, 'trustshell.funnel-counts.v1');
    if (counts === null) {
      note(false, 'the funnel counts are readable', 'localStorage held unparsable JSON');
    } else {
      note((counts.tour_more ?? 0) >= 1, 'tour_more is counted (control: the store works at all)',
        `tour_more=${counts.tour_more ?? 0}`);
      note((counts.tour_back ?? 0) >= 1, 'tour_back is counted, so its EVENTS registration is live',
        `tour_back=${counts.tour_back ?? 0} — 0 here means countEvent dropped it as unregistered`);
    }
  }

  // --- 3. Theme survives a Back across the paper/dark boundary (pins what already works). ---
  const look = () => page.evaluate(() => {
    const h = document.querySelector('body > header');
    return { l: h ? h.getAttribute('data-look') : '(no body > header)', bg: getComputedStyle(document.body).backgroundColor, p: location.pathname };
  });
  await page.goto(`${base}${PAPER}`, { waitUntil: 'networkidle' });
  const p1 = await look();
  note(p1.l === 'paper' && p1.bg === CREAM, `${PAPER} is on the paper look`, `data-look=${p1.l} bg=${p1.bg}`);
  const navLink = page.locator(`body > header a[href="${DARK}"]`).first();
  if ((await navLink.count()) === 0) {
    note(false, 'a nav link to a dark page exists to cross the boundary', 'none found in body > header');
  } else {
    await navLink.click();
    await page.waitForURL(`${base}${DARK}`, { timeout: 15000 });
    await page.waitForTimeout(600);
    const p2 = await look();
    note(p2.l === 'dark' && p2.bg === BLACK, `${DARK} is on the dark look`, `data-look=${p2.l} bg=${p2.bg}`);
    await page.goBack({ waitUntil: 'commit' });
    await page.waitForTimeout(900);
    const p3 = await look();
    note(p3.p === PAPER && p3.l === 'paper' && p3.bg === CREAM,
      'Back across the boundary restores the paper look', `${p3.p} data-look=${p3.l} bg=${p3.bg}`);
  }
} finally {
  await browser.close();
  killApp();
}

const gaps = findings.filter((f) => !f.ok);
console.log(`\nbacknav-walk: ${findings.length - gaps.length}/${findings.length} OK`);
if (gaps.length) { console.error(`FAILED: ${gaps.length} gap(s)`); process.exit(1); }
// The assertions did run and did pass, so this is not a FAILED. But a verdict that reads clean
// while a server is still holding the port is the kind of half-truth this suite exists to refuse:
// the next run would meet an occupied port and report NOT_CHECKED with no idea why.
if (leaked) {
  console.log(`VERIFIED (with a caveat): every assertion passed, but ${leaked}`);
  console.log('  The next run will refuse this port until it is cleared:  pkill -f next-server');
} else {
  console.log('VERIFIED: leaving the tour costs one press, the step-back is reachable, the look survives Back.');
}
process.exit(0);
