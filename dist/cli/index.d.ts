#!/usr/bin/env node
/**
 * @hyperdag/trustshell — CLI
 * ------------------------------------------------------------------
 * The THIRD distribution channel for the TrustShell trust harness:
 *   - SDK  (`import { TrustShell }`)  → code
 *   - MCP  (`@hyperdag/trustshell-mcp`) → AI agents (Claude Desktop / Cursor / …)
 *   - CLI  (`trustshell …`)            → terminal + CI  ← this file
 *
 * A THIN wrapper over the SDK (../lib/trustshell). No fake verdicts — every
 * command makes a real SDK call against the live HyperDAG backend.
 *
 * The headline capability: `trustshell verify` is a CI/pre-commit GATE.
 *   exit 0  → HAL PASS  (or soft FLAG)   → build proceeds
 *   exit 1  → HAL VETO                    → build FAILS ("don't ship a vetoed claim")
 *   exit 2  → usage / bad-args error
 *   exit 3  → runtime error (network, backend, timeout, …)
 *
 * ENV:
 *   REPID_API_KEY       — attaches an API key (optional; the verify/repid/proof paths are keyless)
 *   TRUSTSHELL_API_URL  — override the backend origin (default: live Railway backend baked into the SDK)
 *
 * Kept dependency-light on purpose: a tiny hand-rolled arg parser, no `commander`.
 * The pure functions (parseArgs, verdictExitCode, formatting) are exported so the
 * arg-parsing + exit-code logic is unit-testable with NO network (mirrors the MCP).
 */
