#!/usr/bin/env node
/**
 * check-egress.cjs — the published per-command egress table is a claim, not a caption.
 *
 * README.md and docs/api-reference.md both assert that `inspect`, `init` and
 * `report` open NO socket, and that `check` reaches api.github.com and nothing
 * else. Nothing else in the repo enforced that. A fetch added to one of those
 * paths would make the table a lie about privacy, and every existing test
 * would stay green.
 *
 * THIS CHECK RUNS THE COMMANDS. It does not grep for `fetch(`. A scan cannot
 * see `http.request`, `undici.request`, a dynamic import, or `child_process`
 * curling a URL. We install stubs for fetch / http / https (and undici when
 * present), prove the stubs actually throw, then execute each no-network
 * command and `check`.
 *
 * Discovery: the command set is parsed from the published markdown tables, not
 * a hand-maintained list. A new `none` row is picked up; an unparseable table
 * is NOT CHECKED, never a vacuous pass.
 *
 * Outcomes (exit 3 is never 0):
 *   VERIFIED     0  — tables agree, stubs installed, no-network commands did
 *                     not touch the network and produced their verdicts,
 *                     `check` reached api.github.com and nothing else
 *   FAILED       1  — a no-network command dialed out, or `check` dialed a
 *                     host other than api.github.com, or a pinned verdict moved
 *   NOT CHECKED  3  — could not parse the tables, could not compile, or the
 *                     stubbing harness did not actually install
 */
'use strict';

const { spawnSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, appendFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const http = require('node:http');
const https = require('node:https');

const EXIT_VERIFIED = 0;
const EXIT_FAILED = 1;
const EXIT_NOT_CHECKED = 3;

const ROOT = join(__dirname, '..');
const PRELOAD = join(__dirname, 'check-egress.cjs');
const DOC_PATHS = ['README.md', join('docs', 'api-reference.md')];

/** Pinned outcomes for the published no-socket commands, run against an empty cwd. */
const NONE_PINNED = {
  inspect: { field: 'verdict', value: 'NO_LOG', exit: 3 },
  init: { field: 'outcome', value: 'CREATED', exit: 0 },
  report: { field: 'verdict', value: 'UNSUPPORTED', exit: 3 },
};

/**
 * Commands whose no-network claim needs real arguments to mean anything: `remember --json` alone
 * would fail on usage before touching storage, and a usage error opens no socket by construction.
 * Each runs against its own temp memory file. `remember` runs with encryption on, so the
 * sealing path is held to the same claim. Pins are on stdout text: these print plain lines.
 */
const NONE_RUNS = {
  remember: {
    args: ['remember', 'egress check note'],
    env: { TRUSTSHELL_MEMORY_ENCRYPT: 'on', TRUSTSHELL_MEMORY_KEY: 'egress-check-passphrase' },
    stdout: 'quarantined 1 (untrusted: not yet checked)',
    exit: 0,
  },
  recall: { args: ['recall'], env: {}, stdout: 'do_not_send COUNT 0', exit: 0 },
  // The empty temp cwd has no report folder, so this reads nothing and says so.
  'trust-report': { args: ['trust-report', 'verify', 'no-such-report'], env: {}, stdout: '', exit: 2 },
  redact: { args: ['redact', 'egress-check-absent-key'], env: {}, stdout: 'NOT_CHECKED', exit: 0 },
  // traps prints a plain list (its --json is an array, not a verdict object), so it is pinned on
  // stdout here. Run in an empty cwd, every fixture row has no receipt and reads NOT_CHECKED.
  traps: { args: ['traps'], env: {}, stdout: 'NOT_CHECKED', exit: 0 },
  // ground reads one local file. The fixture path is absolute because each run gets an empty cwd.
  ground: {
    args: ['ground', '--source', join(ROOT, 'tests', 'fixtures', 'ground', 'manifest.txt'), '--quote', 'ordered 150 ft', '--page', '1', '--kind', 'number', '--value', '150', '--unit', 'ft'],
    env: {},
    stdout: 'VERIFIED  exact_match',
    exit: 0,
  },
  // record writes one row to a database under a RELATIVE home, inside the temp cwd, never ~/.trustshell.
  record: { args: ['record', 'note', '--kind', 'decision', '--text', 'egress check'], env: { TRUSTSHELL_HOME: 'home' }, stdout: 'observation 1 recorded', exit: 0 },
  // rules reads one file. The path is absolute: the compiled CLI here does not sit next to rules/.
  rules: { args: ['rules', 'test', '--rules', join(ROOT, 'rules', 'starter.json')], env: {}, stdout: 'rules ok', exit: 0 },
  // quarantine list reads the local memory file. An empty temp file holds nothing.
  // (`quarantine release --check hal` is a separate row: it dials the classify endpoint.)
  quarantine: { args: ['quarantine', 'list'], env: {}, stdout: 'quarantined COUNT 0', exit: 0 },
  // learn report reads the local memory file; a missing file is a no-op that says so.
  // (tests/learn-loop.test.ts runs every learn verb, CLI and MCP, with sockets trapped.)
  learn: { args: ['learn', 'report'], env: {}, stdout: 'learn report: no memory file, nothing measured', exit: 0 },
  // profile writes .trustshell/profile.md in the empty cwd: the write path is held to the claim too.
  profile: { args: ['profile', 'add', 'value', 'egress check value'], env: {}, stdout: 'added values 1: egress check value', exit: 0 },
  // bundle export signs with a key it creates under TRUSTSHELL_HOME: a RELATIVE home keeps it inside the
  // empty temp cwd, never ~/.trustshell. It reads the memory file and writes one bundle file.
  bundle: { args: ['bundle', 'export', 'egress-check-bundle.json'], env: { TRUSTSHELL_HOME: 'home' }, stdout: 'exported egress-check-bundle.json', exit: 0 },
  // guard init writes the guardrails file, the same way: relative home, inside the temp cwd.
  guard: { args: ['guard', 'init'], env: { TRUSTSHELL_HOME: 'home' }, stdout: 'local commands only, every limit 0', exit: 0 },
  // run with no policy authorizes nothing: it starts no command, prints its refusal on stderr and exits 2.
  run: { args: ['run', '--tool', 'egress-check', '--', 'node', '-e', '0'], env: { TRUSTSHELL_HOME: 'home' }, stdout: '', exit: 2 },
};

/** The sentence form of `check`: it must reach the backend's classify path and nothing else. */
const SENTENCE_ROW = /^check\s+"<sentence>"$/;
const SENTENCE_HOST = 'classify.egress-check.invalid';
const SENTENCE_EMAIL = 'jane.doe' + '@example.com';
const SENTENCE = `Write to ${SENTENCE_EMAIL}: Paris is the capital of France.`;

const CHECK_URL_GITHUB = 'https://github.com/DealAppSeo/trustshell/actions/runs/1';
const CHECK_URL_ELSEWHERE = 'https://example.com/DealAppSeo/trustshell/actions/runs/1';
const ALLOW_HOST = 'api.github.com';

const DENIED = 'EGRESS_DENIED';

function notChecked(reason) {
  console.log('NOT CHECKED');
  console.error(reason);
  process.exit(EXIT_NOT_CHECKED);
}

function failed(lines) {
  console.log('FAILED');
  for (const l of lines) console.log(l);
  process.exit(EXIT_FAILED);
}

function extractHost(input) {
  try {
    const s =
      typeof input === 'string'
        ? input
        : input && typeof input === 'object'
          ? String(input.url || input.href || input)
          : String(input);
    return new URL(s).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function record(kind, dest, init) {
  const log = process.env.TRUSTSHELL_EGRESS_LOG;
  if (!log) return;
  const host = extractHost(dest);
  // The body is logged so the sentence check can prove what LEFT, not only where it went.
  const body = init && typeof init === 'object' && typeof init.body === 'string' ? init.body : undefined;
  appendFileSync(log, JSON.stringify({ kind, dest: String(dest), host, body }) + '\n');
}

function allowHost() {
  return (process.env.TRUSTSHELL_EGRESS_ALLOW || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function isAllowed(dest) {
  const host = extractHost(dest);
  return host !== '' && allowHost().includes(host);
}

function fakeGithubFetch(url) {
  const u = String(url);
  if (u.includes('/api/v1/classify')) {
    return { ok: true, status: 200, text: async () => JSON.stringify({ label: 'not-checked', latency_ms: 1 }) };
  }
  // A full 40-hex SHA: `check --claims --guided` reads a commit's checks only for a full SHA, so a
  // short one would make the guided run below pass without reading anything.
  const sha = 'abc123def4567890abc123def4567890abc123de';
  const path = u.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
  // Guided mode (every check on the commit): one passing check, no statuses, one completed suite,
  // no pull request (so the default branch and the commit's own files), and no required checks.
  const body = u.includes('/check-runs')
    ? { total_count: 1, check_runs: [{ id: 1, name: 'job-0', status: 'completed', conclusion: 'success' }] }
    : u.includes('/check-suites')
      ? { total_count: 1, check_suites: [{ app: { slug: 'github-actions' }, status: 'completed', conclusion: 'success', latest_check_runs_count: 1 }] }
      : /\/commits\/[0-9a-f]{40}\/status$/.test(path)
        ? { state: 'pending', total_count: 0, statuses: [] }
        : /\/commits\/[0-9a-f]{40}\/(pulls|statuses)$/.test(path) || u.includes('/rules/branches/')
          ? []
          : /\/branches\/[^/]+$/.test(path)
            ? { name: 'main', protected: false }
          : /\/commits\/[0-9a-f]{40}$/.test(path)
            ? { sha, files: [{ filename: 'README.md' }] }
            : /^\/repos\/[^/]+\/[^/]+$/.test(path)
              ? { default_branch: 'main' }
              : u.includes('/jobs')
                ? // head_sha matches the run's: `check --claims` will not tie a job without one to the commit.
                  { total_count: 1, jobs: [{ name: 'job-0', conclusion: 'success', head_sha: sha }] }
                : {
                    conclusion: 'success',
                    status: 'completed',
                    head_sha: sha,
                    head_branch: 'main',
                    name: 'check',
                    display_title: 'egress-allowlist',
                    // The same repository as the run URL, so the guided run takes the push path.
                    event: 'push',
                    repository: { full_name: 'DealAppSeo/trustshell' },
                    head_repository: { full_name: 'DealAppSeo/trustshell', owner: { login: 'DealAppSeo' } },
                  };
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  };
}

function wrapFn(mod, name, kind) {
  const orig = mod[name];
  if (typeof orig !== 'function') return false;
  mod[name] = function wrapped(first, ...rest) {
    record(kind, first, rest[0]);
    if (isAllowed(first) && kind === 'fetch') {
      return fakeGithubFetch(first);
    }
    const err = new Error(`${DENIED}:${kind}:${first}`);
    err.code = DENIED;
    throw err;
  };
  return true;
}

/**
 * Install the stubs. Called when this file is `-r` required into a child, AND
 * by the harness probe. Returns which surfaces were actually replaced — if
 * `fetch` could not be replaced, the parent MUST NOT CHECKED.
 */
function installStubs() {
  const installed = [];
  if (wrapFn(globalThis, 'fetch', 'fetch')) installed.push('fetch');
  else {
    globalThis.fetch = function (first, init) {
      record('fetch', first, init);
      if (isAllowed(first)) return fakeGithubFetch(first);
      const err = new Error(`${DENIED}:fetch:${first}`);
      err.code = DENIED;
      throw err;
    };
    installed.push('fetch');
  }
  if (wrapFn(http, 'request', 'http.request')) installed.push('http.request');
  if (wrapFn(http, 'get', 'http.get')) installed.push('http.get');
  if (wrapFn(https, 'request', 'https.request')) installed.push('https.request');
  if (wrapFn(https, 'get', 'https.get')) installed.push('https.get');
  try {
    const undici = require('undici');
    if (undici && wrapFn(undici, 'fetch', 'undici.fetch')) installed.push('undici.fetch');
    if (undici && wrapFn(undici, 'request', 'undici.request')) installed.push('undici.request');
  } catch {
    // undici may be unavailable; Node's global fetch is still stubbed.
  }
  return installed;
}

if (process.env.TRUSTSHELL_EGRESS_PRELOAD === '1') {
  installStubs();
}

/** Parse the `| Command | Network egress |` table from a markdown file. */
function parseEgressTable(markdown) {
  const header = /^\|\s*Command\s*\|\s*Network egress\s*\|/m;
  const m = header.exec(markdown);
  if (!m) return null;
  const from = markdown.slice(m.index);
  const lines = from.split(/\r?\n/);
  if (lines.length < 3) return null;
  const rows = [];
  for (let i = 2; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.startsWith('|')) break;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 2) continue;
    const cmd = cells[0].replace(/`/g, '').trim();
    const egress = cells[1].replace(/\*\*/g, '').trim();
    if (!cmd) continue;
    rows.push({ cmd, egress });
  }
  return rows.length ? rows : null;
}

function classify(rows) {
  const none = [];
  const githubOnly = [];
  const other = [];
  for (const r of rows) {
    const e = r.egress.toLowerCase();
    if (/\bnone\b/.test(e) || e.startsWith('nothing')) none.push(r.cmd);
    else if (e.includes('api.github.com')) githubOnly.push(r.cmd);
    else other.push(r.cmd);
  }
  return { none, githubOnly, other };
}

function classKey(c) {
  return JSON.stringify({
    none: [...c.none].sort(),
    githubOnly: [...c.githubOnly].sort(),
    other: [...c.other].sort(),
  });
}

function compileCli(outDir) {
  let tsc;
  try {
    tsc = require.resolve('typescript/bin/tsc', { paths: [ROOT] });
  } catch (err) {
    return { ok: false, reason: `typescript not resolvable: ${err.message}` };
  }
  const r = spawnSync(
    process.execPath,
    [tsc, '--project', join(ROOT, 'tsconfig.sdk.json'), '--outDir', outDir],
    { cwd: ROOT, encoding: 'utf8' },
  );
  if (r.status !== 0) {
    return {
      ok: false,
      reason: `tsc failed (exit ${r.status}): ${(r.stderr || r.stdout || '').slice(0, 800)}`,
    };
  }
  const cli = join(outDir, 'cli', 'index.js');
  if (!existsSync(cli)) return { ok: false, reason: `tsc produced no CLI at ${cli}` };
  return { ok: true, cli };
}

function readLog(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split(/\n/)
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return { kind: 'unparsed', dest: l, host: '' };
      }
    });
}

function spawnCli(cli, args, { cwd, allow, logPath, extraEnv }) {
  const env = {
    ...process.env,
    ...(extraEnv || {}),
    TRUSTSHELL_EGRESS_PRELOAD: '1',
    TRUSTSHELL_EGRESS_LOG: logPath,
    TRUSTSHELL_EGRESS_ALLOW: allow || '',
  };
  // Drop tokens so `check` cannot pick up a real GITHUB_TOKEN and surprise us.
  delete env.GITHUB_TOKEN;
  delete env.GH_TOKEN;
  // OFFLINE only where a run asks for it: an OFFLINE=1 left in the caller's shell would make the
  // online runs send nothing and fail for the wrong reason.
  if (!(extraEnv && extraEnv.OFFLINE)) delete env.OFFLINE;
  const r = spawnSync(process.execPath, ['-r', PRELOAD, cli, ...args], {
    cwd,
    env,
    encoding: 'utf8',
  });
  return {
    status: r.status,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    log: readLog(logPath),
    error: r.error,
  };
}

function probeHarness() {
  const script = [
    'let fetchDenied = false, httpDenied = false;',
    'try { fetch("https://example.com/harness-probe"); } catch (e) {',
    `  fetchDenied = String(e && e.message).startsWith("${DENIED}");`,
    '}',
    'try { require("http").get("http://example.com/harness-probe"); } catch (e) {',
    `  httpDenied = String(e && e.message).startsWith("${DENIED}");`,
    '}',
    'if (fetchDenied && httpDenied) process.exit(0);',
    'process.stdout.write(JSON.stringify({ fetchDenied, httpDenied }));',
    'process.exit(7);',
  ].join('');
  const r = spawnSync(process.execPath, ['-r', PRELOAD, '-e', script], {
    cwd: ROOT,
    env: { ...process.env, TRUSTSHELL_EGRESS_PRELOAD: '1', TRUSTSHELL_EGRESS_ALLOW: '' },
    encoding: 'utf8',
  });
  return r.status === 0;
}

function parseJson(stdout) {
  const text = stdout.trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function runNoneCommand(cli, cmd) {
  const cwd = mkdtempSync(join(tmpdir(), `ts-egress-${cmd}-`));
  const logPath = join(cwd, 'egress.log');
  writeFileSync(logPath, '');
  const run = NONE_RUNS[cmd];
  const args = run ? run.args : [cmd, '--json'];
  // Never the real ~/.trustshell file: every memory command gets a temp one.
  const extraEnv = { TRUSTSHELL_MEMORY: join(cwd, 'memory.sqlite'), ...(run ? run.env : {}) };
  const result = spawnCli(cli, args, { cwd, allow: '', logPath, extraEnv });
  return { ...result, cwd, cmd };
}

function main() {
  const tables = [];
  for (const rel of DOC_PATHS) {
    const p = join(ROOT, rel);
    if (!existsSync(p)) notChecked(`missing published surface: ${rel}`);
    const rows = parseEgressTable(readFileSync(p, 'utf8'));
    if (!rows) notChecked(`could not parse '| Command | Network egress |' table in ${rel}`);
    tables.push({ rel, rows });
  }
  const classes = tables.map((t) => ({ rel: t.rel, c: classify(t.rows) }));
  if (classKey(classes[0].c) !== classKey(classes[1].c)) {
    failed([
      `${classes[0].rel} and ${classes[1].rel} disagree on which commands open a socket.`,
      `${classes[0].rel}: none=[${classes[0].c.none.join(', ')}] github=[${classes[0].c.githubOnly.join(', ')}]`,
      `${classes[1].rel}: none=[${classes[1].c.none.join(', ')}] github=[${classes[1].c.githubOnly.join(', ')}]`,
    ]);
  }

  const { none, githubOnly } = classes[0].c;
  if (none.length === 0) notChecked('egress table parsed but named no no-network commands — refusing a vacuous pass');
  if (githubOnly.length === 0) notChecked('egress table parsed but named no api.github.com command — refusing a vacuous pass');

  // Inside node_modules, as a real install is, so the CLI's runtime dependencies resolve.
  const buildRoot = join(ROOT, 'node_modules', '.cache');
  mkdirSync(buildRoot, { recursive: true });
  const outDir = mkdtempSync(join(buildRoot, 'ts-egress-build-'));
  const compiled = compileCli(outDir);
  if (!compiled.ok) {
    try {
      rmSync(outDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    notChecked(compiled.reason);
  }

  if (!probeHarness()) {
    notChecked(
      'stubbing harness did not install: fetch and/or http.get still reached the network (or threw something other than EGRESS_DENIED). NOT CHECKED, not a pass.',
    );
  }

  const problems = [];

  for (const cmd of none) {
    const ran = runNoneCommand(compiled.cli, cmd);
    if (ran.error) {
      problems.push(`${cmd}: spawn failed: ${ran.error.message}`);
      continue;
    }
    if (ran.log.length > 0) {
      const dests = ran.log.map((e) => `${e.kind} ${e.dest}`).join('; ');
      problems.push(`${cmd} reached the network: ${dests}`);
      continue;
    }
    const run = NONE_RUNS[cmd];
    if (run) {
      if (!ran.stdout.includes(run.stdout) || ran.status !== run.exit) {
        problems.push(
          `${cmd} printed ${JSON.stringify(ran.stdout.trim().slice(0, 120))} (exit ${ran.status}), expected ${JSON.stringify(run.stdout)} and exit ${run.exit}`,
        );
      }
      continue;
    }
    if (!NONE_PINNED[cmd]) {
      problems.push(`${cmd} is published as no-network but has no run here: add it to NONE_PINNED or NONE_RUNS`);
      continue;
    }
    const body = parseJson(ran.stdout);
    const pin = NONE_PINNED[cmd];
    if (pin) {
      if (!body || body[pin.field] !== pin.value) {
        problems.push(
          `${cmd} produced ${body ? JSON.stringify(body[pin.field]) : 'non-JSON'} (exit ${ran.status}), expected ${pin.field}=${pin.value}`,
        );
      } else if (ran.status !== pin.exit) {
        problems.push(`${cmd} verdict ${pin.value} but exit ${ran.status}, expected ${pin.exit}`);
      }
    }
  }

  // Positive allowlist for `check`: it MUST call fetch against api.github.com
  // and MUST NOT call anything else. Responses are canned — this is a destination
  // check, not a live GitHub integration (api.github.com rate-limits shared CI IPs).
  for (const cmd of githubOnly) {
    const cwd = mkdtempSync(join(tmpdir(), `ts-egress-${cmd}-`));
    const logPath = join(cwd, 'egress.log');
    writeFileSync(logPath, '');
    const ran = spawnCli(compiled.cli, [cmd, CHECK_URL_GITHUB, '--json'], {
      cwd,
      allow: ALLOW_HOST,
      logPath,
    });
    if (ran.error) {
      problems.push(`${cmd}: spawn failed: ${ran.error.message}`);
      continue;
    }
    const foreign = ran.log.filter((e) => e.host && e.host !== ALLOW_HOST);
    if (foreign.length > 0) {
      problems.push(
        `${cmd} reached a host other than ${ALLOW_HOST}: ${foreign.map((e) => e.host).join(', ')}`,
      );
    }
    const toGithub = ran.log.filter((e) => e.host === ALLOW_HOST);
    if (toGithub.length === 0) {
      problems.push(`${cmd} produced a verdict without reaching ${ALLOW_HOST}`);
    }
    const body = parseJson(ran.stdout);
    if (!body || body.verdict !== 'COMPLETE') {
      problems.push(
        `${cmd} against a GitHub run URL produced ${body ? body.verdict : 'non-JSON'} (exit ${ran.status}), expected COMPLETE`,
      );
    } else if (ran.status !== 0) {
      problems.push(`${cmd} COMPLETE but exit ${ran.status}, expected 0`);
    }

    // Pointed anywhere else: must not succeed, must not fetch that host.
    const elseLog = join(cwd, 'elsewhere.log');
    writeFileSync(elseLog, '');
    const elseRan = spawnCli(compiled.cli, [cmd, CHECK_URL_ELSEWHERE, '--json'], {
      cwd,
      allow: ALLOW_HOST,
      logPath: elseLog,
    });
    const elseHosts = elseRan.log.map((e) => e.host).filter(Boolean);
    if (elseHosts.includes('example.com')) {
      problems.push(`${cmd} fetched example.com when pointed at ${CHECK_URL_ELSEWHERE}`);
    }
    if (elseRan.status === 0) {
      problems.push(`${cmd} exited 0 when pointed at ${CHECK_URL_ELSEWHERE} — must fail if pointed anywhere else`);
    }

    // `check <url> --claims`: the same row, the same one host. Claim mapping is templates over
    // text, so it adds no destination; this run is what holds that to be true.
    if (cmd === 'check') {
      const claimsLog = join(cwd, 'claims.log');
      writeFileSync(claimsLog, '');
      // Cites the run, so the one outcome claim is tied to it and can be SUPPORTED (exit 0).
      const claimsRan = spawnCli(compiled.cli, [cmd, CHECK_URL_GITHUB, '--claims', `The workflow passed: ${CHECK_URL_GITHUB}`, '--json'], {
        cwd,
        allow: ALLOW_HOST,
        logPath: claimsLog,
      });
      const claimsForeign = claimsRan.log.filter((e) => e.host && e.host !== ALLOW_HOST);
      const claimsBody = parseJson(claimsRan.stdout);
      if (claimsRan.error) problems.push(`check --claims: spawn failed: ${claimsRan.error.message}`);
      else if (claimsForeign.length) problems.push(`check --claims reached a host other than ${ALLOW_HOST}: ${claimsForeign.map((e) => e.host).join(', ')}`);
      else if (!claimsRan.log.some((e) => e.host === ALLOW_HOST)) problems.push(`check --claims produced a record without reaching ${ALLOW_HOST}`);
      else if (!claimsBody || !claimsBody.record || claimsBody.record.schema !== 'dev.trustshell.action-evidence/0.1-draft') {
        problems.push(`check --claims produced ${JSON.stringify(claimsRan.stdout.trim().slice(0, 120))} (exit ${claimsRan.status}), expected an action-evidence record`);
      } else if (claimsRan.status !== 0) problems.push(`check --claims supported its one claim but exited ${claimsRan.status}, expected 0`);

      // `check <url> --claims --guided` (EXPERIMENTAL) reads every check on the commit: more
      // requests, still the one host. It must actually read them, or this run proves nothing.
      const guidedLog = join(cwd, 'guided.log');
      writeFileSync(guidedLog, '');
      const guidedRan = spawnCli(compiled.cli, [cmd, CHECK_URL_GITHUB, '--claims', 'All checks pass.', '--guided', '--json'], { cwd, allow: ALLOW_HOST, logPath: guidedLog });
      const guidedForeign = guidedRan.log.filter((e) => e.host && e.host !== ALLOW_HOST);
      const guidedBody = parseJson(guidedRan.stdout);
      const guidedClaim = guidedBody?.record?.claims?.find((c) => c.template === 'ci.all_checks_pass');
      if (guidedRan.error) problems.push(`check --claims --guided: spawn failed: ${guidedRan.error.message}`);
      else if (guidedForeign.length) problems.push(`check --claims --guided reached a host other than ${ALLOW_HOST}: ${guidedForeign.map((e) => e.host).join(', ')}`);
      else if (!guidedBody?.record?.observation?.commit_checks) problems.push(`check --claims --guided produced no commit checks (exit ${guidedRan.status})`);
      else if (guidedRan.log.filter((e) => e.host === ALLOW_HOST).length <= 2) problems.push('check --claims --guided made no request beyond the run and its jobs');
      else if (guidedClaim?.status !== 'SUPPORTED' || guidedRan.status !== 0) problems.push(`check --claims --guided: "All checks pass." was ${guidedClaim?.status} with exit ${guidedRan.status}, expected SUPPORTED and 0`);
    }
  }

  // `check "<sentence>"`: the published row says the backend's /api/v1/classify and nothing else.
  // Required, so deleting the row cannot turn this into a vacuous pass.
  const sentenceRows = classes[0].c.other.filter((cmd) => SENTENCE_ROW.test(cmd));
  if (sentenceRows.length === 0) {
    problems.push('the egress table has no `check "<sentence>"` row, so the sentence form is held to no claim');
  } else {
    const cwd = mkdtempSync(join(tmpdir(), 'ts-egress-sentence-'));
    const logPath = join(cwd, 'egress.log');
    writeFileSync(logPath, '');
    const ran = spawnCli(compiled.cli, ['check', SENTENCE], {
      cwd,
      allow: SENTENCE_HOST,
      logPath,
      extraEnv: { TRUSTSHELL_API_URL: `https://${SENTENCE_HOST}` },
    });
    const foreign = ran.log.filter((e) => e.host !== SENTENCE_HOST);
    const offPath = ran.log.filter((e) => e.host === SENTENCE_HOST && !String(e.dest).endsWith('/api/v1/classify'));
    const sent = ran.log.filter((e) => e.host === SENTENCE_HOST).map((e) => String(e.body || ''));
    if (ran.error) problems.push(`check "<sentence>": spawn failed: ${ran.error.message}`);
    else if (foreign.length) problems.push(`check "<sentence>" reached ${foreign.map((e) => e.dest).join(', ')}`);
    else if (offPath.length) problems.push(`check "<sentence>" called a backend path other than /api/v1/classify: ${offPath.map((e) => e.dest).join(', ')}`);
    else if (sent.length !== 1) problems.push(`check "<sentence>" made ${sent.length} classify calls, expected 1`);
    else if (sent[0].includes(SENTENCE_EMAIL)) problems.push('check "<sentence>" sent a pasted email address unscrubbed');
    else if (!sent[0].includes('Paris is the capital of France.')) problems.push(`check "<sentence>" did not send the claim itself: ${sent[0].slice(0, 120)}`);
    else if (ran.status !== 2) problems.push(`check "<sentence>" got not-checked but exited ${ran.status}, expected 2`);
  }

  // SEC F3: OFFLINE=1 sends nothing from `check` (both forms) or `verify`. No host is allowed, so
  // any fetch/http/https call is logged and refused, and the log must stay empty.
  for (const [what, args] of [
    ['check "<sentence>"', ['check', SENTENCE]],
    ['check <github run url>', ['check', CHECK_URL_GITHUB]],
    ['check <github run url> --claims', ['check', CHECK_URL_GITHUB, '--claims', 'All tests pass.']],
    ['check <github run url> --claims --guided', ['check', CHECK_URL_GITHUB, '--claims', 'All checks pass.', '--guided']],
    ['verify "<claim>"', ['verify', SENTENCE]],
  ]) {
    const cwd = mkdtempSync(join(tmpdir(), 'ts-egress-offline-'));
    const logPath = join(cwd, 'egress.log');
    writeFileSync(logPath, '');
    const ran = spawnCli(compiled.cli, args, { cwd, allow: '', logPath, extraEnv: { OFFLINE: '1' } });
    if (ran.error) problems.push(`OFFLINE=1 ${what}: spawn failed: ${ran.error.message}`);
    else if (ran.log.length) problems.push(`OFFLINE=1 ${what} reached the network: ${ran.log.map((e) => `${e.kind} ${e.dest}`).join('; ')}`);
    else if (!/not-checked|NOT_CHECKED/.test(ran.stdout)) problems.push(`OFFLINE=1 ${what} printed ${JSON.stringify(ran.stdout.trim().slice(0, 120))}, expected NOT_CHECKED`);
    else if (ran.status !== 2) problems.push(`OFFLINE=1 ${what} exited ${ran.status}, expected 2`);
  }

  try {
    rmSync(outDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }

  if (problems.length) failed(problems.map((p) => `  ${p}`));

  console.log('VERIFIED');
  console.log(
    `no-network: ${none.join(', ')} produced their verdicts with fetch/http/https stubbed to throw; ${githubOnly.join(', ')} reached ${ALLOW_HOST} and failed when pointed at example.com; check <url> --claims (and --guided) reached only ${ALLOW_HOST}; check "<sentence>" reached only /api/v1/classify, once, with a pasted email removed; with OFFLINE=1, check (both forms) and verify made zero network calls and exited 2 NOT_CHECKED, and so did check <url> --claims (and --guided)`,
  );
  process.exit(EXIT_VERIFIED);
}

module.exports = {
  EXIT_VERIFIED,
  EXIT_FAILED,
  EXIT_NOT_CHECKED,
  parseEgressTable,
  classify,
  extractHost,
  installStubs,
  NONE_PINNED,
  NONE_RUNS,
  DOC_PATHS,
  ALLOW_HOST,
};

if (require.main === module && process.env.TRUSTSHELL_EGRESS_PRELOAD !== '1') {
  try {
    main();
  } catch (err) {
    console.log('NOT CHECKED');
    console.error(err && err.stack ? err.stack : String(err));
    process.exit(EXIT_NOT_CHECKED);
  }
}
