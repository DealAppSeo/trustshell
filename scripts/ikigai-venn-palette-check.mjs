/**
 * Why the drawn ikigai does not colour its four lobes. Re-runnable, because the claim in
 * lib/ikigai-venn.ts rests on it.
 *
 * The tempting design is one hue per lobe, a quarter-turn apart, at this page's own fixed
 * lightness and chroma (lib/ikigai-mood.ts TONE.bright = [0.6, 0.12]). This sweeps every rotation
 * of the page's hue -- which is FREE, hash(words) % 360 -- and runs the data-viz palette
 * validator on each. MEASURED 2026-12-30: 20 of 24 rotations HARD FAIL colour-vision separation,
 * worst pair dE 1.3 at hue 45, while normal vision passes at dE 16.2. The failure is therefore
 * invisible to whoever builds it, which is the whole reason this file exists.
 *
 * Run: node scripts/ikigai-venn-palette-check.mjs [path/to/validate_palette.js]
 *
 * THIS IS A DRIFT DETECTOR ON A DESIGN CLAIM, so read the codes before trusting one. Until
 * 2026-12-31 this line said "Exit 0 = the four-hue design is safe at every rotation (it is not,
 * today)" while the code exited 0 on BOTH outcomes. So the exit code could not tell "colour is
 * unsafe, exactly as documented" from "colour is safe", and anything reading exit 0 as the
 * promised meaning would have been told the design was safe while 20 of 24 rotations hard-failed.
 * A docstring promising a distinction the code does not make is the same defect as a check that
 * passes without checking. Codex found it on #824.
 *
 * Exit 0 = CONFIRMED: the measurement agrees with lib/ikigai-venn.ts -- colour cannot carry lobe
 *          identity here, so position and a per-lobe name must. This is the expected state today.
 * Exit 1 = it DISAGREES: colour now separates safely at EVERY rotation, so the rationale written
 *          into lib/ikigai-venn.ts is stale and someone must re-read it before trusting it. That
 *          is a surprise worth stopping for, not a broken run.
 * Exit 2 = NOT_CHECKED: the validator was not found. Never read that as a pass.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const V = process.argv[2] ?? process.env['DATAVIZ_VALIDATOR'] ?? '';
if (!V || !existsSync(V)) {
  console.error('NOT_CHECKED: the data-viz palette validator was not found.');
  console.error('  Pass its path: node scripts/ikigai-venn-palette-check.mjs <validate_palette.js>');
  console.error('  Nothing was measured, so this is NOT evidence the four-hue design is safe.');
  process.exit(2);
}

/** OKLCH -> sRGB hex (Ottosson). Clamps out-of-gamut, which is what a browser shows anyway. */
function oklch2hex(L, C, hDeg) {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
  const g = (u) => { const c = Math.min(1, Math.max(0, u)); return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; };
  return '#' + lin.map((u) => Math.round(g(u) * 255).toString(16).padStart(2, '0')).join('');
}

// Straight from lib/ikigai-mood.ts TONE: marks use `bright`, the surface is `sky`.
const MARK = [0.6, 0.12], SKY = [0.17, 0.035];
let fails = 0, ran = 0, worst = null;

for (let base = 0; base < 360; base += 15) {
  const pal = [0, 90, 180, 270].map((d) => oklch2hex(MARK[0], MARK[1], (base + d) % 360));
  const surface = oklch2hex(SKY[0], SKY[1], base);
  const r = spawnSync('node', [V, pal.join(','), '--mode', 'dark', '--surface', surface, '--pairs', 'all'], { encoding: 'utf8' });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  // Proof it ran: the validator names its own checks. No report means NOT_CHECKED, not a pass.
  if (!/Lightness band/.test(out)) {
    console.error(`NOT_CHECKED: the validator produced no report at hue ${base} (status ${r.status}).`);
    console.error(`  ${out.trim().split('\n').slice(-2).join(' | ')}`);
    process.exit(2);
  }
  ran++;
  const bad = r.status !== 0;
  if (bad) fails++;
  const de = /CVD separation.*?dE (\d+\.?\d*)/s.exec(out.replace(/Δ/g, 'd'));
  const low = de ? Number(de[1]) : null;
  if (bad && (worst === null || (low !== null && low < worst.low))) worst = { base, low, pal, surface, out };
  console.log(`  hue ${String(base).padStart(3)}  ${bad ? 'FAIL' : /WARN/.test(out) ? 'warn' : 'pass'}  ${pal.join(' ')}`);
}

console.log(`\n  rotations measured: ${ran}   hard FAILs: ${fails}`);
if (fails === 0) {
  console.log('  DISAGREES with lib/ikigai-venn.ts: four hues a quarter-turn apart now separate');
  console.log('  safely at EVERY rotation, so the rationale written into that file is stale.');
  console.log('  Re-read it before trusting it. Exiting 1 so the surprise cannot be missed --');
  console.log('  the measurement is fine, the documented premise is what changed.');
  process.exit(1);
}
console.log(`  CONFIRMED, as lib/ikigai-venn.ts says: colour cannot carry lobe identity here.`);
if (worst) console.log(`  worst rotation: hue ${worst.base}${worst.low === null ? '' : `, CVD dE ${worst.low}`} -- ${worst.pal.join(' ')} on ${worst.surface}`);
process.exit(0);