import { TrustShell, type VerifyOutputResult, type ProofPresentation, type Verdict } from '../lib/trustshell';
import { type AgentIdentity } from '../lib/identity';
import { MAX_CLAIMS_FILE_BYTES } from '../lib/action-evidence';
import { type ProfileOp } from './profile';
import { type QuarantineListItem, type QuarantineRecord } from '../memory/quarantine';
import { type KernelReceiptRead } from '../lib/kernel-client';
import { type OfflineVerifyResult } from '../lib/verify-receipt';
import { type GroundPage, type GroundResult, type GroundStatus } from '../lib/ground';
/** Exit codes — a small, stable contract so CI scripts can branch on them. */
export declare const EXIT: {
    /** HAL PASS (or soft FLAG) — safe to proceed. */
    readonly OK: 0;
    /** HAL VETO — the gate fails the build. */
    readonly VETO: 1;
    /** Usage / argument error. */
    readonly USAGE: 2;
    /**
     * HAL did not decide (abstain, no decision, or no provider consulted). Shares 2 with USAGE on
     * purpose: `check "<sentence>"` already exits 2 for not-checked, and a CI gate written as
     * `trustshell verify … || exit 1` must fail on it, never pass.
     */
    readonly NOT_CHECKED: 2;
    /** Runtime error (network / backend / timeout). */
    readonly RUNTIME: 3;
    /** Laya ask. A person has to answer. HAL was not called. */
    readonly ASK: 4;
    /** The owner policy (~/.trustshell/policy.json) denied the action. Nothing ran. */
    readonly REFUSED: 5;
};
export type Command = 'verify' | 'evaluate' | 'repid' | 'proof' | 'badge' | 'check' | 'receipt' | 'verify-receipt' | 'sign-receipt' | 'demo' | 'inspect' | 'init' | 'report' | 'profile' | 'status' | 'remember' | 'recall' | 'redact' | 'quarantine' | 'bind-status' | 'traps' | 'ground' | 'erc8004' | 'learn' | 'bundle' | 'guard' | 'record' | 'rules' | 'run' | 'trust-report' | 'sandbox' | 'help' | 'version';
/** Result of parsing argv (everything after `node cli.js`). Pure + testable. */
export interface ParsedArgs {
    command: Command;
    /** Positional operand: the text (verify) or the agent id/slug (repid/proof). */
    operand?: string;
    json: boolean;
    /** badge: emit a Markdown snippet (data-URI SVG + caption) instead of raw SVG. */
    markdown?: boolean;
    /** proof: verify the proof client-side. */
    verify: boolean;
    /** init: replace an existing profile. Without it, an existing profile is left untouched. */
    force?: boolean;
    /** init: run scripts/init-pai.mjs (PAI FACE — live register) instead of the blank profile. */
    pai?: boolean;
    /** init --pai: print NOT_MINTED and do not spawn the register script. No network. */
    dryRun?: boolean;
    /** verify-receipt: comma-separated Ed25519 trusted roots (--root), a freshness anchor (--as-of), an envelope file (--envelope). */
    root?: string;
    asOf?: string;
    envelope?: string;
    /** init --pai: forwarded to scripts/init-pai.mjs */
    name?: string;
    /** init --pai: forwarded to scripts/init-pai.mjs (`job|cost|brain`) */
    answers?: string;
    /** inspect: read a foreign log through an adapter. Adapters always yield UNCHAINED. */
    from?: string;
    /** report: path to the session log. */
    session?: string;
    /** report: path to saved `check --json` output. `report` never fetches. */
    evidence?: string;
    /** remember/recall/redact: a local sqlite key. Absent on the one-argument note path. */
    key?: string;
    /** erc8004: the chain (eip155:8453 or eip155:84532) and an optional payment transaction to check against. */
    network?: string;
    payment?: string;
    /** ground: the source file, the quote, and the optional page / value / kind / unit. */
    source?: string;
    quote?: string;
    page?: string;
    value?: string;
    kind?: string;
    unit?: string;
    /** ground: template / label text the document prints for every reader (repeatable `--echo`). */
    echoes?: string[];
    /** remember: the note is stored untrusted and quarantined (the default); --source labels it. */
    untrusted?: boolean;
    /**
     * remember: the operator vouches the note is theirs (`--trusted`), so it is stored trusted.
     * quarantine release: the operator vouches for a held note (`--trusted`). Never over MCP.
     */
    trusted?: boolean;
    /** remember: the document the untrusted note came from; its sha256 is recorded for a ground release. */
    sourceFile?: string;
    /** recall: also print quarantined notes, each marked [QUARANTINED: reason]. */
    includeQuarantined?: boolean;
    /** quarantine: list | explain | release, and the note id. */
    sub?: string;
    id?: string;
    /** quarantine release: `hal` runs the classify check (network); otherwise --source grounds it locally. */
    check?: string;
    /** check <runUrl>: the claim text to map onto the run. Always text, never a path. */
    claims?: string;
    /** check <runUrl>: a file holding the claim text. The only way a file is read. */
    claimsFile?: string;
    /** check <runUrl> --claims: also write record.json, card.md and card.html to this directory. */
    out?: string;
    /** check <runUrl> --claims: mark the cards DEMO. */
    demo?: boolean;
    /** check <runUrl> --claims: guided mode (EXPERIMENTAL), binding plus every check on the commit. */
    guided?: boolean;
    /** learn: everything after `learn`, parsed by src/learn/cli.ts (its own verbs and options). */
    learnArgv?: string[];
    /** bundle / guard: everything after the command, parsed by src/cli/bundle.ts and src/cli/guard.ts. */
    bundleArgv?: string[];
    guardArgv?: string[];
    /** record: everything after `record`, parsed by src/cli/record.ts. */
    recordArgv?: string[];
    /** rules: everything after `rules`, parsed by src/cli/rules.ts. */
    rulesArgv?: string[];
    /** run: everything after `run`, parsed by src/cli/guard.ts (its options, then `--`, then the command). */
    runArgv?: string[];
    trustReportArgv?: string[];
    /** sandbox: everything after `sandbox`, parsed by src/sandbox/run.ts (promote <mission>). */
    sandboxArgv?: string[];
    /** profile: the parsed subcommand (show / add / set / remove / interview). */
    profileOp?: ProfileOp;
    /** A usage error message; when set the caller should print help + exit USAGE. */
    error?: string;
}
/**
 * The version the CLI reports — read from the package it was installed as,
 * never retyped here. See `../lib/version.ts` for why this is a runtime read
 * rather than a static import, and for the MCP server's identical bug this
 * helper was extracted to also fix.
 *
 * This was a hardcoded `'1.0.0'`, and it stayed 1.0.0 through the 1.1.0 and
 * 1.2.0 releases. `trustshell --version` therefore answered a question it had
 * no way to actually know: the string was written once and never again checked
 * against the thing it described. Anyone bisecting a bug report against the
 * reported version was reading a two-release-old number.
 */
