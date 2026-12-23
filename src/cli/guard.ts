/**
 * `trustshell guard`, `trustshell run`, and the gate in front of every other command.
 * ----------------------------------------------------------------------------------
 * EGRESS: none. Reads `~/.trustshell/policy.json` (or TRUSTSHELL_HOME) and appends one record per decision to
 * `guard-receipts.jsonl` beside it.
 *
 * `trustshell run --tool <name> [--class read|other|post|spend] [--amount <n>] -- <command> [args...]` is the
 * enforced path: the decision is recorded BEFORE the command starts, a denied command never starts, and an
 * allowed one is started by this process, which then records its exit code. That is all it sees.
 * With `--sandbox` (or always, once the owner sets `run.require_sandbox`) the allowed command starts instead in a
 * disposable mission container (src/sandbox/run.ts), never on this host; its files come back only through the
 * airlock and `trustshell sandbox promote`.
 *
 * The gate: while a policy file exists, every other trustshell command must be listed as `tool:<command>` (or
 * `tool`) before it runs. `help`, `version`, `guard` and `run` always run: the person can always read and
 * change the rules, and `run` makes its own decision.
 */
import type { ParsedArgs } from './index';
import { createHash } from 'node:crypto';
import { basename, join, resolve } from 'node:path';
import { cleanCodePoints } from '../lib/action-evidence';
import { learnExecutes } from '../learn/cli';
import {
  GUARD_DOES_NOT_COVER,
  GUARD_RECEIPTS_FILE,
  INTERPRETER_NAMES,
  POLICY_FILE,
  SIGNATURE_DOES_NOT_VERIFY,
  TOOL_CLASSES,
  appendRecord,
  defaultPolicy,
  guardDecide,
  homeShadowWarning,
  interpreterCheck,
  isInterpreter,
  isPolicyAction,
  nodeGuardFs,
  nonceHighWater,
  loadPolicy,
  parsePolicy,
  policySha256,
  policySigner,
  readLedger,
  renderPolicyDocument,
  requirePolicy,
  resolveExecutable,
  resolveScript,
  trustshellHome,
  type AssuranceScope,
  type GuardRecord,
  type GuardRequest,
  type LocalPolicy,
  type PolicyDocument,
  type ToolClass,
} from '../lib/guardrails';
import { ownFingerprint, signValue, signingKey } from '../lib/install-key';
import { MissionRefused, nodeExec, RUNTIMES, type Exec, type Runtime } from '../sandbox/mission';
import { runSandboxed } from '../sandbox/run';
import {
  AUTONOMY_FILE,
  DEFAULT_AUTONOMY,
  LEVEL_MEANS,
  evidenceFromRecordFile,
  levelState,
  measured,
  readAutonomy,
  recordAutonomyEvent,
  type AutonomyRecord,
} from '../lib/autonomy';

type IO = { out: (s: string) => void; err: (s: string) => void };

/** Exit code for an action the policy denied. Never 0, and distinct from a VETO (1). */
export const EXIT_REFUSED = 5;

export const NEVER_GUARDED = new Set(['help', 'version', 'guard', 'run']);

/** The scope a CLI-gate record states. */
export const CLI_SCOPE: AssuranceScope = {
  mediated: ['whether this trustshell command was allowed to start, checked against the owner policy before it started'],
  not_mediated: [
    'what the command does once started; its network calls are the fixed ones in `trustshell --help`, not checked per host',
    'anything run without trustshell',
  ],
};

export const RUN_SCOPE: AssuranceScope = {
  mediated: ['the decision to start this command through `trustshell run`, checked against the owner policy before it started', 'the exit code of the process `trustshell run` started'],
  not_mediated: ['what the command did after it started: files, network, child processes', 'commands run without `trustshell run`'],
};

/** `trustshell run --sandbox` (C2): the command runs in a disposable mission container (src/sandbox/run.ts). */
export const SANDBOX_RUN_SCOPE: AssuranceScope = {
  mediated: [
    'the decision to start this command through `trustshell run --sandbox`, checked against the owner policy before it started',
    'that it starts only in a disposable container whose profile (no network, the current directory read-only, one outbox, limits) is read back from docker inspect first, and that the container is removed',
    'the exit code docker reported',
  ],
  not_mediated: [
    'how the container holds against a hostile command: not tested',
    'what the command read from the current directory and wrote to its outbox: those files stay in quarantine until `trustshell sandbox promote`',
    'commands run without `trustshell run`',
  ],
};

export const POLICY_SCOPE: AssuranceScope = {
  mediated: ['that the policy in force was changed through trustshell (guard or bundle import), and its hash before and after'],
  not_mediated: ['an edit made to policy.json by hand or by another program: the guard reads the file, it does not know who wrote it'],
};

/** Record that the policy in force changed. A rule change is never silent (Lane D, 2026-10-21). */
export function recordPolicyChange(dir: string, via: string, before: string | null, after: PolicyDocument): GuardRecord {
  const sha = policySha256(after.policy);
  return appendRecord(dir, {
    kind: 'policy-change',
    requested: { action: 'policy-change', tool: 'guard', class: 'other' },
    authorized: { decision: 'ALLOWED', reasons: [], policy_sha256: sha, policy_nonce: after.policy.nonce, policy_signed_by: policySigner(after) },
    executed: null,
    assurance_scope: POLICY_SCOPE,
    change: { via, before_sha256: before, after_sha256: sha },
  });
}

export const CHECK_SCOPE: AssuranceScope = {
  mediated: ['a decision only: `guard check` runs nothing'],
  not_mediated: ['whether the caller obeyed the decision', 'what the caller did afterwards'],
};

