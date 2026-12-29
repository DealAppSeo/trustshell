/**
 * T3 CODE -> TRUSTSHELL GUARD. A shim for a FOREIGN HARNESS, not a second permission system.
 *
 * T3 Code is a separate process with its own permission ceiling (`maxRuntimeMode`, enforced by
 * the T3 server, which refuses to start on an invalid policy). It cannot import `guardDecide`,
 * so it asks over the CLI contract and honours the exit code. That ceiling stays in force:
 * nothing here replaces it, and this adapter can only ever REFUSE MORE, never allow more.
 *
 * AN ALLOW IS THREE THINGS THAT AGREE: exit 0, one JSON record on stdout that says ALLOWED for this very call, and
 * that same record in the ledger, written while the call was being decided. An exit code alone was enough until
 * 2026-12-22: "DENIED record 2 <hash>" with exit 0 read as an allow, and so did any 64 hex digits.
 *
 * EXIT CODES, measured against the published 1.9.3 CLI on 2026-12-22 and matching
 * `EXIT_REFUSED = 5` in src/cli/guard.ts:
 *   0  ALLOWED      "ALLOWED  record <n> <sha256>"
 *   5  DENIED       "DENIED  record <n> <sha256>" + "  - reason" lines
 *   2  NOT_CHECKED  "no policy at <path>; nothing was decided. This is not an allow."
 *
 * THE ONE DECISION THAT MATTERS: exit 2 is a DENY. The CLI says so itself -- "This is not an
 * allow." A shim that treats "not 5" as permission allows everything whenever the policy is
 * missing. Every non-zero exit, every unparsable answer, a timeout, a missing binary and bad
 * input all deny.
 *
 * WHAT THIS IS NOT. Today's guard is LOCAL GUARDRAILS, not protected owner authority: the
 * policy file is the authority, and anything running as the owner's OS user can rewrite it
 * (see the header of tests/guard-authority.test.ts, and GUARD_DOES_NOT_COVER). T3 Code
 * discloses the same limit from the other side -- a local admin can modify its policies or
 * binaries. Two local guardrail layers plus portable receipts; not a security boundary.
 */

import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { GUARD_RECEIPTS_FILE, GUARD_RECORD_SCHEMA, loadPolicy, recordHash, type GuardRecord } from './guardrails';

/** The CLI's own numbers. Kept here so a reader of this file does not have to go looking. */
export const EXIT_ALLOWED = 0;
export const EXIT_NOT_CHECKED = 2;
export const EXIT_DENIED = 5;

export type T3Verdict = 'ALLOW' | 'DENY';

/** Stable strings: receipts and tests cite them, so renaming one is a visible change. */
export const T3_REASON = {
  allowed: 'allowed_by_policy',
  denied: 'denied_by_policy',
  noPolicy: 'not_checked_no_policy',
  noReceipt: 'allowed_without_receipt',
  /** The parts of the answer disagree, or it is not one readable record. */
  contradictory: 'contradictory_answer',
  /** A record, but not one the ledger holds for this call, new, and made under the policy in force. */
  unbound: 'receipt_not_for_this_call',
  unknownExit: 'unknown_exit_code',
  outage: 'checker_unavailable',
  timeout: 'checker_timeout',
  badInput: 'invalid_request',
} as const;

export type T3Reason = (typeof T3_REASON)[keyof typeof T3_REASON];

/** guard's own record pointer -- the evidence half, and the only part a third party can check. */
export type T3Receipt = { record: number; hash: string };

export type T3Decision = {
  verdict: T3Verdict;
  reason: T3Reason;
  exit: number | null;
  receipt: T3Receipt | null;
  /** A decision is not an observation. Nothing here saw whether the action ran, or what it did. */
  execution: 'NOT_OBSERVED';
  /** The "  - ..." lines guard prints under a DENIED verdict, verbatim. */
  notes: string[];
};

export type T3Request = {
  tool: string;
  cls?: 'read' | 'other' | 'post' | 'spend';
  amount?: number | string | null;
  /**
   * The rules folder. Default: .trustshell in the OS account's home. A folder with no policy means NOT_CHECKED,
   * which denies. TRUSTSHELL_HOME is NOT read: see checkerEnv.
   */
  home?: string | null;
  /** Default: this package's own CLI, run by this node. TRUSTSHELL_BIN is NOT read: see checkerEnv. */
  bin?: string;
  /** Args that come BEFORE guard's own, e.g. ['dist/cli/index.js'] when bin is node. */
  binArgs?: string[];
  timeoutMs?: number;
};

const CLASSES = new Set(['read', 'other', 'post', 'spend']);

/** What the caller asked, as the record must state it. */
type Asked = { tool: string; cls: string; amount?: string };

