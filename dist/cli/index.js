#!/usr/bin/env node
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GUARD_LEDGER_NOT_A_SESSION_LOG = exports.MAX_CLAIMS_FILE_BYTES = exports.INIT_PAI_DOC = exports.INIT_PAI_SCRIPT = exports.VERSION = exports.EXIT = void 0;
exports.resolveInitPai = resolveInitPai;
exports.runInitPai = runInitPai;
exports.parseArgs = parseArgs;
exports.verdictExitCode = verdictExitCode;
exports.formatVerdictLine = formatVerdictLine;
exports.formatVerify = formatVerify;
exports.groundExitCode = groundExitCode;
exports.matchedLine = matchedLine;
exports.formatGround = formatGround;
exports.formatRepid = formatRepid;
exports.formatProof = formatProof;
exports.formatKernelReceipt = formatKernelReceipt;
exports.formatOfflineVerify = formatOfflineVerify;
exports.makeClient = makeClient;
exports.formatQuarantineList = formatQuarantineList;
exports.formatQuarantineRecord = formatQuarantineRecord;
exports.run = run;
exports.readClaimsFile = readClaimsFile;
exports.runClaimCheck = runClaimCheck;
exports.isGuardLedger = isGuardLedger;
exports.quietSqliteWarning = quietSqliteWarning;
exports.fatalLine = fatalLine;
exports.main = main;
exports.isEntryPath = isEntryPath;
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
const trustshell_1 = require("../lib/trustshell");
const action_envelope_1 = require("../lib/action-envelope");
const identity_1 = require("../lib/identity");
const badge_1 = require("../lib/badge");
const proof_class_1 = require("../lib/proof-class");
const version_1 = require("../lib/version");
const check_1 = require("../lib/check");
const action_evidence_1 = require("../lib/action-evidence");
Object.defineProperty(exports, "MAX_CLAIMS_FILE_BYTES", { enumerable: true, get: function () { return action_evidence_1.MAX_CLAIMS_FILE_BYTES; } });
const evidence_card_1 = require("../lib/evidence-card");
const claim_1 = require("../lib/claim");
const init_1 = require("../lib/init");
const inspect_1 = require("../lib/inspect");
const report_1 = require("../lib/report");
const status_1 = require("./status");
const profile_1 = require("../lib/profile");
const profile_2 = require("./profile");
const laya_lane_1 = require("./laya-lane");
const remember_1 = require("./remember");
const recall_1 = require("./recall");
const redact_key_1 = require("./redact-key");
const quarantine_1 = require("../memory/quarantine");
const quarantine_hal_1 = require("../memory/quarantine-hal");
const bind_status_1 = require("./bind-status");
const scrub_print_1 = require("./scrub-print");
const traps_1 = require("./traps");
const kernel_client_1 = require("../lib/kernel-client");
const verify_receipt_1 = require("../lib/verify-receipt");
const node_fs_1 = require("node:fs");
const ground_1 = require("../lib/ground");
const erc8004_grounding_1 = require("../lib/erc8004-grounding");
const optional_ethers_1 = require("../lib/optional-ethers");
const node_path_1 = require("node:path");
const cli_1 = require("../learn/cli");
const bundle_1 = require("./bundle");
const guard_1 = require("./guard");
const guard_hook_1 = require("./guard-hook");
const record_1 = require("./record");
const rules_1 = require("./rules");
const run_1 = require("../sandbox/run");
const guardrails_1 = require("../lib/guardrails");
const api_url_1 = require("../lib/api-url");
const install_key_1 = require("../lib/install-key");
const decode_text_1 = require("../lib/decode-text");
const trust_report_1 = require("./trust-report");
const owner_receipt_1 = require("../lib/owner-receipt");
/** Exit codes — a small, stable contract so CI scripts can branch on them. */
exports.EXIT = {
    /** HAL PASS (or soft FLAG) — safe to proceed. */
    OK: 0,
    /** HAL VETO — the gate fails the build. */
    VETO: 1,
    /** Usage / argument error. */
    USAGE: 2,
    /**
     * HAL did not decide (abstain, no decision, or no provider consulted). Shares 2 with USAGE on
     * purpose: `check "<sentence>"` already exits 2 for not-checked, and a CI gate written as
     * `trustshell verify … || exit 1` must fail on it, never pass.
     */
    NOT_CHECKED: 2,
    /** Runtime error (network / backend / timeout). */
    RUNTIME: 3,
    /** Laya ask. A person has to answer. HAL was not called. */
    ASK: 4,
    /** The owner policy (~/.trustshell/policy.json) denied the action. Nothing ran. */
    REFUSED: guard_1.EXIT_REFUSED,
};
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
exports.VERSION = (0, version_1.resolvePackageVersion)(__dirname);
/** Repo-relative path the published CLI must be able to spawn. */
exports.INIT_PAI_SCRIPT = 'scripts/init-pai.mjs';
/** The path a stranger can run from a clone when the script is not in this install. */
exports.INIT_PAI_DOC = 'node scripts/init-pai.mjs --name <n>';
/** `cliDir` is src/cli or dist/cli — both sit two levels below the package root. */
function resolveInitPai(cliDir) {
    return (0, node_path_1.join)(cliDir, '..', '..', exports.INIT_PAI_SCRIPT);
}
/**
 * Spawn scripts/init-pai.mjs. Missing script → USAGE, never silent 0
 * (the unpublished-bin failure class).
 */