export declare const VERSION: string;
/** Repo-relative path the published CLI must be able to spawn. */
export declare const INIT_PAI_SCRIPT = "scripts/init-pai.mjs";
/** The path a stranger can run from a clone when the script is not in this install. */
export declare const INIT_PAI_DOC = "node scripts/init-pai.mjs --name <n>";
/** `cliDir` is src/cli or dist/cli — both sit two levels below the package root. */
export declare function resolveInitPai(cliDir: string): string;
export interface InitPaiFs {
    exists(p: string): boolean;
    spawn(cmd: string, args: string[]): {
        status: number | null;
    };
}
/**
 * Spawn scripts/init-pai.mjs. Missing script → USAGE, never silent 0
 * (the unpublished-bin failure class).
 */
export declare function runInitPai(impl: InitPaiFs, opts: {
    cliDir: string;
    name?: string;
    answers?: string;
    force?: boolean;
}): {
    code: number;
    missing: boolean;
    script: string;
};
/**
 * Parse CLI arguments into a {@link ParsedArgs}. PURE — no I/O, no network — so the
 * command routing + option handling can be unit-tested directly.
 *
 * `argv` is the slice AFTER the node binary + script path (i.e. `process.argv.slice(2)`).
 */
export declare function parseArgs(argv: string[]): ParsedArgs;
/**
 * Map a HAL verdict to a process exit code. PURE + testable.
 * VETO fails the build (exit 1); NOT_CHECKED exits 2, never 0; PASS and FLAG succeed (exit 0) —
 * a soft FLAG is informational, not a gate failure, matching the SDK's `ok`.
 */
export declare function verdictExitCode(verdict: Verdict): number;
/** Human-readable one-line verdict banner (no color deps — plain, CI-log-safe). */
export declare function formatVerdictLine(r: Pick<VerifyOutputResult, 'verdict' | 'trustScore'>): string;
/**
 * Format a full verify result for human terminal output. "You have a receipt." is printed only
 * when a receipt was actually written: it used to print on every PASS, including runs whose
 * receipt line said NOT_CHECKED.
 */
export declare function formatVerify(r: VerifyOutputResult, opts?: {
    receiptWritten?: boolean;
}): string;
/** `trustshell ground` exit code: the same pass / veto / not-checked codes as `verify`. PURE. */
export declare function groundExitCode(status: GroundStatus): number;
/** The original line(s) of the page that hold the span, whitespace collapsed for one display line. */
export declare function matchedLine(pages: GroundPage[], r: Pick<GroundResult, 'page_index' | 'char_span'>): string | null;
/** Human card for `trustshell ground`: status and reason, the matched line, what it does not establish. */
export declare function formatGround(r: GroundResult, pages: GroundPage[], limitations: readonly string[]): string;
/** Format a RepID result for human terminal output. */
export declare function formatRepid(agentId: string, repid: number, tier: string, identity?: AgentIdentity): string;
/** Format a proof presentation for human terminal output. */
export declare function formatProof(p: ProofPresentation): string;
/** `trustshell receipt`: the hash check, then the six claims one by one. Deliberately no rollup line. */
export declare function formatKernelReceipt(r: KernelReceiptRead): string;
/** `trustshell verify-receipt`: the OFFLINE six-claim verdict, same layout as `receipt`, no rollup. */
export declare function formatOfflineVerify(r: OfflineVerifyResult): string;
/** Build the SDK client from env (apiKey + apiUrl are both optional). */
export declare function makeClient(): TrustShell;
/** IO surface, injectable so run() is testable without touching the real process. */
export interface CliIO {
    out: (s: string) => void;
    err: (s: string) => void;
}
/**
 * Execute a parsed command against a client and return the process exit code.
 * The client is injected so tests can pass a mock (no live network).
 */
