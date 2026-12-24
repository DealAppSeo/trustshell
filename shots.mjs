import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const OUT = '../shots'; mkdirSync(OUT, { recursive: true });
const NEW = ['/what-is-trustshell', '/developers', '/three-cases', '/mission', '/did-you-know', '/build', '/get-pai', '/professional', '/vision', '/'];
const [SIZE, MODE] = process.env.ONLY.split('-'); const DARK = MODE === 'dark'; const nm = (r) => r.slice(1).replace(/\//g, '_') || 'home';
const walk = (d, b = '') => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`, `${b}/${e.name}`) : e.name === 'page.tsx' ? [b || '/'] : []);
const ALL = walk('../_after/app').filter((r) => !r.includes('[')).concat('/for/erc', '/passport/trinity-sophia', '/run/x', '/grants/x', '/ikigai').filter((r, i, a) => a.indexOf(r) === i);
// The dark run looks at the new pages, plus a few old ones and the interview, which must not change.
const ROUTES = DARK ? [...NEW, '/ikigai', '/docs', '/check', '/pai', '/start'] : ALL;
const B = { before: 'http://127.0.0.1:4001', after: 'http://127.0.0.1:4002' };
const VP = { phone: { width: 375, height: 760 }, computer: { width: 1280, height: 800 } };
const browser = await chromium.launch();
const rep = { pages: {}, same: {}, errs: {}, graph: {} };
const audit = () => {
  // canvas gives sRGB bytes for any CSS color, oklab and color-mix included
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (t, b) => [0, 1, 2].map((i) => t[i] * t[3] + b[i] * (1 - t[3]));
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const low = [], small = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const el = n.parentElement; if (!n.textContent.trim() || !el || el.closest('script,style,.sr-only') || !el.checkVisibility()) continue;
    const cs = getComputedStyle(el); let bg = [255, 255, 255]; const st = [];
    for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) { st.push(c); if (c[3] > .99) break; } }
    for (const c of st.reverse()) bg = over(c, bg);
    const fg = over(rgba(cs.color), bg); const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a); const r = (hi + .05) / (lo + .05);
    const px = parseFloat(cs.fontSize); const need = px >= 24 ? 3 : 4.5;
    if (r < need) low.push(`${r.toFixed(2)} ${n.textContent.trim().slice(0, 50)}`);
    if (px < 13) small.push(`${px}px ${n.textContent.trim().slice(0, 40)}`);
  }
  const taps = [...document.querySelectorAll('a.ts-btn,a.ts-btn-quiet,button,summary')].filter((e) => e.checkVisibility()).map((e) => [e.getBoundingClientRect().height, e.textContent.trim().slice(0, 30)]).filter(([h]) => h > 0 && h < 36);
  const wide = [...document.querySelectorAll('body *')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('pre')).slice(0, 5).map((e) => e.tagName + '.' + String(e.className).slice(0, 60));
  return { low, small, taps, overflow: document.documentElement.scrollWidth - innerWidth, wide, h1: getComputedStyle(document.querySelector('h1') ?? document.body).fontFamily, bg: getComputedStyle(document.body).backgroundColor, theme: [...document.querySelectorAll('meta[name=theme-color]')].map((m) => m.content), headings: [...document.querySelectorAll('h1,h2,h3')].map((h) => h.tagName[1]).join('') };
};
await Promise.all(Object.entries(VP).filter(([n]) => n === SIZE).map(async ([vn, viewport]) => {
  const pages = {};
  for (const s of ['before', 'after']) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: vn === 'phone' ? 2 : 1, reducedMotion: 'reduce', colorScheme: MODE });
    const p = await ctx.newPage(); pages[s] = p;
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load|ERR_NAME|CORS|fetch/i.test(m.text())) (rep.errs[`${s} ${vn} ${p.url()}`] ??= []).push(m.text().slice(0, 300)); });
    p.on('pageerror', (e) => (rep.errs[`${s} ${vn} ${p.url()}`] ??= []).push(e.message.slice(0, 300)));
    await p.route('**/*', (r) => (r.request().url().startsWith('http://127.0.0.1') ? r.continue() : r.abort()));
  }
  for (const r of [...ROUTES, '/no-such-page']) {
    const h = {};
    for (const s of ['before', 'after']) {
      const p = pages[s];
      try { await p.goto(B[s] + r, { waitUntil: 'load', timeout: 20000 }); await p.waitForTimeout(700); await p.evaluate(() => document.fonts.ready); } catch (e) { h[s] = 'ERR ' + e.message.slice(0, 80); continue; }
      const isNew = NEW.includes(r) || r === '/no-such-page';
      const snap = async (o) => { for (let i = 0; ; i++) try { return await p.screenshot({ timeout: 12000, ...o }); } catch (e) { (rep.retries ??= []).push(`${s} ${vn} ${r}`); console.log('slow', s, vn, r); if (i > 0) { p.failed = true; return Buffer.from(s); } await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(900); } };
      const img = await snap({ fullPage: true, ...(isNew ? { path: `${OUT}/${s}-${process.env.ONLY}-${nm(r)}.png` } : {}) });
      h[s] = createHash('sha256').update(img).digest('hex').slice(0, 12);
      if (isNew) { await snap({ path: `${OUT}/${s}-${process.env.ONLY}-${nm(r)}-top.png` }); }
      if (isNew && s === 'after') rep.pages[`${vn} ${r}`] = await p.evaluate(audit);
      if (!isNew && h.before && h.before !== h.after && s === 'after') for (const w of ['before', 'after']) await pages[w].screenshot({ fullPage: true, timeout: 15000, path: `${OUT}/diff-${w}-${process.env.ONLY}-${nm(r)}.jpg`, type: 'jpeg', quality: 60 }).catch(() => {});
      if (s === 'after') rep.graph[r] = await p.evaluate(() => [...document.querySelectorAll('a[href]')].filter((a) => a.origin === location.origin).map((a) => a.pathname));
    }
    if (r === '/build') { await pages.after.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((d) => setTimeout(d, 40)); } }); await pages.after.waitForTimeout(500); await pages.after.screenshot({ fullPage: true, path: `${OUT}/after-${process.env.ONLY}-build.png` }); rep.pages[`${vn} /build scrolled`] = await pages.after.evaluate(audit); }
    if (r === '/') { await pages.after.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; })); rep.pages[`${vn} / opened`] = await pages.after.evaluate(audit); }
    if (!NEW.includes(r)) rep.same[`${vn} ${r}`] = h.before === h.after ? 'same' : h;
  }
  // The switch: which pages show it, does a press change the page, is the choice kept, is it right before scripts run.
  {
    const p = pages.after; const T = (rep.theme = {}); const at = () => p.evaluate(() => [document.documentElement.dataset.theme, localStorage.getItem('ts-theme'), getComputedStyle(document.body).backgroundColor, document.querySelector('[data-testid=theme-switch]:not([hidden])')?.getAttribute('aria-checked'), [...document.querySelectorAll('meta[name=theme-color]')].map((m) => m.content).join()]);
    const seen = p.locator('[data-testid=theme-switch]:visible');
    for (const r of ['/', '/mission', '/build', '/docs', '/ikigai']) { await p.goto(B.after + r); await p.waitForTimeout(500); T[`switches on ${r}`] = await seen.count(); }
    await p.goto(B.after + '/mission'); await p.waitForTimeout(500); T.start = await at();
    await seen.click(); await p.waitForTimeout(250); T.pressed = await at(); await p.screenshot({ path: `${OUT}/after-${process.env.ONLY}-pressed.png` }); await p.reload(); await p.waitForTimeout(400); T.reloaded = await at();
    await p.goto(B.after + '/'); await p.waitForTimeout(400); T.front = await at(); T.frontBg = await p.evaluate(() => getComputedStyle(document.querySelector('.pai-c')).backgroundColor);
    await p.emulateMedia({ colorScheme: DARK ? 'light' : 'dark' }); await p.waitForTimeout(200); T.deviceFlippedAfterChoice = await at();
    await seen.focus(); await p.keyboard.press('Space'); T.keyboard = await at(); T.box = await seen.boundingBox();
    await p.evaluate(() => localStorage.clear()); await p.emulateMedia({ colorScheme: MODE }); await p.reload(); await p.waitForTimeout(300); T.cleared = await at();
    await p.emulateMedia({ colorScheme: DARK ? 'light' : 'dark' }); await p.waitForTimeout(300); T.deviceFlippedNoChoice = await at(); await p.emulateMedia({ colorScheme: MODE });
    // Before any script but the inline line: every script file is refused, so what shows is the first paint.
    const q = await (await browser.newContext({ viewport, colorScheme: 'dark' })).newPage(); await q.route('**/*.js*', (x) => x.abort());
    await q.goto(B.after + '/mission'); T.firstPaintDark = await q.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor]);
  }
  // 768px: the narrowest width that shows the full row
  { const p = pages.after; await p.setViewportSize({ width: 768, height: 800 }); for (const r of ['/mission', '/', '/build']) { await p.goto(B.after + r); await p.waitForTimeout(300); rep.pages[`768 ${r}`] = await p.evaluate(audit); } await p.setViewportSize(viewport); }
  // menu open on a phone, the tour's later screens
  if (vn === 'phone') {
    const p = pages.after; await p.goto(B.after + '/mission'); await p.getByRole('button', { name: 'Toggle navigation' }).click(); await p.screenshot({ path: `${OUT}/after-${process.env.ONLY}-menu.png` });
    for (const k of [2, 3, 4]) { await p.goto(`${B.after}/what-is-trustshell?s=${k}`); await p.waitForTimeout(400); await p.screenshot({ fullPage: true, path: `${OUT}/after-${process.env.ONLY}-tour${k}.png` }); }
    await p.goto(B.after + '/developers'); await p.getByRole('tab', { name: 'MCP' }).click(); rep.pages['phone mcp tab'] = await p.evaluate(audit);
    // client-side moves between looks: new -> front page -> new
    await p.goto(B.after + '/did-you-know'); await p.getByRole('link', { name: '← Home' }).click(); await p.waitForTimeout(900); await p.screenshot({ path: `${OUT}/after-${process.env.ONLY}-nav-home.png` });
  }
}));
writeFileSync(`${OUT}/report-${process.env.ONLY}.json`, JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep.pages, null, 1), rep.errs, Object.entries(rep.same).filter(([, v]) => v !== 'same'));
await browser.close(); process.exit(0);