function runInitPai(impl, opts) {
    const script = resolveInitPai(opts.cliDir);
    if (!impl.exists(script)) {
        return { code: exports.EXIT.USAGE, missing: true, script };
    }
    const args = [script];
    if (opts.name)
        args.push('--name', opts.name);
    if (opts.answers)
        args.push('--answers', opts.answers);
    if (opts.force)
        args.push('--force');
    const r = impl.spawn(process.execPath, args);
    return { code: r.status === null ? exports.EXIT.RUNTIME : r.status, missing: false, script };
}
const HELP = `trustshell — trust rails for AI agents, in your terminal + CI

USAGE
  trustshell <command> [arguments] [options]

COMMANDS
  verify "<text>"            Run <text> through the live HAL cross-provider fact-check
                             quorum. Prints PASS / FLAG / VETO + trust score + evidence.
                             EXIT 0 on PASS/FLAG, EXIT 1 on VETO — use it as a CI gate.
  evaluate "<text>"          Alias of verify. Same HAL quorum, same exits.
  repid <agentIdOrSlug>      Print an agent's live RepID score + tier (keyless).
  proof <agentIdOrSlug>      Fetch an agent's RepID range proof (POSTCARD tier). Its class line
                             says what it shows: a validity proof; the score is public;
                             agent binding is weak (about 1 in 256 foreign agent ids verify).
      [--verify]             …and verify it client-side with the bundled WASM verifier.
  badge <agentIdOrSlug>      Fetch + client-side-verify the proof, then emit a portable,
                             self-contained SVG badge ("RepID ≥ threshold ✓ verified").
                             Green ONLY on a true local verification. The BADGE never
                             prints the score — the proof's statement still carries it
                             as a public input. EXIT 3 if not in the verified state.
      [--markdown]           Emit a copy-pasteable Markdown snippet (data-URI SVG) instead.
  check <runUrl>             Ask GitHub what it can confirm about an Actions run, and say
                             plainly what it does NOT prove. No account, no key, no backend —
                             talks to api.github.com and nothing else.
                             EXIT 0 COMPLETE, 1 FAILED/INCONSISTENT, 3 INCONCLUSIVE.
  check <runUrl> --claims "<text>"
  check <runUrl> --claims-file <path>
                             Map what an agent said onto what that run reports. Only plain
                             lines are read, one claim per paragraph; Markdown is listed, not
                             read, and leaves the text NOT_CHECKED. Each claim is SUPPORTED,
                             CONTRADICTED or NOT_CHECKED by a fixed template: no model, no
                             backend, api.github.com only. --claims is always text; only --claims-file reads a file.
                             Prints a Markdown card; --json prints the record
                             (dev.trustshell.action-evidence/0.1-draft) and its RFC 8785 SHA-256.
      [--out <dir>]          Also write record.json, card.md and card.html into <dir>.
      [--demo]               Mark both cards DEMO.
      [--guided]             EXPERIMENTAL. A claim line that cites nothing is read as about this
                             run, and every check on the run's commit is read: check runs and
                             re-runs, commit statuses, suites, the base branch's required checks,
                             and whether the change edits its own workflows. So "All checks pass."
                             can be decided. More requests to api.github.com, and nothing else.
                             EXIT 0 every claim SUPPORTED on a COMPLETE run, 1 a claim CONTRADICTED
                             or the run FAILED/INCONSISTENT, 3 anything NOT_CHECKED.
  check "<sentence>"         Label one sentence pass / veto / not-checked — the same label the
                             Chrome extension shows (POST <backend>/api/v1/classify). Any
                             operand that is not a URL is a sentence. Prints the label, then
                             one line of explanation; --json prints the response object.
                             EXIT 0 pass, 1 veto, 2 not-checked, 3 error. A timeout (6 s),
                             network failure, non-200 or off-contract body is not-checked.
  receipt <receiptId>        Read a policy-kernel receipt back (GET /api/v1/kernel/receipt/:id),
                             recompute its hash here, and print its SIX claims separately —
                             never one verdict. Needs REPID_API_KEY. EXIT 0 read and the hash
                             matches, 1 the hash does NOT match (treat as tampered), 3 not read.
  verify-receipt <file>      Verify a receipt OFFLINE from a file (a receipt, or an engine
    [--root <key>]           receipt_response with its six-claim envelope). No network, no
    [--as-of <t>]            engine. Recomputes the hash and, with --root (comma-separated
    [--envelope <file>]      Ed25519 keys), the signature; reads the other claims from the
                             envelope, fail-closed to NOT_CHECKED. EXIT keyed to integrity:
                             0 VERIFIED, 1 FAILED (tampered/forged), 2 NOT_CHECKED.
  sign-receipt <file>        Seal a kernel-receipt body with THIS install's OWN key
                             (<TRUSTSHELL_HOME or ~/.trustshell>/bundle-signing-key.pem), OFFLINE,
                             no engine. Prints the sealed kernel-receipt/2 to stdout (provenance
                             'owner-self-signed') and, on stderr, the 0x key a verifier pins:
                               trustshell sign-receipt body.json > r.json
                               trustshell verify-receipt r.json --root 0x<thatkey>
                             An owner self-signature proves AUTHORSHIP + wholeness only — never that
                             the engine permitted the action, and it earns no production RepID. Use
                             - for stdin. EXIT 0 sealed, 2 bad body, 3 could not seal.
  demo                       The whole offline loop in one command: seal a sample receipt with THIS
                             install's key, then verify it HERE under that key and print the six-claim
                             verdict and the exact verify-receipt --root line to reproduce it. No
                             network, no account. Receipts, not promises. EXIT 0 the seal verified,
                             2 it did not, 3 could not seal.

  inspect [<path>]          Verify an append-only tool-call log. Reads a local file and
                             computes hashes; opens NO socket. INTACT (0) / BROKEN (1) /
                             UNCHAINED (3) / NO_LOG (3). Defaults to .trustshell/session.jsonl.
      [--from <format>]      Read a foreign log through an adapter (claude-code). An
                             adapter can only ever report UNCHAINED — a log we did not
                             chain proves nothing about its own integrity.
  init [<dir>]               Create .trustshell/ and a blank profile.md. No network, no
                             account, nothing collected. Never overwrites without --force.
      [--force]              Replace an existing profile.
      [--pai]                Run scripts/init-pai.mjs (PAI FACE — live register). Equivalent:
                             node scripts/init-pai.mjs --name <n>
      [--dry-run]            With --pai: do not mint ERC-8004. Prints NOT_MINTED. No network.
                             trustshell init --pai dry-run is the same path.
      [--name <n>]           With --pai: PAI name (forwarded to init-pai).
      [--answers <a|b|c>]    With --pai: non-interactive interview answers.
  profile [show]             Print .trustshell/profile.md. No network. Values, people you help,
                             style, constraints and model priorities are yours: nothing fills
                             them in, and report leaves them out unless share_personal is true.
  profile add value "<text>"           Add a value, ranked last (edit the file to re-rank).
  profile add person "<who>" [--why "<why>"]
  profile add constraint "<text>"      A line that must hold, e.g. "never leaves my device".
  profile set style <key> <value>      key: tone, detail, risk or hours.
  profile set priorities cost,quality,speed
                             Rank all three, most important first. Or --preset balanced,
                             cost-first, speed-first or quality-first. Stored only: nothing
                             sends it to a model yet.
  profile remove <section> <n>         values, people or constraints by number; style by key;
                             priorities with no number.
  profile interview          Three questions, each skippable. Who you help and what must never
      [--answers <a|b|c>]    happen go into the profile; this week's job is printed as a
                             trustshell learn job add hint, never stored here.
  status                     Print the after-create table, one Honesty A line, and counted first_pass fields. A NOT_CHECKED body or a missing column is NOT_CHECKED, never 0. post-HAL is printed only when post_hal_verdict is in the JSON. can_bind is true only when GET /readiness exact_true.HUMAN_AGENT_BIND_ENABLED is true. can_stake stays shadow — not live unless SAYS_STAKE_LIVE is the exact string 'true'.
  remember "<text>"          Write a note into the local sqlite memory, UNTRUSTED and QUARANTINED:
                             recall leaves it out until a check releases it. No network.
  remember --trusted "<text>"
                             You vouch you wrote it: stored trusted, and recall prints it.
  remember KEY VALUE         Save one value under KEY. Refuses a credential in EITHER position —
                             sb_secret_, db URIs, JWTs, PEM private keys, sk-/ghp_/AKIA/xoxb tokens,
                             labelled password=… . Publishable keys and emails are kept: not secrets.
                             Encoded secrets are NOT detected. No network.
  remember [--untrusted] [--source <label>] [--source-file <file>] "<text>"
                             Label where untrusted text came from. --source-file records the
                             document's sha256, which a ground release needs. Injection-looking
                             text is held for good. No network.
  recall                     Print saved notes. do_not_send rows print as a count only.
                             Quarantined notes are left out and counted on the last line.
      [--include-quarantined]
                             Also print them, each marked [QUARANTINED: reason].
  recall KEY                 Print the value for KEY. Missing is NOT_CHECKED, never empty.
  redact KEY                 Delete the KEY row. Missing is NOT_CHECKED. No network.
  quarantine list            Notes held in quarantine: id, source, reason. Never the text. No network.
  quarantine explain <id>    One note's taint record and text: provenance, source, reason, and which
                             check released it. Injection-looking text is described, never printed.
  quarantine release <id> --source <file> [--page N]
                             Release only if <file> is the document recorded with --source-file
                             (same sha256) AND the WHOLE note is found in it (ground VERIFIED).
                             No recorded document: NOT_CHECKED. Local, no network.
  quarantine release <id> --check hal
                             Release only if the DEFAULT classify endpoint says pass by votes, two
                             named deciders of different families both TRUE. NETWORK: POST
                             <backend>/api/v1/classify, after the same scrub as check.
  quarantine release <id> --trusted
                             You vouch for it (not a check): stored trusted, released_by says so.
                             release EXIT 0 released, 1 held (check failed), 2 not checked / no such note.
  bundle export <file>       CARRY: one Ed25519-signed file (this install's key, never in the file):
                             .trustshell/profile.md, the owner policy BY HASH (with the document, so
                             an owner-signed one can be checked), the notes you select, and evidence
                             pointers (sha256 only). Never: credentials, keys, spending authority.
      [--note <id>]...       A note to carry (quarantine explain <id> shows one). None by default.
      [--notes released]     Every released (not quarantined) note.
      [--evidence <file>]... Point at a record (a check --claims record.json, a ledger): its sha256.
      [--force]              Replace an existing <file>.
  bundle verify <file> [--signer <fingerprint>]
                             Check the signature and the signer without writing anything.
  bundle context <file> [--signer <fingerprint>]
                             Verify, then print the person as text for a model: profile, the policy
                             as information, the selected notes. Enforcement stays in the harness.
  bundle import <file> [--signer <fingerprint>] [--force]
                             Verify, then write it here. Authority never travels: imported notes are
                             stored UNTRUSTED and quarantined; the policy is enforced only when its
                             owner signature verifies with a key you trust AND its nonce is higher
                             than the one in force, else it is saved as policy.suggested.json, not
                             enforced. An altered, partial or other-version file is refused (exit 1).
  record <sub>               RECORD: a local, time-stamped store of goals, rules, observations and outcomes
                             (~/.trustshell/record.db, or --db <path>): init, goal add, rule add|set|retire|import,
                             note, import-observations, outcome add, report [--days N]. Every sub takes --json.
  rules test|check           RULES: your own JSON rules over a tool call or a prompt. test runs each rule's fixtures;
      [--rules <file|folder>] check reads one event on stdin and answers allow, ask or deny (--format claude: as a
                             Claude Code hook). Default: the starter rules. It fails closed. Local, no network.
  guard init [--days N] [--force]
                             GUARD: write ~/.trustshell/policy.json, the engine kernel's owner-policy
                             fields (subject, actions, per_tx_raw, daily_raw, total_raw, expires_at,
                             nonce): local commands only, every limit 0, expires in N days (30).
                             --force replaces a policy that is already there.
                             While a policy exists, learn check run and learn probe run are denied:
                             they run a stored shell command.
  guard show                 Print the policy, what was allowed so far and the record chain.
  guard allow|deny <action>  spend, post, tool or tool:<name>. Anything unlisted is denied.
  guard limit per-tx|daily|total <n>  ·  guard expire <days>  ·  guard kill (allow nothing)
                             Every change is a new policy with a higher nonce (the kernel's revocation).
  guard sign                 Sign the policy with this install's key (the owner signature a bundle carries).
  guard check --tool <name> [--class read|other|post|spend] [--amount <n>]
                             Ask the policy about any action from any harness. Recorded.
                             EXIT 0 ALLOWED, 5 DENIED, 2 NOT_CHECKED (no policy).
  guard hook-settings --for claude|codex [--out <new file>]
                             Print the settings that put Guard in front of every tool call an agent makes,
                             also under T3 Code. They run guard hook, which exits 0 (allowed) or 2 (blocked).
                             By tool NAME only: allow Bash and every command is allowed.
  guard level [shadow|enforce|off]  SHADOW, off until turned on: an autonomy level (L0 observe, L1 read-only,
                             L2 workspace, L3 broader) that rises with Inspect records SUPPORTED in full and
                             falls on a CONTRADICTED one, an out-of-lane refusal or revocation. Shadow records
                             the level and what it would have refused; Guard allows exactly what it did.
                             enforce lets it refuse too, and never allows what the policy does not list.
  guard level record <record.json> · guard level revoke · guard level after L1|L2|L3 <n>
                             Count one record (check --claims-file --out writes it) · drop to L0 · set a threshold.
  run --tool <name> [--class <c>] [--amount <n>] -- <command> [args...]
                             The enforced path: decide and record BEFORE the command starts; a denied
                             command never starts (exit 5); an allowed one runs and its exit code is
                             recorded. The card says what was requested, authorized, executed,
                             independently observed (nothing) and unknown. No policy: nothing runs (2).
                             While a policy exists, every other command must be listed as tool:<name>.
                             Windows PowerShell drops a bare --: write it quoted, '--', or call
                             trustshell.cmd (trustshell run --tool git '--' git status).
  run --sandbox [--runtime runc|runsc] --tool <name> -- <command> [args...]
                             Guard decides first, as above; an allowed command then starts in a
                             disposable container, never on this host: no network, the current
                             directory read-only, one outbox, limits. No container runtime: refused (3).
                             Its files wait in quarantine; nothing is promoted until the owner runs
                             trustshell sandbox promote <mission>. guard require-sandbox on makes every
                             run require --sandbox. Not tested against a hostile command.
  sandbox promote <mission>  The owner step: promote what the airlock quarantined, revoke the mission
                             token, sign the receipt. Gated like any command (tool:sandbox).
  learn <verb>              The learning loop, local: jobs you create, checks you register, your
                             corrections as lessons you accept, injected verbatim (max 5 / 400
                             tokens), unaided probes, spaced review, rulers. trustshell learn for
                             the verbs. No network.
  bind-status                Read after-create. Print can_bind. can_stake true stays shadow — not live. No send.
  traps                      List the ten local fixture HAL claims. Each row is NOT_CHECKED until a receipt id exists. No scoreboard. No HAL wins.
  ground --source <file> --quote "<text>"
                             Is the quote really in the source file? No model, no network.
                             Pages split on form feed (pdftotext); no form feed is page 1.
                             Prints the status, the reason and the matched line.
                             EXIT 0 VERIFIED, 1 VETO, 2 NOT_CHECKED (never a pass) or usage.
      [--page N]             The page the quote cites. Found only on another page is a VETO.
      [--kind number|date --value V]
                             Also check the value is in the quote (date: YYYY-MM-DD).
      [--unit <u>]           With --kind number: the value must be the number written right
                             before this unit (150 ft).
      [--echo "<text>"]      Template or label text the document prints for every reader.
                             Repeatable. A quote that only repeats it is NOT_CHECKED.
  erc8004 <txHash>           Is this ERC-8004 feedback grounded in a payment from the rater?
                             Reads the public chain only: USDC from the rater to the agent's
                             bound wallet, before the feedback, rater not owner or operator.
                             Each fact is true, false or not_measured; a read that failed is
                             never false. Needs the optional ethers peer (npm i ethers@^6).
                             EXIT 0 grounded, 1 not grounded, 2 not measured (never a pass).
      [--network base|base-sepolia]
                             The chain (default base).
      [--payment <txHash>]   The payment to check. Default: the feedbackHash, read as a
                             transaction. The feedback file is never fetched.
  trust-report --out <new dir> [--record <record.json>]... [--bind "<tool or script>=<claim>"]...
                             One readable report and its evidence: what the agent said, checked against
                             GitHub (from check --out records), and every command that went through
                             trustshell run. It cannot see anything the agent did any other way. No
                             network. EXIT 0 every claim SUPPORTED, 1 a claim CONTRADICTED or a broken
                             record, 3 anything NOT_CHECKED. --bind pairs a claim with the command that
                             decides it.
  trust-report verify <dir> [--root <key>]
                             Prove the folder is whole and matches its evidence. EXIT 0 VERIFIED, 1 FAILED,
                             2 NOT_CHECKED (no --root, so who made it was not checked).
  report                     State what your log and your saved GitHub evidence TOGETHER
                             support, and where they disagree. NO NETWORK — evidence is a
                             file you produced. CONFIRMED (0) / INCONSISTENT (1) /
                             UNSUPPORTED (3).
      [--session <path>]     Session log (default .trustshell/session.jsonl).
      [--evidence <path>]    Saved output of \`trustshell check --json\`.

OPTIONS
  --                         End of options. What follows is text, even if it starts with a dash:
                             trustshell check -- "-5 is less than 3."
  --json                     Emit machine-readable JSON instead of human text.
  -h, --help                 Show this help. After guard, run, bundle or learn, that command's
                             usage only: trustshell guard --help.
  -v, --version              Show the version.

EXIT CODES
  0  HAL PASS (or soft FLAG) — safe to proceed        · check: COMPLETE
  1  HAL VETO — the claim did not pass                · check: FAILED / INCONSISTENT
  2  usage / bad arguments                            · verify: HAL did not decide (NOT_CHECKED)
                                                      · check "<sentence>": not-checked
  3  runtime error (network / backend / timeout)      · check: INCONCLUSIVE (NOT CHECKED)
  4  ASK — only when TRUSTSHELL_LAYA is set; HAL was not called
  5  DENIED by the owner policy (~/.trustshell/policy.json) — nothing ran

NETWORK EGRESS (what each command dials, and nothing else)
  verify · repid · proof · badge · status · bind-status   the HyperDAG backend (TRUSTSHELL_API_URL)
  receipt                          the HyperDAG backend (TRUSTSHELL_API_URL), /api/v1/kernel/receipt only
  check <runUrl>                   api.github.com only — no backend, no account
  check "<sentence>"               the HyperDAG backend (TRUSTSHELL_API_URL), /api/v1/classify only
  inspect                          NOTHING. Reads a local file.
  ground                           NOTHING. Reads the --source file.
  erc8004                          the public Base RPC for --network (mainnet.base.org or sepolia.base.org) only
  init                             NOTHING (default). --pai runs scripts/init-pai.mjs (live register).
  remember · recall · redact       NOTHING. Local sqlite only.
  learn                            NOTHING. Local sqlite only; check run executes your registered command.
  quarantine                       NOTHING, except release --check hal: the DEFAULT backend's /api/v1/classify
                                   only. A TRUSTSHELL_API_URL pointing elsewhere is not asked.
  profile                          NOTHING. Reads and writes .trustshell/profile.md.
  bundle · guard                   NOTHING. Local files only.
  run                              NOTHING itself. It starts YOUR command, whose own network it does not see.
  run --sandbox                    the local Docker daemon, which pulls the pinned node:22-alpine digest from
                                   Docker Hub if it is not already present. The command itself gets no network.
  sandbox                          NOTHING. Local files only.
  report                           NOTHING. It has no fetch and no URL parameter;
                                   external evidence arrives as a file you supply.

ENV
  REPID_API_KEY        optional API key (verify/repid/proof are keyless; receipt needs it)
  TRUSTSHELL_API_URL   override backend origin (default: live HyperDAG backend)
  TRUSTSHELL_HOME      where policy.json, its records and the signing key live (default ~/.trustshell).
                       Pointing it at a folder with no policy switches the owner policy off for that
                       command; a WARNING says so when ~/.trustshell/policy.json exists.
                       It does not move your notes or your profile: notes stay in ~/.trustshell/memory.sqlite
                       (TRUSTSHELL_MEMORY names another file), the profile in ./.trustshell/profile.md.
  TRUSTSHELL_MEMORY    the local memory file (default ~/.trustshell/memory.sqlite)

CI GATE EXAMPLE
  # fail the build if HAL vetoes a claim in your changelog
  trustshell verify "$(cat CHANGELOG_CLAIM.txt)" || exit 1
`;
/**
 * Is this argument shaped like an option (`-x`, `--long-name`, `--name=value`)? A claim that merely STARTS
 * with a dash, like `-5 is less than 3.` or `-1 is negative`, is text, not an option: it has a space, or a
 * digit right after the dash, which no flag of ours has. Anything option-shaped that we do not know stays a
 * usage error, so a typo such as `--jsno` still fails loudly instead of being sent as a claim.
 */
