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
/** The CLI's own numbers. Kept here so a reader of this file does not have to go looking. */
export declare const EXIT_ALLOWED = 0;
export declare const EXIT_NOT_CHECKED = 2;
export declare const EXIT_DENIED = 5;
export type T3Verdict = 'ALLOW' | 'DENY';
/** Stable strings: receipts and tests cite them, so renaming one is a visible change. */
export declare const T3_REASON: {
    readonly allowed: "allowed_by_policy";
    readonly denied: "denied_by_policy";
    readonly noPolicy: "not_checked_no_policy";
    readonly noReceipt: "allowed_without_receipt";
    /** The parts of the answer disagree, or it is not one readable record. */
    readonly contradictory: "contradictory_answer";
    /** A record, but not one the ledger holds for this call, new, and made under the policy in force. */
    readonly unbound: "receipt_not_for_this_call";
    readonly unknownExit: "unknown_exit_code";
    readonly outage: "checker_unavailable";
    readonly timeout: "checker_timeout";
    readonly badInput: "invalid_request";
};
export type T3Reason = (typeof T3_REASON)[keyof typeof T3_REASON];
/** guard's own record pointer -- the evidence half, and the only part a third party can check. */
export type T3Receipt = {
    record: number;
    hash: string;
};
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
/** What the caller asked, as the record must state it. */
type Asked = {
    tool: string;
    cls: string;
    amount?: string;
};
/** How many records the ledger holds. No file: none. */
export declare function ledgerLength(home: string): number;
/**
 * Why this receipt does not prove that Guard allowed THIS call, or null when it does. It reads the ledger itself, so
 * an ALLOW made up by whoever called us fails here. `before` is ledgerLength() when the question was asked: a record
 * that was already there is a replay. By position, not by time, because records carry whole seconds.
 * NOT a signature: the ledger is unkeyed, and a program running as the owner can write a line that passes.
 */
export declare function unprovenAllow(receipt: T3Receipt | null, asked: Asked, home: string, before: number): string | null;
/**
 * PURE. The environment the checker runs with. A project folder can set the caller's environment (Claude Code
 * applies `env` from a project's settings, measured 2026-12-22 in a folder nobody trusted), so where the rules
 * are and which checker answers come from the caller, and nothing else is passed on but what an OS needs to
 * start a program. TRUSTSHELL_HOME, TRUSTSHELL_BIN and NODE_OPTIONS each turned a DENY into an ALLOW before this.
 */
export declare function checkerEnv(env: NodeJS.ProcessEnv, home: string): NodeJS.ProcessEnv;
/**
 * Ask the owner policy about one action, over the CLI, as a foreign harness must.
 * Inside this repo prefer `guardDecide` from src/lib/guardrails -- this exists for callers
 * that cannot import it.
 */
export declare function decide(request: T3Request): Promise<T3Decision>;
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
export declare const OUTCOME_RECORDING = "trustshell run --sandbox --tool <name> -- <command>";
export {};