/** `quarantine list`: one line per held note: id, source, reason. Never the text (use explain). */
export declare function formatQuarantineList(rows: readonly QuarantineListItem[]): string;
/** `quarantine explain <id>`: the whole taint record, one field per line. */
export declare function formatQuarantineRecord(r: QuarantineRecord): string;
export declare function run(args: ParsedArgs, client: TrustShell, io?: CliIO): Promise<number>;
export { MAX_CLAIMS_FILE_BYTES };
/**
 * `--claims-file <path>`: the only way claim text comes from a file.
 *
 * WHY TWO FLAGS. This was `--claims <file|text>`: an existing file was read, anything else was text.
 * Automation passing untrusted text through it (`--claims "$PR_BODY"`) then let the author name a
 * path instead (`../../.env`, `~/.npmrc`), and the file's sentences landed on a card meant to be
 * posted (XC1 S2). A file is now read only when the caller says so; `--claims` is always text.
 */
export declare function readClaimsFile(path: string, fs?: Pick<typeof import('node:fs'), 'statSync' | 'readFileSync'>): string;
/**
 * `trustshell check "<sentence>"` — the sentence form. Calls {@link classifyClaim}, the
 * SAME function the MCP `check_claim` tool calls, so the two cannot drift.
 * Exit codes: pass 0, veto 1, not-checked 2, error 3 (nothing was sent).
 */
export declare function runClaimCheck(sentence: string, json: boolean, io: CliIO): Promise<number>;
/**
 * `inspect` reads session logs, not the guard's ledger. Pointed at `~/.trustshell/guard-receipts.jsonl` (also
 * hash-chained, also JSONL), it said BROKEN on every line, about the file `guard show` calls INTACT, and nothing
 * said why (stranger walk, 2026-10-23). The verdict and exit code are unchanged; this line names the format.
 */
export declare const GUARD_LEDGER_NOT_A_SESSION_LOG: string;
/** PURE. Is the first non-empty line a guard record? */
export declare function isGuardLedger(text: string): boolean;
/**
 * Node 22 prints `ExperimentalWarning: SQLite is an experimental feature and might change at any time` the first
 * time `node:sqlite` loads, so every memory command (remember, recall, quarantine, learn, bundle) ended with two
 * stderr lines that read like an error (stranger walk, 2026-10-23, Git Bash and PowerShell 5.1). The CLI drops
 * that ONE warning; every other warning, and every other ExperimentalWarning, still prints. Only the CLI process
 * does this: the SDK and the MCP server leave the host's warnings alone.
 */
export declare function quietSqliteWarning(proc?: Pick<NodeJS.Process, 'emitWarning'>): void;
/**
 * PURE. The last line a crashed command prints. A refused TRUSTSHELL_API_URL is the caller's setting, not a crash:
 * it printed a stack trace, even for local-only commands (guard show, recall, run), with no next step (stranger
 * walk, 2026-10-23). It now prints the reason and what to change; the exit code is still 3.
 */
export declare function fatalLine(e: unknown): string;
/** Entry point: parse argv, run, exit with the returned code. */
export declare function main(argv?: string[]): Promise<void>;
/**
 * PURE-ish (one realpath call, no other I/O). Exported so the `hal` regression
 * has a guard: `isEntryPath` must answer TRUE for every bin name npm links to
 * this file, and FALSE when a test runner imports it.
 */
export declare function isEntryPath(argvPath: string | undefined, selfPath: string): boolean;
