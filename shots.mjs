import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const OUT = '../shots'; mkdirSync(OUT, { recursive: true });
const NEW = ['/what-is-trustshell', '/developers', '/three-cases', '/mission', '/did-you-know'];
const walk = (d, b = '') => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`, `${b}/${e.name}`) : e.name === 'page.tsx' ? [b || '/'] : []);
const ROUTES = walk('../_after/app').filter((r) => !r.includes('[')).concat('/for/erc', '/passport/trinity-sophia', '/run/x', '/grants/x', '/ikigai').filter((r, i, a) => a.indexOf(r) === i);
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
await Promise.all(Object.entries(VP).filter(([n]) => n === process.env.ONLY).map(async ([vn, viewport]) => {
  const pages = {};
  for (const s of ['before', 'after']) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: vn === 'phone' ? 2 : 1, reducedMotion: 'reduce' });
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
      const img = await snap({ fullPage: true, ...(isNew ? { path: `${OUT}/${s}-${vn}-${r.slice(1).replace(/\//g, '_')}.png` } : {}) });
      h[s] = createHash('sha256').update(img).digest('hex').slice(0, 12);
      if (isNew) { await snap({ path: `${OUT}/${s}-${vn}-${r.slice(1).replace(/\//g, '_')}-top.png` }); }
      if (isNew && s === 'after') rep.pages[`${vn} ${r}`] = await p.evaluate(audit);
      if (!isNew && h.before && h.before !== h.after && s === 'after') await snap({ fullPage: true, path: `${OUT}/diff-${vn}-${r.slice(1).replace(/\//g, '_') || 'home'}.jpg`, type: 'jpeg', quality: 60 });
      if (s === 'after') rep.graph[r] = await p.evaluate(() => [...document.querySelectorAll('a[href]')].filter((a) => a.origin === location.origin).map((a) => a.pathname));
    }
    if (!NEW.includes(r)) rep.same[`${vn} ${r}`] = h.before === h.after ? 'same' : h;
  }
  // menu open on a phone, the tour's later screens
  if (vn === 'phone') {
    const p = pages.after; await p.goto(B.after + '/mission'); await p.getByRole('button', { name: 'Toggle navigation' }).click(); await p.screenshot({ path: `${OUT}/after-phone-menu.png` });
    for (const k of [2, 3, 4]) { await p.goto(`${B.after}/what-is-trustshell?s=${k}`); await p.waitForTimeout(400); await p.screenshot({ fullPage: true, path: `${OUT}/after-phone-tour${k}.png` }); }
    await p.goto(B.after + '/developers'); await p.getByRole('tab', { name: 'MCP' }).click(); rep.pages['phone mcp tab'] = await p.evaluate(audit);
    // client-side moves between looks: new -> front page -> new
    await p.goto(B.after + '/did-you-know'); await p.getByRole('link', { name: '← Home' }).click(); await p.waitForTimeout(900); await p.screenshot({ path: `${OUT}/after-phone-nav-home.png` });
  }
}));
writeFileSync(`${OUT}/report-${process.env.ONLY}.json`, JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep.pages, null, 1), rep.errs, Object.entries(rep.same).filter(([, v]) => v !== 'same'));
await browser.close(); process.exit(0);