function looksLikeOption(a) {
    return /^--?[A-Za-z][A-Za-z0-9-]*(=\S*)?$/.test(a);
}
/**
 * Parse CLI arguments into a {@link ParsedArgs}. PURE — no I/O, no network — so the
 * command routing + option handling can be unit-tested directly.
 *
 * `argv` is the slice AFTER the node binary + script path (i.e. `process.argv.slice(2)`).
 */
function parseArgs(argv) {
    // `learn` has its own verbs and options (src/learn/cli.ts); they never reach the flag loop below.
    if (argv[0] === 'learn')
        return { command: 'learn', learnArgv: argv.slice(1), json: false, verify: false };
    if (argv[0] === 'bundle')
        return { command: 'bundle', bundleArgv: argv.slice(1), json: false, verify: false };
    if (argv[0] === 'guard')
        return { command: 'guard', guardArgv: argv.slice(1), json: false, verify: false };
    if (argv[0] === 'record')
        return { command: 'record', recordArgv: argv.slice(1), json: false, verify: false };
    if (argv[0] === 'rules')
        return { command: 'rules', rulesArgv: argv.slice(1), json: false, verify: false };
    if (argv[0] === 'run')
        return { command: 'run', runArgv: argv.slice(1), json: false, verify: false };
    if (argv[0] === 'sandbox')
        return { command: 'sandbox', sandboxArgv: argv.slice(1), json: false, verify: false };
    if (argv[0] === 'trust-report')
        return { command: 'trust-report', trustReportArgv: argv.slice(1), json: false, verify: false };
    const flags = new Set();
    const positionals = [];
    // Options that consume the NEXT argument. Indexed rather than for-of because a
    // value-taking flag has to be able to look ahead.
    const values = {};
    const VALUE_OPTS = new Set(['--from', '--session', '--evidence', '--name', '--answers', '--source', '--source-file', '--quote', '--page', '--value', '--kind', '--unit', '--check', '--why', '--preset', '--claims', '--claims-file', '--out', '--network', '--payment', '--root', '--as-of', '--envelope']);
    // Their value is free text that may start with a dash (`--value -250.00`, a quoted list item), so
    // only something shaped like an option is refused there.
    const TEXT_VALUE_OPTS = new Set(['--quote', '--value', '--echo', '--why', '--claims']);
    // `--echo` may be given more than once; every value is kept, in order.
    const echoes = [];
    // After a bare `--` every argument is text, even one that starts with a dash: that is the standard way
    // to say "no more options", and the only way to pass a claim like `-5 is less than 3.` unambiguously.
    let optionsEnded = false;
    for (let i = 0; i < argv.length; i += 1) {
        const a = argv[i];
        if (optionsEnded)
            positionals.push(a);
        else if (a === '--')
            optionsEnded = true;
        else if (a === '--json')
            flags.add('json');
        else if (a === '--verify')
            flags.add('verify');
        else if (a === '--markdown' || a === '--md')
            flags.add('markdown');
        else if (a === '--force')
            flags.add('force');
        else if (a === '--pai')
            flags.add('pai');
        else if (a === '--dry-run')
            flags.add('dry-run');
        else if (a === '--untrusted')
            flags.add('untrusted');
        else if (a === '--trusted')
            flags.add('trusted');
        else if (a === '--include-quarantined')
            flags.add('include-quarantined');
        else if (a === '--demo')
            flags.add('demo');
        else if (a === '--guided')
            flags.add('guided');
        else if (a === '-h' || a === '--help')
            flags.add('help');
        else if (a === '-v' || a === '--version')
            flags.add('version');
        else if (VALUE_OPTS.has(a) || a === '--echo') {
            const v = argv[i + 1];
            // A value-taking flag with nothing after it, or followed by another flag,
            // is a usage error rather than a silent undefined — otherwise
            // `--evidence` alone would quietly become "no evidence supplied" and
            // report UNSUPPORTED, which reads as a finding instead of a typo.
            if (v === undefined || (TEXT_VALUE_OPTS.has(a) ? looksLikeOption(v) : v.startsWith('-'))) {
                return { command: 'help', json: false, verify: false, error: `${a} requires a value` };
            }
            if (a === '--echo')
                echoes.push(v);
            else
                values[a.slice(2)] = v;
            i += 1;
        }
        else if (looksLikeOption(a)) {
            return {
                command: 'help',
                json: false,
                verify: false,
                error: `unknown option: ${a}`,
            };
        }
        else if (/^--[A-Za-z][A-Za-z0-9-]*=/.test(a) && (VALUE_OPTS.has(a.slice(0, a.indexOf('='))) || a.startsWith('--echo='))) {
            // `--claims="text with spaces"`: looksLikeOption only matches a value with no whitespace, so
            // this one used to fall through as a positional. `check <url>` then checked the run alone and
            // could exit 0 with the claim never compared (Strix, #711). Refuse it, naming only the option:
            // the value is the caller's own text and is not echoed back. Only names this parser takes a
            // value for: any other `--x=y z` word is still free text, as in 1.9.2 (Grok, #711 round 2).
            const name = a.slice(0, a.indexOf('='));
            return { command: 'help', json: false, verify: false, error: `unknown option: ${name}=… (write the value after a space: ${name} "<value>")` };
        }
        else
            positionals.push(a);
    }
    const json = flags.has('json');
    const verify = flags.has('verify');
    // Top-level --version / --help (or bare invocation) short-circuit to those commands.
    // --version wins over an empty invocation so `trustshell --version` prints the version.
    if (flags.has('version')) {
        return { command: 'version', json, verify };
    }
    if (flags.has('help') || positionals.length === 0) {
        return { command: 'help', json, verify };
    }
    const [cmd, ...rest] = positionals;
    switch (cmd) {
        case 'verify':
        case 'evaluate':
        case 'repid':
        case 'proof':
        case 'badge':
        case 'check':
        case 'receipt': {
            const operand = rest[0];
            if (!operand) {
                const what = cmd === 'verify' || cmd === 'evaluate'
                    ? '"<text>"'
                    : cmd === 'check'
                        ? '<github-actions-run-url> or "<sentence>"'
                        : cmd === 'receipt'
                            ? '<receiptId>'
                            : '<agentIdOrSlug>';
                return {
                    command: cmd,
                    json,
                    verify,
                    markdown: flags.has('markdown'),
                    error: `\`trustshell ${cmd}\` requires ${what}`,
                };
            }
            // `check` with a non-URL operand is a sentence, and `verify`/`evaluate` take free text: join the
            // words so an unquoted sentence is checked whole rather than as its first word.
            // (`trustshell verify The capital of France is Paris.` used to send only "The" to HAL.)
            const isFreeText = cmd === 'verify' || cmd === 'evaluate' || (cmd === 'check' && !(0, claim_1.isUrlOperand)(operand));
            const full = isFreeText ? rest.join(' ') : operand;
            const claimsText = values['claims'];
            const claimsFile = values['claims-file'];
            if (cmd === 'check' && (claimsText !== undefined || claimsFile !== undefined || values['out'] !== undefined || flags.has('demo') || flags.has('guided'))) {
                // Refused rather than ignored: `check "<sentence>" --claims x` would otherwise send the
                // sentence to the classify endpoint and quietly drop the claims the caller meant to map.
                if (isFreeText) {
                    return { command: 'check', json, verify, error: '--claims and --claims-file need a GitHub Actions run URL: trustshell check <runUrl> --claims "<text>"' };
                }
                if (claimsText !== undefined && claimsFile !== undefined) {
                    return { command: 'check', json, verify, error: 'give --claims "<text>" or --claims-file <path>, not both' };
                }
                if (claimsText === undefined && claimsFile === undefined) {
                    return { command: 'check', json, verify, error: '--out, --demo and --guided apply only with --claims or --claims-file' };
                }
                // A stray word after the run URL is almost always a claim that lost its quotes: the shell
                // split `--claims The check workflow succeeded…` into words, so --claims got only "The" and
                // the result was "Unmapped claim `The`". Refuse it, as `ground` refuses a stray word.
                if (rest.length > 1) {
                    const got = claimsText !== undefined ? `--claims got ${JSON.stringify(claimsText)} and ${rest.length - 1} more word(s) followed; ` : '';
                    // JSON.stringify escapes control characters, so a stray word cannot write terminal escapes (Strix, #711).
                    return { command: 'check', json, verify, error: `unexpected argument: ${JSON.stringify(rest[1])} (${got}put the whole claim in quotes, --claims "<text>", or use --claims-file <path>)` };
                }
                return { command: 'check', operand: full, json, verify, claims: claimsText, claimsFile, out: values['out'], demo: flags.has('demo'), guided: flags.has('guided') };
            }
            return { command: cmd, operand: full, json, verify, markdown: flags.has('markdown') };
        }
        case 'verify-receipt': {
            const operand = rest[0];
            if (!operand)
                return { command: 'help', json, verify, error: 'verify-receipt requires <file> (a receipt, or an engine receipt_response)' };
            return { command: 'verify-receipt', operand, json, verify, root: values['root'], asOf: values['as-of'], envelope: values['envelope'] };
        }
        case 'sign-receipt': {
            const operand = rest[0];
            if (!operand)
                return { command: 'help', json, verify, error: 'sign-receipt requires <file> (a kernel-receipt body to seal) or - for stdin' };
            return { command: 'sign-receipt', operand, json, verify };
        }
        case 'demo':
            return { command: 'demo', json, verify };
        case 'status':
            return { command: 'status', json, verify };
        case 'remember': {
            const text = rest.join(' ').trim();
            const labelled = values['source'] !== undefined || values['source-file'] !== undefined;
            if (flags.has('trusted') && flags.has('untrusted')) {
                return { command: 'remember', json, verify, error: '--trusted and --untrusted cannot both be set' };
            }
            if (flags.has('trusted') && labelled) {
                return { command: 'remember', json, verify, error: '--source and --source-file label untrusted text; a --trusted note is yours' };
            }
            if (flags.has('untrusted') || labelled) {
                // Explicit untrusted note. Always ONE note: every word after the flags is the text. There is
                // no KEY VALUE form here; keyed values carry no taint label in v0.
                if (!text)
                    return { command: 'remember', json, verify, error: '`trustshell remember --untrusted` requires "<text>"' };
                return { command: 'remember', operand: text, untrusted: true, source: values['source'], sourceFile: values['source-file'], json, verify };
            }
            if (!text) {
                return {
                    command: 'remember',
                    json,
                    verify,
                    error: '`trustshell remember` requires "<text>" or "<key> <value>"',
                };
            }
            if (rest.length >= 2) {
                const key = (rest[0] ?? '').trim();
                const value = rest.slice(1).join(' ').trim();
                if (!key || !value) {
                    return {
                        command: 'remember',
                        json,
                        verify,
                        error: '`trustshell remember` requires "<key> <value>"',
                    };
                }
                return { command: 'remember', key, operand: value, json, verify };
            }
            // One note. UNTRUSTED unless the operator says --trusted: a shell command can be run by an
            // agent piping a web page as easily as by a person typing, and nothing here can tell which.
            return flags.has('trusted')
                ? { command: 'remember', operand: text, trusted: true, json, verify }
                : { command: 'remember', operand: text, untrusted: true, json, verify };
        }
        case 'recall': {
            const key = rest.join(' ').trim();
            if (flags.has('include-quarantined')) {
                if (key)
                    return { command: 'recall', json, verify, error: '--include-quarantined goes with `recall` alone (notes), not `recall KEY`' };
                return { command: 'recall', includeQuarantined: true, json, verify };
            }
            return key ? { command: 'recall', key, json, verify } : { command: 'recall', json, verify };
        }
        case 'quarantine': {
            const [sub, id, ...extra] = rest;
            const usage = (error) => ({ command: 'quarantine', json, verify, error });
            if (sub === 'list') {
                if (id !== undefined)
                    return usage(`unexpected argument: ${id}`);
                return { command: 'quarantine', sub, json, verify };
            }
            if (sub !== 'explain' && sub !== 'release')
                return usage('`trustshell quarantine` takes list, explain <id> or release <id>');
            if (!id || !/^[1-9]\d*$/.test(id))
                return usage(`\`quarantine ${sub}\` requires a note id (a whole number; see quarantine list)`);
            if (extra.length)
                return usage(`unexpected argument: ${extra[0]}`);
            if (sub === 'explain')
                return { command: 'quarantine', sub, id, json, verify };
            const check = values['check'];
            const source = values['source'];
            const trusted = flags.has('trusted');
            if (check !== undefined && check !== 'hal')
                return usage('--check takes hal (or use --source <file> to ground it locally)');
            if ([check === 'hal', source !== undefined, trusted].filter(Boolean).length !== 1) {
                return usage('`quarantine release` takes exactly one of: --source <file> (local ground check), --check hal (network), --trusted (you vouch for it)');
            }
            if (values['page'] !== undefined && (source === undefined || !/^[1-9]\d*$/.test(values['page']))) {
                return usage('--page goes with --source and must be a whole number, 1 or more');
            }
            return { command: 'quarantine', sub, id, check, source, trusted, page: values['page'], json, verify };
        }
        case 'redact': {
            const key = rest.join(' ').trim();
            if (!key) {
                return {
                    command: 'redact',
                    json,
                    verify,
                    error: '`trustshell redact` requires <key>',
                };
            }
            return { command: 'redact', key, json, verify };
        }
        case 'bind-status':
            return { command: 'bind-status', json, verify };
        case 'traps':
            return { command: 'traps', json, verify };
        case 'ground': {
            const g = {
                source: values['source'],
                quote: values['quote'],
                page: values['page'],
                value: values['value'],
                kind: values['kind'],
                unit: values['unit'],
            };
            const usage = (error) => ({ command: 'ground', json, verify, error });
            if (!g.source || g.quote === undefined)
                return usage('`trustshell ground` requires --source <file> and --quote "<text>"');
            // A stray word is almost always an unquoted quote (`--quote walked 50 ft`): refuse it rather
            // than ground the first word alone.
            if (rest.length)
                return usage(`unexpected argument: ${rest[0]} (quote the --quote text)`);
            if (g.page !== undefined && !/^[1-9]\d*$/.test(g.page))
                return usage('--page must be a whole number, 1 or more');
            if (g.kind !== undefined && !['text', 'number', 'date'].includes(g.kind))
                return usage('--kind must be text, number or date');
            // A value with no kind to read it as would be silently ignored, so the two travel together.
            if ((g.kind === 'number' || g.kind === 'date') !== (g.value !== undefined))
                return usage('--value goes with --kind number or --kind date');
            if (g.unit !== undefined && g.kind !== 'number')
                return usage('--unit goes with --kind number');
            return { command: 'ground', json, verify, ...g, ...(echoes.length ? { echoes } : {}) };
        }
        case 'erc8004': {
            const usage = (error) => ({ command: 'erc8004', json, verify, error });
            const HASH = /^0x[0-9a-fA-F]{64}$/;
            const ALIAS = { base: 'eip155:8453', 'base-sepolia': 'eip155:84532' };
            const network = ALIAS[values['network'] ?? 'base'] ?? values['network'];
            if (rest.length !== 1 || !HASH.test(rest[0]))
                return usage('`trustshell erc8004` takes one feedback transaction hash (0x + 64 hex)');
            if (!network || !erc8004_grounding_1.GROUNDING_NETWORKS[network])
                return usage('--network must be base, base-sepolia, eip155:8453 or eip155:84532');
            if (values['payment'] !== undefined && !HASH.test(values['payment']))
                return usage('--payment must be a transaction hash (0x + 64 hex)');
            return { command: 'erc8004', json, verify, operand: rest[0], network, ...(values['payment'] ? { payment: values['payment'] } : {}) };
        }
        case 'inspect':
        case 'report':
            // Operand is OPTIONAL: inspect and report default to `.trustshell/`.
            return {
                command: cmd,
                json,
                verify,
                force: flags.has('force'),
                pai: flags.has('pai'),
                from: values['from'],
                session: values['session'],
                evidence: values['evidence'],
                name: values['name'],
                answers: values['answers'],
                ...(rest[0] !== undefined ? { operand: rest[0] } : {}),
            };
        case 'init': {
            // Operand is OPTIONAL: init defaults to cwd. `dry-run` is not a directory.
            const positional = rest[0];
            const dryWord = flags.has('pai') && positional === 'dry-run';
            return {
                command: 'init',
                json,
                verify,
                force: flags.has('force'),
                pai: flags.has('pai'),
                dryRun: flags.has('dry-run') || dryWord,
                name: values['name'],
                answers: values['answers'],
                ...(positional !== undefined && !dryWord ? { operand: positional } : {}),
            };
        }
        case 'profile': {
            const op = (0, profile_2.parseProfileOp)(rest, { why: values['why'], preset: values['preset'], answers: values['answers'] });
            return 'error' in op ? { command: 'profile', json, verify, error: op.error } : { command: 'profile', json, verify, profileOp: op };
        }
        case 'help':
            return { command: 'help', json, verify };
        case 'version':
            return { command: 'version', json, verify };
        default:
            return {
                command: 'help',
                json,
                verify,
                error: `unknown command: ${cmd}`,
            };
    }
}
/**
 * Map a HAL verdict to a process exit code. PURE + testable.
 * VETO fails the build (exit 1); NOT_CHECKED exits 2, never 0; PASS and FLAG succeed (exit 0) —
 * a soft FLAG is informational, not a gate failure, matching the SDK's `ok`.
 */