/** The checker's stdout as one record that matches its own hash, or null. Anything around the JSON makes it unreadable, on purpose. */
function parseRecord(out: string): GuardRecord | null {
  try {
    const r = JSON.parse(out) as GuardRecord;
    const { hash, ...body } = r;
    return r.schema === GUARD_RECORD_SCHEMA && Number.isSafeInteger(r.seq) && recordHash(body) === hash ? r : null;
  } catch {
    return null;
  }
}

/** How many records the ledger holds. No file: none. */
export function ledgerLength(home: string): number {
  const path = join(home, GUARD_RECEIPTS_FILE);
  return existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter((l) => l.trim()).length : 0;
}

/**
 * Why this receipt does not prove that Guard allowed THIS call, or null when it does. It reads the ledger itself, so
 * an ALLOW made up by whoever called us fails here. `before` is ledgerLength() when the question was asked: a record
 * that was already there is a replay. By position, not by time, because records carry whole seconds.
 * NOT a signature: the ledger is unkeyed, and a program running as the owner can write a line that passes.
 */
export function unprovenAllow(receipt: T3Receipt | null, asked: Asked, home: string, before: number): string | null {
  if (!receipt) return 'no receipt';
  let r: GuardRecord | undefined;
  try {
    const lines = readFileSync(join(home, GUARD_RECEIPTS_FILE), 'utf8').split('\n');
    r = lines.filter((l) => l.includes(receipt.hash)).map((l) => JSON.parse(l) as GuardRecord).find((l) => l.hash === receipt.hash && l.seq === receipt.record);
  } catch {
    return 'the ledger cannot be read';
  }
  if (!r) return 'the ledger holds no such record';
  const { hash, ...body } = r;
  if (r.schema !== GUARD_RECORD_SCHEMA || recordHash(body) !== hash) return 'the record does not match its own hash';
  if (r.kind !== 'check' || r.executed !== 'not run') return 'the record is not the answer to a check';
  if (r.requested?.tool !== asked.tool || r.requested.class !== asked.cls || r.requested.amount_raw !== asked.amount) return 'the record is about another call';
  if (r.authorized?.decision !== 'ALLOWED' || !Array.isArray(r.authorized.reasons) || r.authorized.reasons.length) return 'the record does not say ALLOWED';
  if (!(r.seq > before)) return 'the record was not made for this call';
  const p = loadPolicy(home);
  if (p.state !== 'ok' || p.sha256 !== r.authorized.policy_sha256) return 'the policy changed since the record was made';
  return null;
}

/** This package's CLI. Started by path: `trustshell` on PATH is a .cmd on Windows, which spawn cannot start. */
const OWN_CLI = join(__dirname, '..', 'cli', 'index.js');

/** From the OS account, not HOME or USERPROFILE, which are environment too. */
const accountHome = (): string => join(userInfo().homedir, '.trustshell');

/**
 * PURE. The environment the checker runs with. A project folder can set the caller's environment (Claude Code
 * applies `env` from a project's settings, measured 2026-12-22 in a folder nobody trusted), so where the rules
 * are and which checker answers come from the caller, and nothing else is passed on but what an OS needs to
 * start a program. TRUSTSHELL_HOME, TRUSTSHELL_BIN and NODE_OPTIONS each turned a DENY into an ALLOW before this.
 */
export function checkerEnv(env: NodeJS.ProcessEnv, home: string): NodeJS.ProcessEnv {
  const keep = ['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR'];
  const kept = Object.entries(env).filter(([k]) => keep.includes(k.toUpperCase()));
  return { ...Object.fromEntries(kept), TRUSTSHELL_HOME: home } as unknown as NodeJS.ProcessEnv;
}

type Spawned = { exit: number | null; out: string; err: string; timedOut?: boolean; failed?: boolean };

function spawnGuard(bin: string, args: string[], home: string, timeoutMs: number): Promise<Spawned> {
  return new Promise((resolve) => {
    const env = checkerEnv(process.env, home);
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      resolve({ exit: null, out: '', err: '', failed: true });
      return;
    }
    let out = '';
    let err = '';
    let settled = false;
    const done = (r: Spawned) => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* already gone */
      }
      done({ exit: null, out, err, timedOut: true });
    }, timeoutMs);
    child.stdout?.on('data', (d) => {
      out += String(d);
    });
    child.stderr?.on('data', (d) => {
      err += String(d);
    });
    child.on('error', () => {
      clearTimeout(timer);
      done({ exit: null, out, err, failed: true });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ exit: code, out, err });
    });
  });
}