/** PURE. What a parsed command is, as the gate weighs it, and any reason it must be denied whatever the policy says. */
export function plannedAction(args: ParsedArgs): { req: GuardRequest; refuse?: string } {
  const req: GuardRequest = { tool: args.command, class: 'other' };
  if (args.command === 'init' && args.pai && !args.dryRun) {
    return { req, refuse: 'init --pai spawns scripts/init-pai.mjs, whose effects the guard cannot see, so it is denied while a policy is in force' };
  }
  const executes = args.command === 'learn' ? learnExecutes(args.learnArgv ?? []) : null;
  if (executes) {
    return { req, refuse: `${executes} runs a stored command through a shell, whose effects the guard cannot see, so it is denied while a policy is in force` };
  }
  return { req };
}

/** Run `inner` under the policy, if there is one. No policy file: `inner` runs exactly as before. */
export async function runGuarded(args: ParsedArgs, inner: () => Promise<number>, io: IO, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  if (args.error || NEVER_GUARDED.has(args.command)) return inner();
  const shadow = homeShadowWarning(env);
  if (shadow) io.err(shadow);
  const { req, refuse } = plannedAction(args);
  const dir = trustshellHome(env);
  const g = guardDecide(dir, req, CLI_SCOPE, { extraReasons: refuse ? [refuse] : [] });
  if (!g) {
    // No policy. Default: run `inner` exactly as before (C9 warn-and-allow). Opt-in TRUSTSHELL_REQUIRE_POLICY:
    // fail closed, the same NOT_CHECKED-and-refuse `trustshell run` already does for an absent policy.
    if (requirePolicy(env)) {
      io.err(`NOT_CHECKED no policy at ${join(dir, POLICY_FILE)} and TRUSTSHELL_REQUIRE_POLICY is set: nothing was run. trustshell guard init writes one.`);
      return EXIT_REFUSED;
    }
    return inner();
  }
  if (g.decision.decision === 'DENIED') {
    io.err(`DENIED by the owner policy (${g.loaded.path}), record ${g.record.seq}:`);
    for (const r of g.decision.reasons) io.err(`  - ${r}`);
    io.err('Nothing was run. trustshell guard show prints the policy.');
    return EXIT_REFUSED;
  }
  return inner();
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/**
 * The card `trustshell run` prints: the five things a reader must keep apart. `doc` is the policy the decision
 * was made under: with it, a signature that does not verify reads as such instead of as "unsigned". `own` is
 * this install's key: a signature that verifies under any OTHER key read "owner-signed" until 2026-10-22, so a
 * policy anyone self-signed was called the owner's (GUARD_AUTHORITY_CONCLUSION, case 2).
 */
export function formatRunCard(decision: GuardRecord, outcome: GuardRecord | null, doc: PolicyDocument | null = null, own: string | null = null): string {
  const d = decision;
  const by = d.authorized.policy_signed_by;
  const signed = by ? (by === own ? 'owner-signed' : `signed by ${by.slice(0, 16)}…, NOT this install's key`) : doc?.signature ? SIGNATURE_DOES_NOT_VERIFY : 'unsigned';
  const ex = outcome?.executed;
  const executed =
    ex && ex !== 'not run'
      ? ex.exit_code === null && ex.signal === null
        ? `could not start (${ex.start_error ?? 'unknown error'})`
        : `started; exited ${ex.exit_code ?? `on signal ${ex.signal}`} after ${ex.duration_ms} ms`
      : 'not run';
  const exe = d.requested.executable;
  const pinnedExe = exe !== undefined && (doc?.policy.executables ?? []).some((p) => p.tool === exe);
  const identity =
    exe === undefined
      ? []
      : [
          pinnedExe
            ? `  executable identity   pinned by path+sha256: only that file starts (a substitute, a planted PATH entry or a repointed symlink is refused)`
            : `  executable identity   name-only (weaker): any file named ${exe} that resolves first would start; pin it with trustshell guard allow tool:${exe} --exe <path>`,
        ];
  return [
    `trustshell run  —  ${d.authorized.decision}`,
    `  requested             ${d.requested.action}${d.requested.executable ? ` (starts ${d.requested.executable})` : ''}${d.requested.amount_raw ? ` amount ${d.requested.amount_raw}` : ''}; --class is the caller's label`,
    `  authorized            ${d.authorized.decision}${d.authorized.reasons.length ? `: ${d.authorized.reasons.join('; ')}` : ''} (policy ${String(d.authorized.policy_sha256).slice(0, 12)}…, nonce ${d.authorized.policy_nonce}, ${signed})`,
    ...identity,
    `  executed              ${executed}`,
    '  independently observed  nothing: no outside party watched this command',
    `  unknown               ${d.assurance_scope.not_mediated.join('; ')}`,
    `  records               ${d.seq}${outcome ? ` and ${outcome.seq}` : ''} in ${GUARD_RECEIPTS_FILE}`,
  ].join('\n');
}

export interface Spawner {
  (cmd: string, args: string[]): { status: number | null; signal: string | null; error?: string };
}

const nodeSpawner: Spawner = (cmd, args) => {
  const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
  const r = spawnSync(cmd, args, { stdio: 'inherit', windowsHide: true });
  return { status: r.status, signal: r.signal ?? null, error: r.error ? ((r.error as NodeJS.ErrnoException).code ?? r.error.message) : undefined };
};

export const RUN_USAGE =
  'trustshell run --tool <name> [--class read|other|post|spend] [--amount <n>] [--sandbox [--runtime runc|runsc]] [--json] -- <command> [args...]';

/**
 * Windows PowerShell drops a bare `--` before it reaches npm's `trustshell.ps1` shim, so the documented
 * `run --tool git -- git status` arrived as `run --tool git git status` and failed "unexpected git" with no
 * hint (stranger walk, 2026-10-23, PS 5.1). Quoted, or through the `.cmd` shim, the `--` survives.
 */
/** Windows starts only real executables without a shell, and `run` never uses a shell: that would let arguments start other commands. */
export const RUN_WINDOWS_SHIM = "On Windows a .cmd shim such as npm or npx cannot be started directly. Start the script it wraps instead: pin it, then trustshell run --tool node '--' node <script>.";

export const RUN_POWERSHELL = "In Windows PowerShell write the -- quoted, '--' (trustshell run --tool git '--' git status), or call trustshell.cmd: PowerShell drops a bare -- before trustshell sees it.";

const isHelp = (a: string | undefined) => a === '--help' || a === '-h' || a === 'help';

/** `trustshell run`. The command's own output goes to the terminal; the card goes to stderr (or --json to stdout). */
export function runRun(argv: string[], io: IO, env: NodeJS.ProcessEnv = process.env, spawn: Spawner = nodeSpawner, sandboxExec: Exec = nodeExec): number {
  const dash = argv.indexOf('--');
  const opts = dash === -1 ? argv : argv.slice(0, dash);
  const command = dash === -1 ? [] : argv.slice(dash + 1);
  if (opts.some((a) => a === '--help' || a === '-h')) {
    io.out(`${RUN_USAGE}\n${RUN_POWERSHELL}`);
    return 0;
  }
  // No `--` at all: a word that is not an option is the command, written without its separator. Still refused.
  const noDash = (m: string) => runUsage(io, dash === -1 ? `${m}: run needs -- before the command. ${RUN_POWERSHELL}` : m);
  let tool: string | undefined;
  let cls: ToolClass = 'other';
  let amount: string | undefined;
  let json = false;
  let sandbox = false;
  let runtime: Runtime | undefined;
  for (let i = 0; i < opts.length; i += 1) {
    const a = opts[i] as string;
    const v = opts[i + 1];
    if (a === '--json') json = true;
    else if (a === '--sandbox') sandbox = true;
    else if (a === '--runtime') {
      if (!(RUNTIMES as readonly string[]).includes(v ?? '')) return runUsage(io, `--runtime takes ${RUNTIMES.join(' or ')}`);
      runtime = v as Runtime;
      i += 1;
    } else if ((a === '--tool' || a === '--class' || a === '--amount') && v !== undefined && !v.startsWith('-')) {
      if (a === '--tool') tool = v;
      else if (a === '--amount') amount = v;
      else if ((TOOL_CLASSES as readonly string[]).includes(v)) cls = v as ToolClass;
      else return runUsage(io, `--class takes ${TOOL_CLASSES.join(', ')}`);
      i += 1;
    } else return a.startsWith('-') ? runUsage(io, `unexpected ${a}`) : noDash(`unexpected ${a}`);
  }
  if (runtime && !sandbox) return runUsage(io, '--runtime chooses the container runtime for --sandbox, and --sandbox was not given');
  if (!tool || !/^[A-Za-z0-9_.:-]{1,128}$/.test(tool)) return runUsage(io, 'run needs --tool <name> (letters, digits, _ . : -)');
  if (!command.length || !command[0]) return runUsage(io, dash === -1 ? `run needs -- and then the command. ${RUN_POWERSHELL}` : 'run needs the command after --');

  const dir = trustshellHome(env);
  const shadow = homeShadowWarning(env);
  if (shadow) io.err(shadow);
  // The tool label must BE the executable that would start: with only tool:inspect allowed,
  // `run --tool inspect -- node anything.js` used to run node (Lane D, 2026-10-21). The guard bounds which
  // executable starts, not what that executable then does (a script, its arguments).
  const executable = basename(String(command[0])).replace(/\.(exe|cmd|bat|com)$/i, '').toLowerCase();
  const mismatch = executable !== tool.toLowerCase() ? [`the command starts ${executable}, not ${tool}: run allows an executable only by its own name`] : [];
  // C5: an interpreter starts only with a script the policy pins. The file it would open is hashed here; whether that
  // hash is pinned is decided under the policy lock. An inline, stdin, module or loader form is refused outright.
  const c5 = interpreterCheck(executable, command.slice(1), env);
  // #679: resolve the actual file command[0] would start (through PATH and symlinks) and hash it, so a pinned tool is
  // matched against the real executable, not just its basename. A tool with no pin stays name-only (decided below).
  // ponytail: only a PINNED tool is hashed — a cheap policy peek avoids reading a large interpreter binary on every
  // name-only run. A pin added in the microsecond between this peek and the decision's own load only fails closed.
  const peek = loadPolicy(dir);
  const isPinned = peek.state === 'ok' && (peek.doc.policy.executables ?? []).some((p) => p.tool === executable);
  const exe = isPinned ? resolveExecutable(String(command[0]), env) : ({ ok: false, why: 'name-only: the tool is not pinned, so its executable is not hashed' } as const);
  const req: GuardRequest = {
    tool,
    class: cls,
    executable,
    command_sha256: sha256(JSON.stringify(command)),
    ...(amount !== undefined ? { amount_raw: amount } : {}),
    ...(c5.script ? { script: c5.script } : {}),
    ...(exe.ok ? { executable_file: { path: exe.path, sha256: exe.sha256 } } : {}),
    sandbox,
  };
  const g = guardDecide(dir, req, sandbox ? SANDBOX_RUN_SCOPE : RUN_SCOPE, { extraReasons: [...mismatch, ...c5.reasons] });
  if (!g) {
    io.err(`NOT_CHECKED no policy at ${join(dir, POLICY_FILE)}: nothing is authorized, so nothing was run. trustshell guard init writes one.`);
    return 2;
  }
  // Read before anything starts: an unreadable key must not throw after the command ran. No key, no owner.
  let own: string | null = null;
  try {
    own = ownFingerprint(dir);
  } catch {
    /* not a key: no signature is this install's */
  }
  if (g.decision.decision === 'DENIED') {
    (json ? io.out : io.err)(json ? JSON.stringify({ decision: g.record, outcome: null }, null, 2) : formatRunCard(g.record, null, g.loaded.state === 'ok' ? g.loaded.doc : null, own));
    return EXIT_REFUSED;
  }
  if (sandbox) return runInSandbox(dir, g, own, json, io, command, runtime ?? 'runc', sandboxExec);
  const t0 = Date.now();
  // #679: when the tool is pinned, the decision above already proved the resolved file matches the pin, so start that
  // exact resolved path — a PATH entry cannot be re-pointed between the check and the spawn. Name-only (unpinned)
  // keeps the legacy behaviour: spawn command[0] verbatim.
  const pol = g.loaded.state === 'ok' ? g.loaded.doc.policy : null;
  const pinnedExe = exe.ok && (pol?.executables ?? []).some((p) => p.tool === executable);
  const r = spawn(pinnedExe ? (exe as { path: string }).path : command[0], command.slice(1));
  const outcome = appendRecord(dir, {
    kind: 'outcome',
    requested: g.record.requested,
    authorized: g.record.authorized,
    executed: { exit_code: r.status, signal: r.signal, duration_ms: Date.now() - t0, ...(r.error ? { start_error: r.error } : {}) },
    assurance_scope: RUN_SCOPE,
  });
  (json ? io.out : io.err)(json ? JSON.stringify({ decision: g.record, outcome }, null, 2) : formatRunCard(g.record, outcome, g.loaded.state === 'ok' ? g.loaded.doc : null, own));
  if (r.error === 'ENOENT' && process.platform === 'win32') io.err(RUN_WINDOWS_SHIM);
  return r.status ?? 3;
}

/** C2: Guard has ALLOWED the command; it starts only in a mission container, never on this host. */
function runInSandbox(
  dir: string,
  g: NonNullable<ReturnType<typeof guardDecide>>,
  own: string | null,
  json: boolean,
  io: IO,
  command: string[],
  runtime: Runtime,
  exec: Exec,
): number {
  const doc = g.loaded.state === 'ok' ? g.loaded.doc : null;
  const t0 = Date.now();
  let sr: ReturnType<typeof runSandboxed>;
  try {
    sr = runSandboxed({ home: dir, cwd: process.cwd(), runtime, command }, exec);
  } catch (e) {
    if (!(e instanceof MissionRefused)) {
      io.err(`ERROR: the sandbox mission failed: ${(e as Error).message}. No outcome was recorded, and nothing came back from the container.`);
      return 1;
    }
    const outcome = appendRecord(dir, { kind: 'outcome', requested: g.record.requested, authorized: g.record.authorized, executed: 'not run', assurance_scope: SANDBOX_RUN_SCOPE });
    if (json) io.out(JSON.stringify({ decision: g.record, outcome, sandbox: { refused: e.message } }, null, 2));
    else io.err(`${formatRunCard(g.record, outcome, doc, own)}\nREFUSED: ${e.message}\nNothing was run, on this host or in a container.`);
    return 3;
  }
  const outcome = appendRecord(dir, {
    kind: 'outcome',
    requested: g.record.requested,
    authorized: g.record.authorized,
    executed: { exit_code: sr.exit_code, signal: sr.timed_out ? 'timeout' : null, duration_ms: Date.now() - t0 },
    assurance_scope: SANDBOX_RUN_SCOPE,
  });
  if (json) io.out(JSON.stringify({ decision: g.record, outcome, sandbox: sr }, null, 2));
  else {
    const held = sr.candidates.filter((c) => c.status === 'quarantined').length;
    io.err(
      [
        formatRunCard(g.record, outcome, doc, own),
        `  sandbox               mission ${sr.mission_id} on ${runtime}: the container is removed; its terminal output is not shown (hashed in the receipt)`,
        `  outbox                ${held} in quarantine, ${sr.candidates.length - held} refused by the airlock; nothing promoted`,
        `  passport              ${sr.passport_path}`,
        `  next                  trustshell sandbox promote ${sr.mission_id}   (the owner step: promote, revoke the mission token, sign the receipt)`,
      ].join('\n'),
    );
  }
  return sr.exit_code ?? 3;
}

/** A usage error names only the command it is about: guard's errors printed run's usage first. */
function runUsage(io: IO, m: string): number {
  io.err(`error: ${m}\n${RUN_USAGE}`);
  return 2;
}

function guardUsage(io: IO, m: string): number {
  io.err(`error: ${m}\n${GUARD_USAGE}`);
  return 2;
}

export const GUARD_USAGE = `trustshell guard init [--force] [--days N]
trustshell guard show [--json]
trustshell guard check --tool <name> [--class read|other|post|spend] [--amount <n>] [--json]
trustshell guard allow <action> · guard deny <action>      (spend | post | tool | tool:<name>)
trustshell guard allow|deny tool:<interpreter> --script <path>   (pin or unpin one script by sha256: ${INTERPRETER_NAMES})
trustshell guard allow|deny tool:<name> --exe <path>   (pin or unpin the tool's executable by path+sha256: only that file starts)
trustshell guard limit per-tx|daily|total <n> · guard expire <days> · guard kill · guard sign
trustshell guard require-sandbox on|off      (on: trustshell run refuses without --sandbox)
trustshell guard level [--json] · guard level shadow|enforce|off · guard level after L1|L2|L3 <n>
trustshell guard level record <record.json> [--json] · guard level revoke      (SHADOW by default)
trustshell guard hook-settings --for claude|codex [--out <new file>]      (Guard before every tool call an agent makes)`;

/** The disclaimer every `guard level` reading carries. */
export const LEVEL_IS_NOT =
  'Local guardrails for cooperative agents, not a security boundary: anything running as you can edit the policy or autonomy.jsonl, or hand guard level record a record.json it made up (a record is unsigned).';

function runLine(p: LocalPolicy): string {
  return p.run?.require_sandbox
    ? 'run         --sandbox required: a plain trustshell run is denied (run.require_sandbox; guard require-sandbox off)'
    : 'run         plain trustshell run allowed (guard require-sandbox on makes it require --sandbox)';
}

function autonomyLine(p: LocalPolicy): string {
  const a = p.autonomy;
  if (!a) return 'autonomy    off (trustshell guard level shadow turns it on)';
  return `autonomy    ${a.mode === 'shadow' ? 'SHADOW: the level is computed and recorded, and Guard allows exactly what the policy allows' : 'ENFORCE: the level can also refuse; it never allows what the policy does not list'}`;
}

/** `guard level`, `guard level record <file>`, `guard level revoke`: the ones that do not change the policy. */
function runLevel(words: string[], json: boolean, io: IO, dir: string, p: LocalPolicy): number {
  const [sub] = words;
  const config = p.autonomy;
  if (!config) {
    (sub ? io.err : io.out)(autonomyLine(p));
    return sub ? 2 : 0;
  }
  const fs = nodeGuardFs();
  const path = join(dir, AUTONOMY_FILE);
  if (sub === 'record' || sub === 'revoke') {
    let ev: Parameters<typeof recordAutonomyEvent>[3];
    if (sub === 'revoke') {
      if (words.length !== 1) return guardUsage(io, 'guard level revoke takes nothing');
      ev = { kind: 'revocation', via: 'guard level revoke' };
    } else {
      if (words.length !== 2) return guardUsage(io, 'guard level record takes one record.json, as trustshell check <runUrl> --claims-file <path> --out <dir> writes it');
      const file = words[1] as string;
      let text: string;
      try {
        const nfs = require('node:fs') as typeof import('node:fs');
        // A record of the 200 claims `check` reads at most is well under this.
        if (nfs.statSync(file).size > 4 * 1024 * 1024) throw new Error('it is over 4 MB');
        text = nfs.readFileSync(file, 'utf8');
      } catch (e) {
        io.err(`not recorded: cannot read ${file}: ${(e as Error).message}`);
        return 2;
      }
      const e = evidenceFromRecordFile(text, p.subject);
      if (!e.ok) {
        io.err(`not recorded: ${e.error}`);
        return 2;
      }
      ev = e.event;
    }
    const r = recordAutonomyEvent(dir, fs, config, ev);
    if (!r.ok) {
      io.err(`not recorded: ${r.error}`);
      return 2;
    }
    if (json) {
      io.out(JSON.stringify(r.added, null, 2));
      return 0;
    }
    const first = r.added[0] as AutonomyRecord;
    const lines: string[] = [];
    if (first.kind === 'evidence') {
      const t = first.tally;
      lines.push(`recorded ${first.run} for ${p.subject}: ${first.outcome} (${t.SUPPORTED} SUPPORTED, ${t.CONTRADICTED} CONTRADICTED, ${t.NOT_CHECKED} NOT_CHECKED), record ${first.seq}`);
      if (first.outcome === 'NOT_CHECKED') lines.push('  counts for nothing: a record counts only when every claim is SUPPORTED on a complete run');
      else if (first.outcome === 'SUPPORTED' && r.after.supported <= r.before.supported && r.added.length === 1) {
        lines.push(r.before.needed === null ? '  L3 is the highest level' : `  does not count: ${first.commit} was already counted`);
      }
    } else lines.push(`recorded the revocation, record ${first.seq}`);
    const ch = r.added.find((a) => a.kind === 'level-change');
    if (ch && ch.kind === 'level-change') lines.push(`level       L${ch.from} -> L${ch.to}: ${ch.reason}`);
    else if (r.after.needed !== null) lines.push(`level       L${r.after.level}; L${r.after.level + 1} after ${r.after.needed}, ${r.after.supported} so far`);
    if (config.mode === 'shadow') lines.push('            SHADOW: nothing Guard allows has changed');
    io.out(lines.join('\n'));
    return 0;
  }
  if (sub !== undefined) return guardUsage(io, 'guard level takes shadow, enforce, off, after, record or revoke');
  const reading = readAutonomy(fs.exists(path) ? fs.read(path) : '');
  const s = levelState(reading, config);
  const m = measured(reading);
  if (json) {
    io.out(JSON.stringify({ subject: p.subject, ...config, ...s, measured: m, records: reading.records.length, breaks: reading.breaks, is_not: LEVEL_IS_NOT }, null, 2));
  } else {
    io.out(
      [
        autonomyLine(p),
        `subject     ${p.subject}`,
        `level       ${LEVEL_MEANS[s.level]}`,
        `why         ${s.reason}`,
        `next        ${s.needed === null ? (s.chain === 'BROKEN' ? 'none while autonomy.jsonl is BROKEN' : 'none: L3 is the highest') : `L${s.level + 1} after ${s.needed} Inspect records SUPPORTED in full, one per commit; ${s.supported} so far since the last change`}`,
        'falls       one level on a CONTRADICTED record or a refused out-of-lane attempt; to L0 on guard level revoke or guard kill',
        `measured    ${m.decisions} Guard decision${m.decisions === 1 ? '' : 's'}: the level would have refused ${m.earned_denied} of the ${m.fixed_allowed} the policy allowed`,
        `records     ${reading.records.length} in ${AUTONOMY_FILE}, chain ${reading.verdict}${reading.breaks.length ? ': ' + reading.breaks.slice(0, 3).join('; ') : ''}`,
        '',
        LEVEL_IS_NOT,
      ].join('\n'),
    );
  }
  return reading.verdict === 'BROKEN' ? 1 : 0;
}

function showLines(doc: PolicyDocument, path: string, ledgerText: string, defaulted: string[]): string[] {
  const p = doc.policy;
  const l = readLedger(ledgerText, undefined, undefined, policySha256(p));
  const spent = l.spent === null ? 'UNKNOWN (ledger BROKEN)' : `${l.spent.today} in the last 24 h, ${l.spent.total} under this policy`;
  const signer = policySigner(doc);
  return [
    `policy      ${path}  (sha256 ${policySha256(p).slice(0, 16)}…, nonce ${p.nonce}, ${signer ? `signed by ${signer.slice(0, 16)}…` : doc.signature ? SIGNATURE_DOES_NOT_VERIFY : 'unsigned'})`,
    `subject     ${cleanCodePoints(p.subject)}`, // policy.json is text someone else may have written (an imported, signed policy): print it as text
    `actions     ${p.actions.length ? p.actions.join(', ') : 'NONE: everything is denied'}  (anything unlisted is denied)`,
    `scripts     ${p.scripts?.length ? p.scripts.map((s) => `${s.tool} ${cleanCodePoints(s.path)} (sha256 ${s.sha256.slice(0, 12)}…)`).join('; ') : 'none pinned'}  (an allowed interpreter runs only these)`,
    `executables ${p.executables?.length ? p.executables.map((s) => `${s.tool} ${cleanCodePoints(s.path)} (sha256 ${s.sha256.slice(0, 12)}…)`).join('; ') : 'none pinned'}  (a pinned tool starts only this file; unpinned tools are name-only)`,
    'always      denied whatever the actions list: init --pai, learn check run, learn probe run (each starts a process the guard cannot see)',
    `limits      per_tx ${p.per_tx_raw} · daily ${p.daily_raw} · total ${p.total_raw} (smallest units)${defaulted.length ? `; left out, so 0: ${defaulted.join(', ')}` : ''}; allowed so far: ${spent}`,
    `expires     ${new Date(p.expires_at * 1000).toISOString()}`,
    runLine(p),
    autonomyLine(p),
    `records     ${l.count} in ${GUARD_RECEIPTS_FILE}, chain ${l.verdict}${l.breaks.length ? ': ' + l.breaks.slice(0, 3).join('; ') : ''}`,
    ...(l.verdict === 'BROKEN' ? ['            No amount is allowed while it is BROKEN. Keep the file as evidence and move it aside to start a new ledger.'] : []),
    '',
    'What this does not cover',
    ...GUARD_DOES_NOT_COVER.map((s) => `* ${s}`),
  ];
}

/**
 * PURE. The line `guard limit` (and `guard allow spend`) adds while a limit is still 0. An amount must fit all
 * three and 0 allows nothing, so `limit per-tx 100` alone still denied a spend of 50, and the printed
 * `per_tx 100 · daily 0 · total 0` did not say why (stranger walk, 2026-10-23). null once every limit is above 0.
 */
export function zeroLimitNote(p: LocalPolicy): string | null {
  const zero = (
    [
      ['per-tx', p.per_tx_raw],
      ['daily', p.daily_raw],
      ['total', p.total_raw],
    ] as const
  ).filter(([, v]) => v === '0').map(([k]) => k);
  if (!zero.length) return null;
  const names = zero.length === 1 ? zero[0] : `${zero.slice(0, -1).join(', ')} and ${zero[zero.length - 1]}`;
  return `note        an amount must fit all three limits, and 0 allows none: ${names} ${zero.length === 1 ? 'is' : 'are'} 0, so no amount passes yet (${zero.map((k) => `trustshell guard limit ${k} <n>`).join(', ')})`;
}

export function runGuard(argv: string[], io: IO, env: NodeJS.ProcessEnv = process.env): number {
  const fs = require('node:fs') as typeof import('node:fs');
  const dir = trustshellHome(env);
  const path = join(dir, POLICY_FILE);
  const [verb, ...rest] = argv;
  const json = rest.includes('--json');
  const words = rest.filter((w) => w !== '--json');
  const bad = (m: string) => guardUsage(io, m);
  if (isHelp(verb)) {
    io.out(GUARD_USAGE);
    return 0;
  }
  const write = (doc: PolicyDocument) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path, renderPolicyDocument(doc), { mode: 0o600 });
  };
  const ledgerText = () => (fs.existsSync(join(dir, GUARD_RECEIPTS_FILE)) ? fs.readFileSync(join(dir, GUARD_RECEIPTS_FILE), 'utf8') : '');

  switch (verb) {
    case 'init': {
      let days = 30;
      for (let i = 0; i < words.length; i += 1) {
        if (words[i] === '--force') continue;
        if (words[i] === '--days' && /^[1-9][0-9]{0,4}$/.test(words[i + 1] ?? '')) {
          days = Number(words[i + 1]);
          i += 1;
        } else return bad(`guard init: unexpected ${words[i]}`);
      }
      if (fs.existsSync(path) && !words.includes('--force')) {
        io.err(`guard init: ${path} exists; nothing was written (--force replaces it)`);
        return 2;
      }
      const before = loadPolicy(dir);
      // The nonce continues from the highest this host has had (file or ledger): init --force after kill used to
      // restart at 1, letting an old, looser owner-signed policy import as enforced (Lane D, 2026-10-21).
      const hw = nonceHighWater(dir);
      const doc: PolicyDocument = { policy: { ...defaultPolicy(undefined, days), nonce: hw === null ? '1' : (BigInt(hw) + BigInt(1)).toString() }, signature: null };
      write(doc);
      recordPolicyChange(dir, `guard init${words.includes('--force') ? ' --force' : ''}`, before.state === 'ok' ? before.sha256 : null, doc);
      io.out(`wrote ${path}: local commands only, every limit 0, expires in ${days} days. trustshell guard show prints it.`);
      return 0;
    }
    case 'show': {
      if (words.length) return bad(`guard show: unexpected ${words[0]}`);
      const shadow = homeShadowWarning(env);
      if (shadow) io.err(shadow);
      const loaded = loadPolicy(dir);
      if (loaded.state === 'absent') {
        io.out(json ? JSON.stringify({ state: 'absent', path }, null, 2) : `no policy at ${path}: trustshell run authorizes nothing, and nothing else is gated. trustshell guard init writes one.`);
        return 0;
      }
      if (loaded.state === 'invalid') {
        io.out(json ? JSON.stringify(loaded, null, 2) : [`${path} does not parse, so EVERYTHING is denied:`, ...loaded.problems.map((p) => `  - ${cleanCodePoints(p)}`)].join('\n'));
        return 1;
      }
      const l = readLedger(ledgerText(), undefined, undefined, loaded.sha256);
      if (json) {
        io.out(JSON.stringify({ state: 'ok', path, ...loaded.doc, signed_by: policySigner(loaded.doc), sha256: loaded.sha256, defaulted: loaded.defaulted, records: { count: l.count, chain: l.verdict, spent: l.spent && { today: String(l.spent.today), total: String(l.spent.total) }, breaks: l.breaks } }, null, 2));
      } else io.out(showLines(loaded.doc, path, ledgerText(), loaded.defaulted).join('\n'));
      return l.verdict === 'BROKEN' ? 1 : 0;
    }
    case 'check': {
      let tool: string | undefined;
      let cls: ToolClass = 'other';
      let amount: string | undefined;
      for (let i = 0; i < words.length; i += 1) {
        const w = words[i] as string;
        const v = words[i + 1];
        if (!['--tool', '--class', '--amount'].includes(w)) return bad(`guard check: unexpected ${w}`);
        if (v === undefined || v.startsWith('-')) return bad(`${w} requires a value`);
        if (w === '--tool') tool = v;
        else if (w === '--amount') amount = v;
        else if ((TOOL_CLASSES as readonly string[]).includes(v)) cls = v as ToolClass;
        else return bad(`--class takes ${TOOL_CLASSES.join(', ')}`);
        i += 1;
      }
      if (!tool) return bad('guard check requires --tool <name>');
      // A check is a question, recorded as kind "check": its amount is never counted as spent.
      const g = guardDecide(dir, { tool, class: cls, ...(amount !== undefined ? { amount_raw: amount } : {}) }, CHECK_SCOPE, { kind: 'check' });
      if (!g) {
        io.out(json ? JSON.stringify({ decision: 'NOT_CHECKED', reason: `no policy at ${path}` }, null, 2) : `NOT_CHECKED no policy at ${path}; nothing was decided. This is not an allow.`);
        return 2;
      }
      if (json) io.out(JSON.stringify(g.record, null, 2));
      else io.out([`${g.decision.decision}  record ${g.record.seq} ${g.record.hash}`, ...g.decision.reasons.map((r) => `  - ${r}`)].join('\n'));
      return g.decision.decision === 'ALLOWED' ? 0 : EXIT_REFUSED;
    }
    case 'allow':
    case 'deny':
    case 'limit':
    case 'expire':
    case 'kill':
    case 'sign':
    case 'level':
    case 'require-sandbox': {
      const loaded = loadPolicy(dir);
      if (loaded.state !== 'ok') {
        io.err(loaded.state === 'absent' ? `no policy at ${path}; trustshell guard init writes one` : `${path} does not parse; fix it by hand or guard init --force`);
        return 2;
      }
      if (verb === 'level' && !['shadow', 'enforce', 'off', 'after'].includes(words[0] ?? '')) return runLevel(words, json, io, dir, loaded.doc.policy);
      const p: LocalPolicy = JSON.parse(JSON.stringify(loaded.doc.policy));
      let via = `guard ${verb}${words.length ? ' ' + words.join(' ') : ''}`;
      let note: string | null = null;
      if (verb === 'sign') {
        if (words.length) return bad('guard sign takes nothing');
        const k = signingKey(dir);
        const signed: PolicyDocument = { policy: p, signature: { ...k.signer, signature: signValue(p, k.key) } };
        write(signed);
        recordPolicyChange(dir, 'guard sign', loaded.sha256, signed);
        io.out(`signed ${path} with this install's key ${k.signer.fingerprint}. A bundle can now carry it as owner-signed.`);
        return 0;
      }
      if (verb === 'allow' || verb === 'deny') {
        const si = words.indexOf('--script');
        const scriptArg = si === -1 ? undefined : words[si + 1];
        const ei = words.indexOf('--exe');
        const exeArg = ei === -1 ? undefined : words[ei + 1];
        const action = words.filter((_, i) => !(si !== -1 && (i === si || i === si + 1)) && !(ei !== -1 && (i === ei || i === ei + 1)));
        if (si !== -1 && (scriptArg === undefined || scriptArg.startsWith('-'))) return bad('--script takes the path of one script');
        if (ei !== -1 && (exeArg === undefined || exeArg.startsWith('-'))) return bad('--exe takes the path of one executable');
        if (si !== -1 && ei !== -1) return bad('give --script or --exe, not both: a script pin and an executable pin are set one at a time');
        if (action.length !== 1) return bad(`guard ${verb} takes one action: spend, post, tool or tool:<name>`);
        const a = action[0] as string;
        if (!isPolicyAction(a)) {
          const hint = /^[A-Za-z0-9_.-]{1,128}$/.test(a) ? ` For the command ${a}, the action is tool:${a}.` : '';
          return bad(`${a} is not an action, so nothing was written. An action is spend, post, tool or tool:<name>.${hint}`);
        }
        // C5: pins belong to the executable's own name, the one `run` derives (lower case).
        const exe = a.startsWith('tool:') ? a.slice(5).toLowerCase() : '';
        const pins = p.scripts ?? [];
        const exePins = p.executables ?? [];
        if (scriptArg !== undefined) {
          if (!isInterpreter(exe)) return bad(`--script pins a script for an interpreter (${INTERPRETER_NAMES}), and ${a} is not one, so nothing was written`);
          const r = resolveScript(scriptArg);
          // Unpinning a script that is gone still works, by the path it was pinned under.
          const target = r.ok ? r.path : verb === 'deny' ? resolve(scriptArg) : null;
          if (target === null) {
            io.err(`not written: ${r.ok ? '' : r.why}`);
            return 2;
          }
          const others = pins.filter((s) => !(s.tool === exe && s.path === target));
          if (verb === 'deny' && others.length === pins.length) return bad(`no script is pinned for ${exe} at ${target}, so nothing was written`);
          if (verb === 'allow' && r.ok) {
            if (!p.actions.includes(a)) p.actions = [...p.actions, a];
            p.scripts = [...others, { tool: exe, path: target, sha256: r.sha256 }];
            via = `guard allow ${a} --script ${target} sha256 ${r.sha256}`;
          } else {
            p.scripts = others;
            via = `guard deny ${a} --script ${target}`;
          }
        } else if (exeArg !== undefined) {
          // #679: pin (or unpin) a tool's executable by resolved path + sha256. Applies to any named tool.
          if (!a.startsWith('tool:')) return bad(`--exe pins the executable for a named tool (tool:<name>), and ${a} is not one, so nothing was written`);
          const r = resolveExecutable(exeArg, env);
          // Unpinning an executable that is gone still works, by the path it was pinned under.
          const target = r.ok ? r.path : verb === 'deny' ? resolve(exeArg) : null;
          if (target === null) {
            io.err(`not written: ${r.ok ? '' : r.why}`);
            return 2;
          }
          const others = exePins.filter((s) => !(s.tool === exe && s.path === target));
          if (verb === 'deny' && others.length === exePins.length) return bad(`no executable is pinned for ${exe} at ${target}, so nothing was written`);
          if (verb === 'allow' && r.ok) {
            if (!p.actions.includes(a)) p.actions = [...p.actions, a];
            p.executables = [...others, { tool: exe, path: target, sha256: r.sha256 }];
            via = `guard allow ${a} --exe ${target} sha256 ${r.sha256}`;
          } else {
            p.executables = others;
            via = `guard deny ${a} --exe ${target}`;
          }
        } else {
          p.actions = verb === 'allow' ? (p.actions.includes(a) ? p.actions : [...p.actions, a]) : p.actions.filter((x) => x !== a);
          // Denying an interpreter drops its pins too: allowing it again must not quietly revive old ones.
          if (verb === 'deny' && isInterpreter(exe)) p.scripts = pins.filter((s) => s.tool !== exe);
          // #679: denying a tool drops its executable pin too, for the same reason.
          if (verb === 'deny' && exe) p.executables = exePins.filter((s) => s.tool !== exe);
          if (verb === 'allow' && isInterpreter(exe) && !pins.some((s) => s.tool === exe)) {
            note = `note        ${exe} is an interpreter: run starts it only with a script the policy pins by sha256, and none is pinned yet (trustshell guard allow ${a} --script <path>)`;
          }
        }
        if (p.scripts && !p.scripts.length) delete p.scripts;
        if (p.executables && !p.executables.length) delete p.executables;
      } else if (verb === 'limit') {
        const key = { 'per-tx': 'per_tx_raw', daily: 'daily_raw', total: 'total_raw' }[words[0] ?? ''] as 'per_tx_raw' | 'daily_raw' | 'total_raw' | undefined;
        if (!key || words.length !== 2) return bad('guard limit takes per-tx, daily or total, then an amount');
        p[key] = words[1] as string;
      } else if (verb === 'expire') {
        if (words.length !== 1 || !/^[1-9][0-9]{0,4}$/.test(words[0] as string)) return bad('guard expire takes a number of days from now');
        p.expires_at = Math.floor(Date.now() / 1000) + Number(words[0]) * 86400;
      } else if (verb === 'level') {
        const [sub, lv, n] = words;
        if (sub === 'after') {
          if (!p.autonomy) return bad('levels are off: trustshell guard level shadow turns them on first');
          if (words.length !== 3 || !['L1', 'L2', 'L3'].includes(lv as string) || !/^[1-9][0-9]{0,4}$/.test(n as string)) return bad('guard level after takes L1, L2 or L3, then a number of records');
          p.autonomy = { ...p.autonomy, promote_after: { ...p.autonomy.promote_after, [lv as string]: Number(n) } };
        } else if (words.length !== 1) return bad(`guard level ${sub} takes nothing`);
        else if (sub === 'off') delete p.autonomy;
        else p.autonomy = { ...(p.autonomy ?? DEFAULT_AUTONOMY), mode: sub as 'shadow' | 'enforce' };
      } else if (verb === 'require-sandbox') {
        if (words.length !== 1 || (words[0] !== 'on' && words[0] !== 'off')) return bad('guard require-sandbox takes on or off');
        // Off removes the field: a policy without it hashes exactly as one from before it existed.
        if (words[0] === 'on') p.run = { require_sandbox: true };
        else delete p.run;
      } else {
        if (words.length) return bad('guard kill takes nothing');
        p.actions = [];
      }
      // Supersession, as the kernel revokes: every change is a new policy with a higher nonce, so an older
      // policy (an export from before the change) can never be imported over it.
      p.nonce = (BigInt(p.nonce) + BigInt(1)).toString();
      const checked = parsePolicy(p);
      if (!checked.ok) {
        io.err(`not written: ${checked.errors.join('; ')}`);
        return 2;
      }
      const next: PolicyDocument = { policy: checked.policy, signature: null };
      write(next);
      recordPolicyChange(dir, via, loaded.sha256, next);
      // Killing the policy is the owner revoking trust, so the level falls to L0 too.
      if (verb === 'kill' && checked.policy.autonomy) recordAutonomyEvent(dir, nodeGuardFs(), checked.policy.autonomy, { kind: 'revocation', via: 'guard kill' });
      if (loaded.doc.signature) io.err('the owner signature covered the old policy, so it was removed: trustshell guard sign signs this one');
      io.out(showLines({ policy: checked.policy, signature: null }, path, ledgerText(), checked.defaulted).slice(0, 6).join('\n'));
      if (verb === 'level') io.out(autonomyLine(checked.policy));
      if (verb === 'require-sandbox') io.out(runLine(checked.policy));
      if (verb === 'limit' || (verb === 'allow' && words[0] === 'spend')) note = zeroLimitNote(checked.policy);
      if (note) io.out(note);
      return 0;
    }
    default:
      return bad('guard takes init, show, check, allow, deny, limit, expire, kill, sign, level, require-sandbox or hook-settings');
  }
}