function verdictExitCode(verdict) {
    if (verdict === 'VETO')
        return exports.EXIT.VETO;
    if (verdict === 'PASS' || verdict === 'FLAG')
        return exports.EXIT.OK;
    return exports.EXIT.NOT_CHECKED;
}
/** Human-readable one-line verdict banner (no color deps — plain, CI-log-safe). */
function formatVerdictLine(r) {
    // NOT_CHECKED gets no check mark and no trust number: nothing was earned.
    if (r.verdict === 'NOT_CHECKED')
        return '○ NOT_CHECKED  HAL did not decide. This is not a pass.';
    const mark = r.verdict === 'VETO' ? '✗' : r.verdict === 'FLAG' ? '⚠' : '✓';
    return `${mark} ${r.verdict}  trust ${r.trustScore}/100`;
}
/**
 * Format a full verify result for human terminal output. "You have a receipt." is printed only
 * when a receipt was actually written: it used to print on every PASS, including runs whose
 * receipt line said NOT_CHECKED.
 */
function formatVerify(r, opts = {}) {
    const lines = [formatVerdictLine(r)];
    if (r.decisionReason)
        lines.push(`  ${r.decisionReason}`);
    if (r.evidence && r.evidence.length) {
        lines.push('  evidence:');
        for (const e of r.evidence)
            lines.push(`    - ${e}`);
    }
    if (r.verdict === 'PASS' && opts.receiptWritten === true)
        lines.push('You have a receipt. Paste another claim when you want.');
    return lines.join('\n');
}
/** `trustshell ground` exit code: the same pass / veto / not-checked codes as `verify`. PURE. */
function groundExitCode(status) {
    if (status === 'VERIFIED')
        return exports.EXIT.OK;
    if (status === 'VETO')
        return exports.EXIT.VETO;
    return exports.EXIT.NOT_CHECKED;
}
/** The original line(s) of the page that hold the span, whitespace collapsed for one display line. */
function matchedLine(pages, r) {
    // By index, not by page number: page numbers can repeat, and the span belongs to one page.
    const page = r.page_index === null ? undefined : pages[r.page_index];
    if (!page || !r.char_span)
        return null;
    const [s, e] = r.char_span;
    const from = page.text.lastIndexOf('\n', s - 1) + 1;
    const to = page.text.indexOf('\n', e);
    return page.text.slice(from, to === -1 ? undefined : to).replace(/\s+/g, ' ').trim();
}
/** Human card for `trustshell ground`: status and reason, the matched line, what it does not establish. */
function formatGround(r, pages, limitations) {
    const lines = [`${r.status}  ${r.reason}`];
    const line = matchedLine(pages, r);
    if (line !== null)
        lines.push(`${r.reason === 'page_mismatch' ? 'found on page' : 'page'} ${r.found_on_page}: ${line}`);
    if (r.status === 'NOT_CHECKED')
        lines.push('Not checked. This is not a pass.');
    lines.push('', 'What this does not establish', ...limitations.map((l) => `* ${l}`));
    return lines.join('\n');
}
/** Format a RepID result for human terminal output. */
function formatRepid(agentId, repid, tier, identity) {
    // Two fields on two lines: the score (how it has behaved) and the ID (which agent it is).
    return `${agentId}\n  RepID ${repid}  (${tier})\n${(0, identity_1.formatIdentity)(identity)}`;
}
/** Format a proof presentation for human terminal output. */
function formatProof(p) {
    const lines = [
        `${p.agentId}`,
        `  tier      ${p.tier}`,
        `  scheme    ${p.scheme ?? '(none)'}`,
        // What "verified" below does and does not cover. Never absent: a presentation built without it gets one here.
        `  class     ${(p.proofClass ?? (0, proof_class_1.proofClassOf)(p)).summary}`,
        `  createdAt ${p.createdAt ?? '(none)'}`,
        `  proof     ${p.proofBytes ? `${p.proofBytes.length} base64 chars` : '(empty)'}`,
    ];
    if (p.statement) {
        lines.push(`  statement repid_score=${p.statement.repid_score} threshold=${p.statement.threshold} tier=${p.statement.tier}`);
    }
    if (p.verification) {
        const v = p.verification;
        lines.push(v.verified
            ? `  verified  ✓ (client-side, ${v.verifierVersion})`
            : `  verified  ✗ NOT verified — ${v.error ?? 'unknown'} (${v.verifierVersion})`);
    }
    // Every field above but the agent id is engine text. Cleaned per line, so no control sequence can erase the
    // class line and no newline inside a field can add a fake "verified" line (Strix, #728).
    return lines.map((l) => (0, action_evidence_1.cleanCodePoints)(l)).join('\n');
}
const CLAIM_LABEL = {
    integrity: 'Integrity',
    authenticity: 'Authenticity',
    observation: 'Observation',
    correctness: 'Correctness',
    authorization: 'Authorization',
    containment: 'Containment',
};
/** `trustshell receipt`: the hash check, then the six claims one by one. Deliberately no rollup line. */
function formatKernelReceipt(r) {
    if (!r.ok)
        return `receipt NOT read: ${r.detail} (${r.reason})`;
    const a = r.authenticity;
    const signer = a.status === 'AUTHENTIC' ? `✓ AUTHENTIC, signature verified here under the pinned key with sha256 fingerprint ${a.fingerprint}` : `${a.status}: ${a.detail}`;
    const lines = [`kernel receipt ${r.receipt_id}`, `  hash  ✓ recomputed here, matches ${r.receipt.header.receipt_hash}`, `  signer ${signer}`, ''];
    if (!r.six_claims)
        return [...lines, `  six claims not shown: ${r.six_claims_note}`].join('\n');
    lines.push('  There is no single verdict. Six separate claims, each with its own gaps:');
    for (const k of kernel_client_1.SIX_CLAIM_KEYS) {
        const c = r.six_claims.predicate.claims[k];
        lines.push(`  ${CLAIM_LABEL[k].padEnd(14)} ${c.status.padEnd(14)} ${c.statement}`);
        if (c.gaps.length)
            lines.push(`  ${''.padEnd(29)} does not establish: ${c.gaps.join(' · ')}`);
    }
    lines.push('', '  What this receipt does not establish:', ...r.six_claims.predicate.what_this_does_not_establish.map((g) => `    - ${g}`));
    return lines.join('\n');
}
/** `trustshell verify-receipt`: the OFFLINE six-claim verdict, same layout as `receipt`, no rollup. */
function formatOfflineVerify(r) {
    const sealer = r.sealer.trusted
        // This is the key's sha256 FINGERPRINT, not the key. Labelled as one because the demo prints
        // the key itself on the `--root` line below it, and two unlabelled hex strings both called
        // "key" sent first users to paste the fingerprint into --root (FIRST_USER_VERIFICATION #3).
        ? `✓ trusted — signature verified here under the pinned key with sha256 fingerprint ${r.sealer.fingerprint} (--root takes the key, not this fingerprint)`
        : `not trusted — ${r.sealer.note || 'no signer pinned'}`;
    const env = r.reconciliation.engine_envelope === 'BOUND' ? 'bound'
        : r.reconciliation.engine_envelope === 'PRESENT_UNBOUND' ? 'present but does NOT bind this receipt (ignored)'
            : 'absent';
    const lines = [
        `TrustLattice offline verdict — ${r.receipt_id ?? 'unknown'} (${r.schema})`,
        `  sealer   ${sealer}`,
        `  envelope ${env}`,
        '',
        '  There is no single verdict. Six separate claims, each with its own gaps:',
    ];
    for (const k of kernel_client_1.SIX_CLAIM_KEYS) {
        const c = r.claims[k];
        lines.push(`  ${CLAIM_LABEL[k].padEnd(14)} ${c.status.padEnd(14)} ${c.statement}`);
        if (c.gaps.length)
            lines.push(`  ${''.padEnd(29)} does not establish: ${c.gaps.join(' · ')}`);
    }
    if (r.reconciliation.downgraded.length)
        lines.push('', `  downgraded to NOT_CHECKED — attested in the envelope but not independently verified here: ${r.reconciliation.downgraded.join(', ')}`);
    lines.push('', '  What this verification does not establish:', ...r.limitations.map((g) => `    - ${g}`));
    // Receipt/envelope strings (statements, gaps, reason text) are attacker-authored. Strip terminal
    // escapes before they reach a human's console, keeping newlines so the layout above survives.
    return (0, action_evidence_1.cleanCodePoints)(lines.join('\n'), true);
}
/**
 * Exit code for verify-receipt. OK requires BOTH: integrity re-derived VERIFIED here AND the sealer
 * confirmed against a caller-pinned trusted root. Integrity-VERIFIED-but-unpinned (public posture,
 * unaccountable signer) is NOT a pass — it exits NOT_CHECKED, never 0, so CI can never read an
 * unaccountable receipt as success. FAILED integrity is a hard veto.
 */