/**
 * Ask the owner policy about one action, over the CLI, as a foreign harness must.
 * Inside this repo prefer `guardDecide` from src/lib/guardrails -- this exists for callers
 * that cannot import it.
 */
export async function decide(request: T3Request): Promise<T3Decision> {
  const deny = (reason: T3Reason, notes: string[] = [], exit: number | null = null, receipt: T3Receipt | null = null): T3Decision => ({
    verdict: 'DENY',
    reason,
    exit,
    receipt,
    execution: 'NOT_OBSERVED',
    notes,
  });

  const tool = typeof request?.tool === 'string' ? request.tool.trim() : '';
  if (!tool) return deny(T3_REASON.badInput, ['no tool name given']);

  const cls = request.cls ?? 'other';
  if (!CLASSES.has(cls)) return deny(T3_REASON.badInput, [`unknown class ${cls}`]);

  const own = request.bin === undefined;
  const args = [...(own ? [OWN_CLI] : request.binArgs ?? []), 'guard', 'check', '--json', '--tool', tool, '--class', cls];
  const asked: Asked = { tool, cls };
  if (request.amount !== undefined && request.amount !== null) {
    if (!Number.isFinite(Number(request.amount))) return deny(T3_REASON.badInput, ['amount is not a number']);
    asked.amount = String(request.amount);
    args.push('--amount', asked.amount);
  }

  let home: string;
  try {
    home = request.home ?? accountHome();
  } catch {
    return deny(T3_REASON.badInput, ['no rules folder given, and this OS account has no home folder']);
  }

  let before: number;
  try {
    before = ledgerLength(home);
  } catch {
    return deny(T3_REASON.outage, ['the ledger cannot be read']);
  }
  const r = await spawnGuard(
    request.bin ?? process.execPath,
    args,
    home,
    Number.isFinite(request.timeoutMs) ? (request.timeoutMs as number) : 20_000,
  );

  const record = parseRecord(r.out);
  const receipt: T3Receipt | null = record && { record: record.seq, hash: record.hash };
  const notes = (Array.isArray(record?.authorized?.reasons) ? record.authorized.reasons : []).map(String).slice(0, 8);

  // The checker not answering is never permission.
  if (r.timedOut) return deny(T3_REASON.timeout, notes, null, receipt);
  if (r.failed || r.exit === null) return deny(T3_REASON.outage, notes, null, receipt);

  if (r.exit === EXIT_ALLOWED) {
    if (!r.out.trim()) return deny(T3_REASON.noReceipt, notes, EXIT_ALLOWED);
    if (!record || record.authorized?.decision !== 'ALLOWED' || /\b(DENIED|NOT_CHECKED|ERROR)\b/.test(r.err)) return deny(T3_REASON.contradictory, notes, EXIT_ALLOWED, receipt);
    const why = unprovenAllow(receipt, asked, home, before);
    if (why) return deny(T3_REASON.unbound, [why], EXIT_ALLOWED, receipt);
    return { verdict: 'ALLOW', reason: T3_REASON.allowed, exit: EXIT_ALLOWED, receipt, execution: 'NOT_OBSERVED', notes };
  }
  if (r.exit === EXIT_DENIED) return deny(T3_REASON.denied, notes, EXIT_DENIED, receipt);
  if (r.exit === EXIT_NOT_CHECKED) return deny(T3_REASON.noPolicy, notes, EXIT_NOT_CHECKED, receipt);
  return deny(T3_REASON.unknownExit, notes, r.exit, receipt);
}

/**
 * HOW TO RECORD WHAT ACTUALLY RAN -- and why this adapter does not do it itself.
 *
 * A decision is not authorization and not proof of execution. guard already knows that: its
 * record chain has BOTH kinds, `decision` written before the action and `outcome` written
 * after `trustshell run` saw the command end (src/lib/guardrails.ts). So an outcome belongs in
 * guard's own signed chain, not in a side file this adapter invents.
 *
 * Therefore, for a T3 action that IS a command, do not call `decide` and then run it yourself.
 * Run it through guard:
 *
 *     trustshell run --sandbox --tool <name> -- <command> [args...]
 *
 * guard decides first, the allowed command then starts, and the outcome is recorded against the
 * same chain. `guard require-sandbox on` makes --sandbox mandatory. Note the CLI's own caveat:
 * the sandbox is "not tested against a hostile command", and it needs the local Docker daemon.
 *
 * `decide` is for the case `run` cannot cover: an action T3 Code performs INTERNALLY, where no
 * command exists for guard to launch. There the decision is recorded and the outcome is not --
 * that gap is real, it is T3's to close by reporting back, and it must not be papered over with
 * an unsigned line written here.
 */
export const OUTCOME_RECORDING = 'trustshell run --sandbox --tool <name> -- <command>';