function verifyReceiptExitCode(r) {
    const s = r.claims.integrity.status;
    if (s === 'FAILED')
        return exports.EXIT.VETO;
    if (s === 'VERIFIED' && r.sealer.trusted)
        return exports.EXIT.OK;
    return exports.EXIT.NOT_CHECKED;
}
/** Build the SDK client from env (apiKey + apiUrl are both optional). */
function makeClient() {
    return new trustshell_1.TrustShell({
        apiKey: process.env.REPID_API_KEY?.trim() || undefined,
        apiUrl: process.env.TRUSTSHELL_API_URL?.trim() || undefined,
    });
}
const realIO = {
    out: (s) => process.stdout.write((0, scrub_print_1.scrubPrinted)(s) + '\n'),
    err: (s) => process.stderr.write((0, scrub_print_1.scrubPrinted)(s) + '\n'),
};
/**
 * Execute a parsed command against a client and return the process exit code.
 * The client is injected so tests can pass a mock (no live network).
 */
/** `quarantine list`: one line per held note: id, source, reason. Never the text (use explain). */
function formatQuarantineList(rows) {
    if (rows.length === 0)
        return 'quarantined COUNT 0';
    const lines = rows.map((r) => `${r.id}  source=${r.source}  reason=${r.reason ?? 'untrusted, not yet checked'}`);
    return [...lines, `quarantined COUNT ${rows.length}`].join('\n');
}
/** `quarantine explain <id>`: the whole taint record, one field per line. */
function formatQuarantineRecord(r) {
    return [
        `note ${r.id}`,
        `provenance  ${r.provenance}`,
        `source      ${r.source}`,
        `quarantined ${r.quarantined ? 'yes' : 'no'}`,
        `reason      ${r.reason ?? '-'}`,
        `released_by ${r.released_by ?? '-'}`,
        `released_at ${r.released_at ?? '-'}`,
        `source_doc  ${r.source_recorded ? 'recorded (sha256): a ground release must present this document' : 'none recorded: a ground release is NOT_CHECKED'}`,
        `created_at  ${r.created_at}`,
        `text        ${r.body === null ? '[withheld: injection-looking text is described, never printed]' : r.body}`,
    ].join('\n');
}
async function run(args, client, io = realIO) {
    if (args.error) {
        // The error, then where the help is: not the help itself. HELP is ~290 lines, and printed after the
        // error it pushed the one line the reader needed off the top of the terminal.
        io.err(`error: ${args.error}`);
        io.err(`Run \`${(0, version_1.selfCommand)(exports.VERSION)} help\` for the commands and their options.`);
        return exports.EXIT.USAGE;
    }
    switch (args.command) {
        case 'help':
            io.out(HELP);
            return exports.EXIT.OK;
        case 'version':
            io.out(exports.VERSION);
            return exports.EXIT.OK;
        case 'status': {
            const text = await (0, status_1.buildStatusReport)({ env: process.env, fetchImpl: fetch });
            io.out(args.json ? JSON.stringify((0, status_1.statusJsonFromText)(text), null, 2) : text);
            return exports.EXIT.OK;
        }
        case 'remember': {
            if (args.untrusted) {
                try {
                    let sourceText = null;
                    if (args.sourceFile !== undefined) {
                        // Local file only. Opens no socket. Only its sha256 is stored.
                        const fs = require('node:fs');
                        try {
                            sourceText = fs.readFileSync(args.sourceFile, 'utf8');
                        }
                        catch {
                            io.err(`remember: cannot read the source file: ${args.sourceFile}`);
                            return exports.EXIT.USAGE;
                        }
                    }
                    const rec = (0, quarantine_1.rememberUntrusted)(String(args.operand ?? ''), {
                        source: args.source ?? (args.sourceFile !== undefined ? `file:${args.sourceFile}` : 'cli:remember'),
                        sourceText,
                    });
                    if (args.json)
                        io.out(JSON.stringify(rec, null, 2));
                    else {
                        io.out(`quarantined ${rec.id} (${rec.reason})`);
                        io.err(`untrusted by default. If you wrote it yourself: trustshell quarantine release ${rec.id} --trusted (or remember --trusted next time)`);
                    }
                    return exports.EXIT.OK;
                }
                catch (e) {
                    if (e?.message === 'remember refused') {
                        io.err('remember refused');
                        return exports.EXIT.USAGE;
                    }
                    io.err(`remember failed: ${e?.message ?? String(e)}`);
                    return exports.EXIT.RUNTIME;
                }
            }
            try {
                const value = String(args.operand ?? '');
                if ((0, remember_1.refusedValue)(value)) {
                    io.err('remember refused');
                    return exports.EXIT.USAGE;
                }
                if (args.key) {
                    // MESSAGE ONLY — rememberKey below is the enforcement point, and it checks the key
                    // itself. This branch exists so the refusal can name WHICH argument was the problem.
                    // `remember` takes two positionals, so the common failure is reversing them; a bare
                    // "remember refused" then sends the user hunting through a value that was fine.
                    // The offending text is never echoed: naming the position is enough to fix the call.
                    if ((0, remember_1.refusedValue)(args.key)) {
                        io.err('remember refused — the KEY looks like a credential. Arguments reversed? Usage: remember KEY VALUE');
                        return exports.EXIT.USAGE;
                    }
                    const stored = (0, remember_1.rememberKey)(args.key, value);
                    if (!stored) {
                        io.err('remember refused');
                        return exports.EXIT.USAGE;
                    }
                }
                else {
                    const held = (0, remember_1.rememberNote)(value);
                    if (held) {
                        io.out(`quarantined ${held.id} (${held.reason})`);
                        io.err('--trusted vouches for who wrote it, not for what it says: injection-looking text is held anyway.');
                        return exports.EXIT.OK;
                    }
                }
                io.out('remembered');
                return exports.EXIT.OK;
            }
            catch (e) {
                io.err(`remember failed: ${e?.message ?? String(e)}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'learn':
            return (0, cli_1.runLearn)(args.learnArgv ?? [], io);
        case 'bundle':
            // Local files only. Opens no socket.
            return (0, bundle_1.runBundle)(args.bundleArgv ?? [], io);
        case 'guard':
            // Local files only. Opens no socket.
            if (args.guardArgv?.[0] === 'hook')
                return (0, guard_hook_1.runGuardHook)(args.guardArgv.slice(1), io, guard_hook_1.readHookStdin);
            if (args.guardArgv?.[0] === 'hook-settings')
                return (0, guard_hook_1.runHookSettings)(args.guardArgv.slice(1), io);
            return (0, guard_1.runGuard)(args.guardArgv ?? [], io);
        case 'record':
            // Local sqlite file only. Opens no socket.
            return (0, record_1.runRecord)(args.recordArgv ?? [], io);
        case 'rules':
            // Reads the rules file and stdin. Opens no socket.
            return (0, rules_1.runRules)(args.rulesArgv ?? [], io);
        case 'run':
            // Starts the caller's command only after the policy allows it.
            return (0, guard_1.runRun)(args.runArgv ?? [], io);
        case 'trust-report':
            // Local files only. Opens no socket.
            return (0, trust_report_1.runTrustReport)(args.trustReportArgv ?? [], io);
        case 'sandbox':
            // Local files only: the owner step that promotes a `run --sandbox` mission's quarantined outbox.
            return (0, run_1.sandboxCli)(args.sandboxArgv ?? [], io);
        case 'recall': {
            try {
                io.out(args.key ? (0, recall_1.recallKey)(args.key) : (0, recall_1.recallNotes)(process.env, { includeQuarantined: args.includeQuarantined }));
                return exports.EXIT.OK;
            }
            catch (e) {
                io.err(`recall failed: ${e?.message ?? String(e)}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'redact': {
            try {
                io.out((0, redact_key_1.redactKey)(args.key));
                return exports.EXIT.OK;
            }
            catch (e) {
                io.err(`redact failed: ${e?.message ?? String(e)}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'quarantine': {
            try {
                if (args.sub === 'list') {
                    const rows = (0, quarantine_1.listQuarantined)();
                    if (args.json)
                        io.out(JSON.stringify(rows, null, 2));
                    else
                        io.out(formatQuarantineList(rows));
                    return exports.EXIT.OK;
                }
                const id = Number(args.id);
                if (args.sub === 'explain') {
                    const rec = (0, quarantine_1.explainQuarantine)(id);
                    if (!rec) {
                        io.err(`NOT_CHECKED no note with id ${id}`);
                        return exports.EXIT.NOT_CHECKED;
                    }
                    io.out(args.json ? JSON.stringify(rec, null, 2) : formatQuarantineRecord(rec));
                    return exports.EXIT.OK;
                }
                // release
                let outcome;
                if (args.trusted) {
                    outcome = (0, quarantine_1.releaseByOperator)(id);
                }
                else if (args.check === 'hal') {
                    outcome = await (0, quarantine_hal_1.releaseByHal)(id);
                }
                else {
                    // Local file only. Opens no socket.
                    const fs = require('node:fs');
                    let text;
                    try {
                        text = fs.readFileSync(args.source, 'utf8');
                    }
                    catch {
                        io.err(`quarantine release: cannot read the source file: ${args.source}`);
                        return exports.EXIT.USAGE;
                    }
                    outcome = (0, quarantine_1.releaseByGround)(id, text, {
                        page: args.page === undefined ? null : Number(args.page),
                        sourceLabel: `source ${args.source}`,
                    });
                }
                const { ground: _g, claim: _c, ...plain } = outcome;
                if (args.json)
                    io.out(JSON.stringify(plain, null, 2));
                else if (outcome.released)
                    io.out(`released ${outcome.id} by ${outcome.released_by}`);
                else
                    io.out(`${outcome.status === 'HELD' ? 'held' : outcome.status} ${outcome.id}: ${outcome.reason}`);
                return (0, quarantine_1.releaseExitCode)(outcome);
            }
            catch (e) {
                io.err(`quarantine failed: ${e?.message ?? String(e)}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'bind-status': {
            const text = await (0, bind_status_1.bindStatusText)({ env: process.env, fetchImpl: fetch });
            io.out(text);
            return exports.EXIT.OK;
        }
        case 'traps': {
            const rows = (0, traps_1.buildTrapsList)(process.cwd());
            io.out((0, traps_1.formatTrapsList)(rows, args.json));
            return exports.EXIT.OK;
        }
        case 'ground': {
            // Local file only. Opens no socket.
            const fs = require('node:fs');
            let text;
            try {
                text = fs.readFileSync(args.source, 'utf8');
            }
            catch {
                io.err(`ground: cannot read the source file: ${args.source}`);
                return exports.EXIT.USAGE;
            }
            const pages = (0, ground_1.splitPages)(text);
            const [receipt] = (0, ground_1.groundClaims)([
                {
                    quote: args.quote,
                    page: args.page === undefined ? null : Number(args.page),
                    value: args.value ?? null,
                    kind: (args.kind ?? 'text'),
                    unit: args.unit,
                },
            ], pages, { predictedBy: 'caller', echoes: args.echoes });
            const r = receipt;
            if (args.json)
                io.out(JSON.stringify(r, null, 2));
            else
                io.out(formatGround(r.check, pages, r.limitations));
            return groundExitCode(r.check.status);
        }
        case 'erc8004': {
            // Public chain reads only, to the network's fixed RPC. The feedback file is never fetched.
            if (process.env.OFFLINE === '1') {
                if (args.json)
                    io.out(JSON.stringify({ grounded: 'not_measured', reason: claim_1.OFFLINE_REASON }, null, 2));
                else
                    io.out(`NOT_CHECKED: ${claim_1.OFFLINE_REASON}. This is not a pass.`);
                return exports.EXIT.NOT_CHECKED;
            }
            const network = args.network;
            let r;
            try {
                r = await (0, erc8004_grounding_1.groundFeedback)((0, erc8004_grounding_1.httpRpc)(erc8004_grounding_1.GROUNDING_NETWORKS[network].rpc), network, args.operand, { paymentTx: args.payment });
            }
            catch (e) {
                if (e instanceof optional_ethers_1.MissingDependencyError) {
                    io.err(e.message);
                    return exports.EXIT.RUNTIME;
                }
                throw e;
            }
            if (args.json)
                io.out(JSON.stringify(r, null, 2));
            else {
                const lines = [
                    `agent ${r.agentId ?? '-'}  rater ${r.rater ?? '-'}  payment ${r.paymentTx ?? '-'} (${r.paymentSource ?? '-'})  payee ${r.payee ?? '-'}  amount ${r.amount ?? '-'}`,
                    ...Object.entries(r.facts).map(([f, v]) => `${v.padEnd(13)} ${f.padEnd(27)} ${r.detail[f] ?? ''}`),
                    '',
                    `grounded: ${r.grounded}${r.grounded === 'not_measured' ? ' (this is not a pass)' : ''}`,
                ];
                io.out(lines.join('\n'));
            }
            return r.grounded === 'yes' ? exports.EXIT.OK : r.grounded === 'no' ? exports.EXIT.VETO : exports.EXIT.NOT_CHECKED;
        }
        case 'verify':
        case 'evaluate': {
            // SEC F3: OFFLINE=1 sends nothing. This used to print NOT_CHECKED AFTER the claim had gone to HAL.
            if (process.env.OFFLINE === '1') {
                if (args.json) {
                    io.out(JSON.stringify({
                        receipt_written: 'NOT_CHECKED',
                        family_host_verdict: 'NOT_CHECKED',
                        firstPass: 'first-pass NOT_CHECKED',
                        receipt_id: 'NOT_CHECKED',
                        reason: claim_1.OFFLINE_REASON,
                    }, null, 2));
                }
                else {
                    io.out(`NOT_CHECKED: ${claim_1.OFFLINE_REASON}. This is not a pass.`);
                }
                return exports.EXIT.NOT_CHECKED;
            }
            const claim = String(args.operand ?? '');
            const lane = await (0, laya_lane_1.resolveLayaLane)(claim, process.env, fetch);
            if (lane === 'ask') {
                io.out('ASK');
                return exports.EXIT.ASK;
            }
            if (lane === 'cheap') {
                const verdictLine = 'laya cheap NOT_CHECKED';
                if (args.json) {
                    io.out(JSON.stringify({
                        receipt_written: false,
                        family_host_verdict: verdictLine,
                    }, null, 2));
                }
                else {
                    io.out(verdictLine);
                }
                // Laya's cheap lane sends nothing to HAL, so nothing was checked: exit 2, never the PASS code.
                return exports.EXIT.NOT_CHECKED;
            }
            const honestyPromise = (0, status_1.loadHonestyBody)({ env: process.env, fetchImpl: fetch });
            const passFrom = (body) => (body == null ? ['first-pass NOT_CHECKED'] : (0, status_1.firstPassLines)(body)).join('\n');
            try {
                const r = await (0, action_envelope_1.runEnvelopedAction)({ origin: 'Cli', actionClass: 'verify', policyId: 'hal' }, () => client.verifyOutput(args.operand));
                const body = await honestyPromise;
                const pass = passFrom(body);
                const posted = await (0, status_1.postHalReceipt)({
                    env: process.env,
                    fetchImpl: fetch,
                    body,
                    verdict: r.verdict,
                });
                const receipt = posted.status;
                if (args.json) {
                    const payload = {
                        receipt_written: (0, status_1.receiptWrittenValue)(receipt),
                        family_host_verdict: (0, status_1.familyHostVerdictLine)(body, r.verdict),
                        ...r,
                        firstPass: pass,
                    };
                    payload.receipt_id = posted.receiptId;
                    const counted = (0, status_1.firstPassObject)(body);
                    if (counted)
                        payload.first_pass = counted;
                    const postHal = (0, status_1.postHalValue)(body);
                    if (postHal)
                        payload.post_hal = postHal;
                    const honestyRows = (0, status_1.honestyRowsValue)(body);
                    if (honestyRows !== undefined)
                        payload.honesty_rows = honestyRows;
                    io.out(JSON.stringify(payload, null, 2));
                }
                else {
                    io.out(formatVerify(r, { receiptWritten: (0, status_1.receiptWrittenValue)(receipt) === true }));
                    io.out(pass);
                    if ((0, status_1.trustshellApiUrlSet)(process.env))
                        io.out((0, status_1.honestyRowsLine)(body));
                    io.out(`receipt-id ${posted.receiptId}`);
                    const receiptLine = (0, status_1.receiptHumanLine)(receipt);
                    if (receiptLine)
                        io.out(receiptLine);
                    io.out((0, status_1.familyHostVerdictLine)(body, r.verdict));
                }
                return verdictExitCode(r.verdict);
            }
            catch (e) {
                io.err(`verify failed: ${e?.message ?? String(e)}`);
                const body = await honestyPromise;
                io.out(passFrom(body));
                if ((0, status_1.trustshellApiUrlSet)(process.env))
                    io.out((0, status_1.honestyRowsLine)(body));
                return exports.EXIT.RUNTIME;
            }
        }
        case 'repid': {
            try {
                const r = await client.getRepID(args.operand);
                if (args.json)
                    io.out(JSON.stringify(r, null, 2));
                else
                    io.out(formatRepid(r.agentId, r.repid, r.tier, r.identity));
                return exports.EXIT.OK;
            }
            catch (e) {
                io.err(`repid failed: ${e?.message ?? String(e)}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'receipt': {
            // kernelReceipt never throws; every failure comes back as { ok: false }.
            const r = await (0, kernel_client_1.kernelReceipt)(args.operand, {
                apiKey: process.env.REPID_API_KEY?.trim() || undefined,
                apiUrl: process.env.TRUSTSHELL_API_URL?.trim() || undefined,
            });
            if (args.json)
                io.out(JSON.stringify(r, null, 2));
            else
                (r.ok ? io.out : io.err)(formatKernelReceipt(r));
            if (r.ok)
                return exports.EXIT.OK;
            return r.reason === 'receipt_hash_mismatch' || r.reason === 'receipt_not_authentic' ? exports.EXIT.VETO : exports.EXIT.RUNTIME;
        }
        case 'verify-receipt': {
            const file = args.operand;
            let raw;
            try {
                raw = (0, decode_text_1.decodeText)((0, node_fs_1.readFileSync)(file));
            }
            catch (e) {
                io.err(`verify-receipt: cannot read ${file}: ${e.message}`);
                return exports.EXIT.USAGE;
            }
            if (raw.length > action_evidence_1.MAX_CLAIMS_FILE_BYTES) {
                io.err(`verify-receipt: ${file} is too large (> ${action_evidence_1.MAX_CLAIMS_FILE_BYTES} bytes)`);
                return exports.EXIT.USAGE;
            }
            let doc;
            try {
                doc = JSON.parse(raw);
            }
            catch {
                io.err(`verify-receipt: ${file} is not valid JSON`);
                return exports.EXIT.USAGE;
            }
            // Unwrap a golden wrapper / engine receipt_response down to { receipt, six_claims }, else a bare receipt.
            let obj = doc;
            if (obj && typeof obj === 'object' && obj['receipt_response'] && typeof obj['receipt_response'] === 'object')
                obj = obj['receipt_response'];
            const receipt = obj && typeof obj === 'object' && 'receipt' in obj ? obj['receipt'] : obj;
            let envelope = obj && typeof obj === 'object' ? obj['six_claims'] : undefined;
            if (args.envelope) {
                try {
                    envelope = JSON.parse((0, decode_text_1.decodeText)((0, node_fs_1.readFileSync)(args.envelope)));
                }
                catch (e) {
                    io.err(`verify-receipt: cannot read --envelope ${args.envelope}: ${e.message}`);
                    return exports.EXIT.USAGE;
                }
            }
            // An --as-of that cannot be read is a usage error, refused at the boundary — never silently
            // treated as "now" or dropped, which would let a stale policy read as fresh.
            const anchor = args.asOf === undefined ? null : (0, verify_receipt_1.asOfEpoch)(args.asOf);
            if (anchor !== null && 'unreadable' in anchor) {
                io.err(`verify-receipt: cannot read --as-of ${JSON.stringify(args.asOf)} (${anchor.unreadable}); pass a unix epoch or an RFC3339 timestamp`);
                return exports.EXIT.USAGE;
            }
            const trustedRoots = args.root ? args.root.split(',').map((s) => s.trim()).filter(Boolean) : [];
            const result = await (0, verify_receipt_1.verifyReceiptOffline)(receipt, { trustedRoots, asOf: args.asOf, engineEnvelope: envelope });
            const code = verifyReceiptExitCode(result);
            if (args.json)
                io.out((0, action_evidence_1.terminalSafeJson)(result));
            else
                (code === exports.EXIT.VETO ? io.err : io.out)(formatOfflineVerify(result));
            return code;
        }
        case 'sign-receipt': {
            const file = args.operand;
            let raw;
            try {
                raw = (0, decode_text_1.decodeText)((0, node_fs_1.readFileSync)(file === '-' ? 0 : file)); // fd 0 = stdin
            }
            catch (e) {
                io.err(`sign-receipt: cannot read ${file === '-' ? 'stdin' : file}: ${e.message}`);
                return exports.EXIT.USAGE;
            }
            if (raw.length > action_evidence_1.MAX_CLAIMS_FILE_BYTES) {
                io.err(`sign-receipt: input is too large (> ${action_evidence_1.MAX_CLAIMS_FILE_BYTES} bytes)`);
                return exports.EXIT.USAGE;
            }
            let body;
            try {
                body = JSON.parse(raw);
            }
            catch {
                io.err(`sign-receipt: input is not valid JSON`);
                return exports.EXIT.USAGE;
            }
            if (!body || typeof body !== 'object' || typeof body.header !== 'object' || body.header === null) {
                io.err('sign-receipt: the body must be a JSON object with a "header" object');
                return exports.EXIT.USAGE;
            }
            try {
                const dir = (0, guardrails_1.trustshellHome)(process.env);
                const { key, created, path } = (0, install_key_1.signingKey)(dir);
                const receipt = await (0, owner_receipt_1.signOwnerReceipt)(body, key);
                // The receipt to stdout stays machine-clean (pipe it, or `> r.json`); the human-facing pin
                // and the warning that this is a self-attestation go to stderr so they never corrupt the JSON.
                io.out(JSON.stringify(receipt, null, 2));
                if (created)
                    io.err(`sign-receipt: created a new install key at ${path}`);
                io.err(`sign-receipt: sealed as owner-self-signed. A verifier confirms the SEAL with:`);
                io.err(`  ${(0, version_1.selfCommand)(exports.VERSION)} verify-receipt <file> --root ${(0, owner_receipt_1.installKeyRootHex)(key)}`);
                io.err(`This proves authorship and that the bytes are whole — NOT that the engine permitted the action, and it earns no production RepID.`);
                return exports.EXIT.OK;
            }
            catch (e) {
                io.err(`sign-receipt: could not seal the receipt: ${e instanceof optional_ethers_1.MissingDependencyError ? e.message : e.message}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'demo': {
            // The whole offline loop in one command: seal a sample receipt with this install's key, then verify
            // it HERE under that key. No network, no account, no file written. "Receipts, not promises" in ~2 s.
            try {
                const dir = (0, guardrails_1.trustshellHome)(process.env);
                const { key, created, path: keyPath } = (0, install_key_1.signingKey)(dir);
                const body = {
                    header: { receipt_id: `demo-${Date.now().toString(36)}`, prev_receipt_id: null, prev_hash: null, created_at: new Date().toISOString(), env: { network: 'base-sepolia', chain_id: 84532, is_simulated: true } },
                    subject: { agent: { agent_id: 'demo-agent', agent_name: 'trustshell demo' }, owner: { wallet: null, assurance: null, status: 'none' } },
                    request: { tool: { name: 'read_file', class: 'read' }, origin: 'Cli', args_hash: `0x${'de'.repeat(32)}`, amount_raw: null, payee: null, asset: null, chain_id: null },
                    decision: { verdict: 'ALLOW', blocking: false, executed: true, reasons: ['sample action for the demo'], checks: [{ name: 'local', outcome: 'PASS', source: 'owner' }], does_not_attest: [], policy: { policy_hash: null, signer: null, signature: 'NOT_CHECKED', expires_at: null, revocation: 'NOT_CHECKED' }, limits: {}, laya: { lane: null, mode: 'shadow', consulted: false } },
                    payment: { status: 'none' },
                    verification: { status: 'none' },
                };
                const receipt = await (0, owner_receipt_1.signOwnerReceipt)(body, key);
                const pin = (0, owner_receipt_1.installKeyRootHex)(key);
                const result = await (0, verify_receipt_1.verifyReceiptOffline)(receipt, { trustedRoots: [pin] });
                const code = verifyReceiptExitCode(result);
                if (args.json) {
                    io.out((0, action_evidence_1.terminalSafeJson)({ receipt, verify: result, root: pin }));
                    return code;
                }
                if (created)
                    io.err(`demo: created a new install key at ${keyPath}`);
                io.out('trustshell demo — the offline receipt loop, start to finish:');
                io.out('');
                io.out(`  1. SEALED a sample receipt with this install's own key (provenance: ${receipt.header.provenance ?? 'owner-self-signed'}).`);
                io.out('  2. VERIFIED it here, offline, under that key:');
                io.out('');
                io.out(formatOfflineVerify(result));
                io.out('');
                io.out('Do the same with your own receipt body — still offline, no account:');
                io.out(`  ${(0, version_1.selfCommand)(exports.VERSION)} sign-receipt your-body.json > r.json`);
                io.out(`  ${(0, version_1.selfCommand)(exports.VERSION)} verify-receipt r.json --root ${pin}`);
                io.err('');
                io.err('An owner self-signature proves AUTHORSHIP + wholeness only — not that the engine permitted the action, and it earns no production RepID. Offline, a non-owner key reaches at most ISSUER_ATTESTED (attested under a named key, not a finding of independence); independence and RepID are the engine\'s call.');
                return code;
            }
            catch (e) {
                io.err(`demo: could not seal the sample receipt: ${e instanceof optional_ethers_1.MissingDependencyError ? e.message : e.message}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'proof': {
            try {
                const p = await client.presentProof(args.operand, { verify: args.verify });
                // Engine text: terminalSafeJson escapes the C1 and bidi characters JSON.stringify leaves raw (Strix, #728).
                if (args.json)
                    io.out((0, action_evidence_1.terminalSafeJson)(p));
                else
                    io.out(formatProof(p));
                // When --verify was requested, a proof that did not verify is a hard failure —
                // never let a non-verified proof read as success (HONESTY, mirrors the MCP).
                if (args.verify && p.verification?.verified !== true) {
                    io.err('proof was NOT verified client-side — do not claim the RepID proof is verified.');
                    return exports.EXIT.RUNTIME;
                }
                return exports.EXIT.OK;
            }
            catch (e) {
                io.err(`proof failed: ${e?.message ?? String(e)}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'badge': {
            try {
                // A badge is a shareable CLAIM, so we always verify the proof before rendering.
                // The badge itself is honest (green only on a true local verification), and the
                // exit code mirrors that: a non-verified badge must not read as success in CI.
                const p = await client.presentProof(args.operand, { verify: true });
                const status = (0, badge_1.proofBadgeStatus)(p);
                if (args.json) {
                    io.out((0, action_evidence_1.terminalSafeJson)(status));
                }
                else if (args.markdown) {
                    io.out((0, badge_1.renderProofBadgeMarkdown)(p));
                }
                else {
                    io.out((0, badge_1.renderProofBadge)(p));
                }
                if (status.state !== 'verified') {
                    io.err(`badge rendered in '${status.state}' state — ${status.detail}. ` +
                        `It is honest, but do NOT present it as a verified proof.`);
                    return exports.EXIT.RUNTIME;
                }
                return exports.EXIT.OK;
            }
            catch (e) {
                io.err(`badge failed: ${e?.message ?? String(e)}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'check': {
            if (!(0, claim_1.isUrlOperand)(String(args.operand ?? ''))) {
                return runClaimCheck(String(args.operand ?? ''), args.json, io);
            }
            // SEC F3: OFFLINE=1 does not ask GitHub either. (The sentence form stops inside classifyClaim.)
            if (process.env.OFFLINE === '1') {
                if (args.json)
                    io.out(JSON.stringify({ verdict: 'NOT_CHECKED', reason: claim_1.OFFLINE_REASON }, null, 2));
                else
                    io.out(`NOT_CHECKED: ${claim_1.OFFLINE_REASON}. This is not a pass.`);
                return exports.EXIT.NOT_CHECKED;
            }
            if (args.claims !== undefined || args.claimsFile !== undefined)
                return runClaimsAgainstRun(args, io);
            // GitHub-only. Deliberately does NOT touch `client` — no backend, no key,
            // no account. That independence is the command's entire value.
            try {
                const r = await (0, check_1.runCheck)(args.operand);
                if (args.json)
                    io.out(JSON.stringify(r, null, 2));
                else
                    io.out((0, check_1.formatCheckCard)(r));
                return (0, check_1.checkExitCode)(r.verdict);
            }
            catch (e) {
                if (e instanceof check_1.CheckError) {
                    io.err(`check failed: ${e.message}`);
                    return e.usage ? exports.EXIT.USAGE : exports.EXIT.RUNTIME;
                }
                io.err(`check failed: ${e?.message ?? String(e)}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'init': {
            if (args.pai && args.dryRun) {
                io.out('NOT_MINTED');
                return exports.EXIT.OK;
            }
            if (args.pai) {
                const fs = require('node:fs');
                const { spawnSync } = require('node:child_process');
                const r = runInitPai({
                    exists: (p) => fs.existsSync(p),
                    spawn: (cmd, argv) => spawnSync(cmd, argv, { stdio: 'inherit' }),
                }, { cliDir: __dirname, name: args.name, answers: args.answers, force: args.force });
                if (r.missing) {
                    io.err(`init --pai: ${exports.INIT_PAI_SCRIPT} is not in this install.`);
                    io.err(`equivalent path: ${exports.INIT_PAI_DOC}`);
                    return r.code;
                }
                return r.code;
            }
            // No network, no account, no telemetry. One directory, one file.
            const fs = require('node:fs');
            const impl = {
                exists: (p) => fs.existsSync(p),
                mkdirp: (p) => { fs.mkdirSync(p, { recursive: true }); },
                writeFile: (p, data) => { fs.writeFileSync(p, data, 'utf8'); },
            };
            try {
                const r = (0, init_1.runInit)(impl, { cwd: args.operand ?? '.', force: args.force === true });
                if (args.json)
                    io.out(JSON.stringify(r, null, 2));
                else
                    io.out((0, init_1.formatInitCard)(r));
                return (0, init_1.initExitCode)(r.outcome);
            }
            catch (e) {
                io.err(`init failed: ${e?.message ?? String(e)}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'profile':
            // Local file only. Opens no socket.
            return (0, profile_2.runProfile)(args.profileOp ?? { op: 'show' }, { ...io, ask: (0, profile_2.terminalAsk)() }, (0, profile_2.nodeProfileFs)(), args.json);
        case 'inspect': {
            // Local file only. Opens no socket.
            const fs = require('node:fs');
            const path = args.operand ?? `${init_1.TRUSTSHELL_DIR}/session.jsonl`;
            try {
                if (!fs.existsSync(path)) {
                    // A missing log is NOT CHECKED, never "clean". Exit 3.
                    const r = (0, inspect_1.noLog)(path);
                    if (args.json)
                        io.out((0, action_evidence_1.terminalSafeJson)(r));
                    else
                        io.out((0, inspect_1.formatInspectCard)(r));
                    return (0, inspect_1.inspectExitCode)(r.verdict);
                }
                const text = fs.readFileSync(path, 'utf8');
                const from = args.from;
                if (from !== undefined && from !== 'trustshell' && from !== 'claude-code') {
                    io.err(`inspect: unknown --from format "${from}" (known: trustshell, claude-code)`);
                    return exports.EXIT.USAGE;
                }
                const r = from === 'claude-code' ? (0, inspect_1.readClaudeCode)(text, path) : (0, inspect_1.verifyChain)(text, path);
                if (args.json)
                    io.out((0, action_evidence_1.terminalSafeJson)(r));
                else
                    io.out((0, inspect_1.formatInspectCard)(r));
                if (r.verdict === 'BROKEN' && isGuardLedger(text))
                    io.err(exports.GUARD_LEDGER_NOT_A_SESSION_LOG);
                return (0, inspect_1.inspectExitCode)(r.verdict);
            }
            catch (e) {
                io.err(`inspect failed: ${e?.message ?? String(e)}`);
                return exports.EXIT.RUNTIME;
            }
        }
        case 'report': {
            // NO FETCH. External evidence arrives as a file the operator produced with
            // `check --json`. There is deliberately no URL parameter here.
            const fs = require('node:fs');
            try {
                const sessionPath = args.session ?? `${init_1.TRUSTSHELL_DIR}/session.jsonl`;
                const session = fs.existsSync(sessionPath)
                    ? (0, inspect_1.verifyChain)(fs.readFileSync(sessionPath, 'utf8'), sessionPath)
                    : null;
                let evidence = null;
                if (args.evidence !== undefined) {
                    if (!fs.existsSync(args.evidence)) {
                        io.err(`report: evidence file not found: ${args.evidence}`);
                        return exports.EXIT.USAGE;
                    }
                    try {
                        evidence = JSON.parse((0, decode_text_1.decodeText)(fs.readFileSync(args.evidence)));
                    }
                    catch {
                        io.err(`report: evidence file is not valid JSON: ${args.evidence}`);
                        return exports.EXIT.USAGE;
                    }
                }
                const profilePath = `${init_1.TRUSTSHELL_DIR}/${init_1.PROFILE_FILE}`;
                const profile = fs.existsSync(profilePath)
                    ? (0, profile_1.parseProfile)(fs.readFileSync(profilePath, 'utf8')).profile
                    : (0, profile_1.defaultProfile)();
                const r = (0, report_1.buildReport)({ session, evidence, profile });
                if (args.json)
                    io.out((0, action_evidence_1.terminalSafeJson)(r));
                else
                    io.out((0, report_1.formatReportCard)(r));
                return (0, report_1.reportExitCode)(r.verdict);
            }
            catch (e) {
                io.err(`report failed: ${e?.message ?? String(e)}`);
                return exports.EXIT.RUNTIME;
            }
        }
        default:
            io.out(HELP);
            return exports.EXIT.OK;
    }
}
/**
 * `--claims-file <path>`: the only way claim text comes from a file.
 *
 * WHY TWO FLAGS. This was `--claims <file|text>`: an existing file was read, anything else was text.
 * Automation passing untrusted text through it (`--claims "$PR_BODY"`) then let the author name a
 * path instead (`../../.env`, `~/.npmrc`), and the file's sentences landed on a card meant to be
 * posted (XC1 S2). A file is now read only when the caller says so; `--claims` is always text.
 */
function readClaimsFile(path, fs = require('node:fs')) {
    let st;
    try {
        st = fs.statSync(path);
    }
    catch {
        st = undefined;
    }
    if (!st?.isFile())
        throw new Error(`--claims-file: no such file: ${path}`);
    if (st.size > action_evidence_1.MAX_CLAIMS_FILE_BYTES)
        throw new Error(`--claims-file is ${st.size} bytes; the limit is ${action_evidence_1.MAX_CLAIMS_FILE_BYTES}`);
    // Windows PowerShell 5.1 writes a byte-order mark for `Out-File` and `Set-Content -Encoding utf8`, and UTF-16 for
    // `>`. A mark kept in the text would make line 1 non-ASCII and block every verdict (XC1 re-check 5).
    return (0, decode_text_1.decodeText)(fs.readFileSync(path));
}
/**
 * `trustshell check <runUrl> --claims "<text>"` (or `--claims-file <path>`). GitHub only, exactly like the URL form: the
 * record is built from `runCheck`, whose one host is api.github.com. Writes files only when
 * `--out` names a directory.
 */
async function runClaimsAgainstRun(args, io) {
    let claimText;
    try {
        claimText = args.claimsFile !== undefined ? readClaimsFile(args.claimsFile) : args.claims;
    }
    catch (e) {
        io.err(`check failed: ${e?.message ?? String(e)}`);
        return exports.EXIT.USAGE;
    }
    if (!claimText.trim()) {
        io.err('check failed: the claim text is empty');
        return exports.EXIT.USAGE;
    }
    try {
        const { record, digest } = await (0, action_evidence_1.inspectRunClaims)(args.operand, claimText, { guided: args.guided });
        const card = (0, evidence_card_1.renderCardMarkdown)(record, { demo: args.demo });
        if (args.out) {
            const fs = require('node:fs');
            fs.mkdirSync(args.out, { recursive: true });
            fs.writeFileSync((0, node_path_1.join)(args.out, 'record.json'), (0, action_evidence_1.terminalSafeJson)({ record, digest }) + '\n');
            fs.writeFileSync((0, node_path_1.join)(args.out, 'card.md'), card);
            fs.writeFileSync((0, node_path_1.join)(args.out, 'card.html'), (0, evidence_card_1.renderCardHtml)(record, { demo: args.demo }));
            io.err(`wrote record.json, card.md and card.html to ${args.out}`);
        }
        io.out(args.json ? (0, action_evidence_1.terminalSafeJson)({ record, digest }) : card);
        return (0, action_evidence_1.claimsExitCode)(record);
    }
    catch (e) {
        if (e instanceof check_1.CheckError) {
            io.err(`check failed: ${e.message}`);
            return e.usage ? exports.EXIT.USAGE : exports.EXIT.RUNTIME;
        }
        io.err(`check failed: ${e?.message ?? String(e)}`);
        return exports.EXIT.RUNTIME;
    }
}
/**
 * `trustshell check "<sentence>"` — the sentence form. Calls {@link classifyClaim}, the
 * SAME function the MCP `check_claim` tool calls, so the two cannot drift.
 * Exit codes: pass 0, veto 1, not-checked 2, error 3 (nothing was sent).
 */
async function runClaimCheck(sentence, json, io) {
    try {
        const r = await (0, claim_1.classifyClaim)(sentence);
        if (json) {
            io.out(JSON.stringify(r, null, 2));
        }
        else {
            io.out(r.label);
            io.out((0, claim_1.explainClaim)(r));
            const path = (0, claim_1.pathLine)(r);
            if (path)
                io.out(path);
            if (r.question)
                io.out(`One question: ${r.question} Answer it by checking the sentence again with your answer added.`);
            if (r.scrubbed)
                io.out(claim_1.SCRUBBED_LINE);
        }
        return (0, claim_1.claimExitCode)(r.label);
    }
    catch (e) {
        const msg = e instanceof claim_1.ClaimError ? e.message : `unexpected: ${e?.message ?? String(e)}`;
        if (json)
            io.out(JSON.stringify({ label: 'error', error: msg }, null, 2));
        else {
            io.out('error');
            io.out(`Could not check: ${msg}. Nothing was labelled.`);
        }
        return claim_1.CLAIM_EXIT.error;
    }
}
/**
 * `inspect` reads session logs, not the guard's ledger. Pointed at `~/.trustshell/guard-receipts.jsonl` (also
 * hash-chained, also JSONL), it said BROKEN on every line, about the file `guard show` calls INTACT, and nothing
 * said why (stranger walk, 2026-10-23). The verdict and exit code are unchanged; this line names the format.
 */
exports.GUARD_LEDGER_NOT_A_SESSION_LOG = `inspect: these lines are ${guardrails_1.GUARD_RECORD_SCHEMA} records, the guard's ledger, not a session log. inspect does not read that format, ` +
    'so BROKEN here is about the format, not the chain. trustshell guard show verifies the ledger beside the policy in force (~/.trustshell, or TRUSTSHELL_HOME).';
/** PURE. Is the first non-empty line a guard record? */
function isGuardLedger(text) {
    const first = text.split(/\r?\n/).find((l) => l.trim() !== '');
    try {
        return JSON.parse(first ?? '')?.schema === guardrails_1.GUARD_RECORD_SCHEMA;
    }
    catch {
        return false;
    }
}
/**
 * Node 22 prints `ExperimentalWarning: SQLite is an experimental feature and might change at any time` the first
 * time `node:sqlite` loads, so every memory command (remember, recall, quarantine, learn, bundle) ended with two
 * stderr lines that read like an error (stranger walk, 2026-10-23, Git Bash and PowerShell 5.1). The CLI drops
 * that ONE warning; every other warning, and every other ExperimentalWarning, still prints. Only the CLI process
 * does this: the SDK and the MCP server leave the host's warnings alone.
 */
function quietSqliteWarning(proc = process) {
    const emit = proc.emitWarning;
    proc.emitWarning = function (warning, ...rest) {
        const type = warning instanceof Error ? warning.name : typeof rest[0] === 'string' ? rest[0] : rest[0]?.type;
        const text = typeof warning === 'string' ? warning : warning?.message;
        if (type === 'ExperimentalWarning' && /^SQLite is an experimental feature\b/.test(String(text)))
            return;
        return emit.apply(this, [warning, ...rest]);
    };
}
/**
 * PURE. The last line a crashed command prints. A refused TRUSTSHELL_API_URL is the caller's setting, not a crash:
 * it printed a stack trace, even for local-only commands (guard show, recall, run), with no next step (stranger
 * walk, 2026-10-23). It now prints the reason and what to change; the exit code is still 3.
 */
function fatalLine(e) {
    if (e instanceof api_url_1.ApiUrlError) {
        return `trustshell: ${e.message}. Unset TRUSTSHELL_API_URL, or point it at an https URL. Every command reads it today, even local ones such as guard and recall.`;
    }
    return `trustshell: fatal: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`;
}
/** Entry point: parse argv, run, exit with the returned code. */
async function main(argv = process.argv.slice(2)) {
    quietSqliteWarning();
    // The hook answers 0 or 2 and nothing else, so it runs before anything here that can end another way: a refused
    // TRUSTSHELL_API_URL made it exit 3, which a harness reads as a hook error, and the tool call may then run.
    if (argv[0] === 'guard' && argv[1] === 'hook')
        process.exit(await (0, guard_hook_1.runGuardHook)(argv.slice(2), realIO, guard_hook_1.readHookStdin));
    const args = parseArgs(argv);
    // rules runs first: a hook reads any exit but 2 as "go on", so no client or owner-policy exit may sit in front
    // of it. It executes and sends nothing, so the policy has nothing to decide here.
    if (args.command === 'rules')
        process.exit((0, rules_1.runRules)(args.rulesArgv ?? [], realIO));
    // The owner policy, if the person wrote one, decides before the command runs (src/cli/guard.ts).
    const code = await (0, guard_1.runGuarded)(args, () => run(args, makeClient()), realIO);
    process.exit(code);
}
// Boot ONLY when run as the entry point (not when imported by a test/consumer), so the
// pure helpers above can be unit-tested without spawning a process.exit.
//
// THIS MATCHED THE INVOKED NAME, AND `hal` DID NOTHING AT ALL. `package.json`
// publishes three bins, two of which — `trustshell` and `hal` — point at THIS
// file. npm installs each as a separate symlink, and Node leaves
// `process.argv[1]` as the path you invoked rather than the symlink's target. So
// under `hal` the path ended in `hal`, matched neither pattern, `main()` never
// ran, and the process exited **0 having done nothing**.
//
// Silent and exit 0 is the worst available failure for this particular tool: a
// caller who wrote `hal verify "$claim" || exit 1` had a gate that could only
// ever pass. Measured on a clean install from the real tarball —
// `trustshell check` exits 2 with a usage error, `hal check` prints nothing and
// exits 0.
//
// Comparing the RESOLVED path against this module's own path is name-independent,
// so a fourth bin added later works without anyone remembering this. The regex
// fallback is kept only for the case where realpath itself throws.
/**
 * PURE-ish (one realpath call, no other I/O). Exported so the `hal` regression
 * has a guard: `isEntryPath` must answer TRUE for every bin name npm links to
 * this file, and FALSE when a test runner imports it.
 */
function isEntryPath(argvPath, selfPath) {
    if (!argvPath)
        return false;
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { realpathSync } = require('node:fs');
        return realpathSync(argvPath) === realpathSync(selfPath);
    }
    catch {
        // realpath can throw on an exotic filesystem or a deleted path; fall back to
        // the old shape rather than refusing to boot at all.
        return /[\\/]cli[\\/]index\.js$/.test(argvPath) || /trustshell$/.test(argvPath);
    }
}
const isEntry = (() => {
    try {
        return isEntryPath(process.argv[1], __filename);
    }
    catch {
        return false;
    }
})();
if (isEntry) {
    main().catch((e) => {
        process.stderr.write((0, scrub_print_1.scrubPrinted)(`${fatalLine(e)}\n`));
        process.exit(exports.EXIT.RUNTIME);
    });
}
