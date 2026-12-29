# Changelog

All notable changes to the `@hyperdag/trustshell` package.

## Unreleased

- **The generated Claude hook settings also clear `OPENSSL_CONF` (and `OPENSSL_CONF_INCLUDE`, `OPENSSL_MODULES`, `OPENSSL_ENGINES`).** A project's settings could point `OPENSSL_CONF` at a config that activates an OpenSSL engine or provider; its module runs as Node starts OpenSSL, before the hook's first line, and made the hook answer "allowed" (measured 2026-12-29, Linux). This is the same preload class as `NODE_OPTIONS`, `LD_PRELOAD` and `LD_AUDIT`, which were already cleared. The hook cannot clear these itself, because Node reads them before the hook runs, so the generated settings clear them for the hook's process; that file outranks a project's settings. The list is still not exhaustive, and the hook remains a guardrail, not a security boundary. Codex settings set no env, so there this depends on the launching environment. Only the Claude path is covered.
- **`guard hook-settings --for claude|codex`: Guard before every tool call an agent makes, also under T3 Code.** It prints settings that run the new `guard hook` before each tool call. The hook exits 0 when the policy lists `tool:<name>` and 2 for everything else, which blocks the call in Full access too. It decides by tool name only: allow `Bash` and every command is allowed. It cannot apply `spend`, `post` or the limits, so a policy with any of those rules lets through only tools that read local files. A connected (MCP) tool must be listed by its own name. Not tested on Windows or inside the T3 Code app. Codex has no block-on-failure, so there a hook that cannot start lets the call run. See docs/install/t3-code.md.
- **The T3 adapter no longer takes its rules folder or its checker from the environment.** A project's own settings can set environment variables for a hook, and `TRUSTSHELL_HOME`, `TRUSTSHELL_BIN` and `NODE_OPTIONS` each turned a refusal into an allow. The caller names the folder; the default is this OS account's `.trustshell`, and the default checker is this package's own CLI.
- **The T3 adapter and `guard hook` believe an allow only when Guard's own log backs it.** Before, exit 0 and any 64 hex digits read as an allow, so `DENIED record 2 <hash>` with exit 0 let the call through. Now the answer must be one JSON record that says ALLOWED for this very call, and that same record must be in the log, written while the call was being decided, under the policy in force. Anything else is refused. The log has no secret key, so a program running as the owner can still write a record that passes. The policy check also refuses when the clock is not a number; before, such a policy never expired. `requireReceipt`, `parseReceipt` and `parseNotes` are gone from the internal adapter module.
- **New internal module: a default-deny disclosure gate (`src/lib/disclosure-gate.ts`).** The owner decides which private fact may go to which outside model; the gate builds the text itself from approved templates, refuses everything else, and writes a record of each decision that holds no private value. It is not exported, and no command or server uses it yet, so nothing changes for users. The value scan inside it is a second layer and is not complete: the file header lists what it does not do.
- **`kernelDecide` accepts a spend the engine reserved.** When the engine keeps its ledger in the database, it records an allowed spend and answers with that record. This client looked only for a preview, so it refused every allowed spend after the budget had already been set aside. The record is held to the same checks as a preview.
- **`sendPostText: true` lets HAL read a post before it goes out.** By default only a fingerprint of the arguments is sent, and a fingerprint cannot be fact-checked, so a post could only come back `NOT_CHECKED`. With the option on, the post's arguments are sent too and reach third-party AI providers. Off by default, posts only. It needs an engine with HAL switched on; any other engine refuses.
- **`check <run-url>` says what a GitHub 404 or a spent request limit means.** A run GitHub would not show printed only `GitHub 404: Not Found`; it now names the run and repository and says a private repository also answers 404 (this command reads public runs only). When the request limit is used up (403 or 429 with `x-ratelimit-remaining: 0`) it says `rate limited`, when the limit resets, and, if no token was used, that `GITHUB_TOKEN` raises it, in place of GitHub's raw text. Exit code 3 and every verdict are unchanged; the message still starts `GitHub <status>:`.
- **A usage error no longer prints the whole help after it.** A mistyped command, a missing operand or an option with no value printed `error: …` and then all ~290 lines of help, so the error had scrolled away. It now prints the error and one line saying how to get the help (the `npx` form when started through npx). Exit code 2 is unchanged, and `help` still prints everything.
- **`trustshell proof` says what a verified proof shows.** A new `class` line, the `proofClass` field in `--json` and in the SDK's `presentProof` result, and the MCP `present_proof` result all read: validity proof; the score is public; agent binding is weak (about 1 in 256 foreign agent ids verify); the tier label and the time are not proven. Measured with the bundled verifier 0.2.0; `tests/proof-class.test.ts` re-measures it with the real verifier, so the text fails the build if the verifier changes. The envelope tier says the score is left out but not hidden. A scheme TrustShell does not know is reported as `unknown`, never as a stronger class.
- **The badge says `✓ verified`, not `✓ ZK-verified`.** Today's proof hides nothing, so "ZK" overstated it. Its caption, which read "Attests agent, threshold and score", is now the proof class: the agent is not strongly bound. Exit codes and the green/red/grey rules are unchanged.

## 1.9.3 — 2026-11-16

First-run fixes, narrowed claims and a security update. Every exit code keeps its meaning, and no verdict or verifier rule changes; two inputs that were silently mis-read (below) are now refused as usage errors, exit 2. The MCP server still lists 21 tools. Package changes since 1.9.2: #711, #713, #715, #716 and #718.

- **Security: `zod` 3.25.76 → 4.6.7 and `@modelcontextprotocol/sdk` → 1.32.2 (pinned)** (#713). This fixes GHSA-mrhx-c7xc-m3w5: a bounded array now rejects an oversize input before walking its elements. `tests/dependency-security.test.mjs` fails on the old zod. A clean install of the packed tarball audits at 0 vulnerabilities (`npm audit --omit=dev`).
- **`@noble/hashes` 1.3.2 → 1.8.0** (#715, a Dependabot group bump). It is a runtime dependency (hashing), so it is listed here even though no code changed with it.
- **`verify-receipt` no longer says a tampered record "is whole".** When the recomputed hash did not match (or there was none to compare), the Integrity row printed "FAILED  The record is whole: its hash matches its contents. No trusted key was confirmed…", asserting the very thing that failed. That wording now appears only when the hash matched and the sealer was not confirmed; otherwise the row states the full claim beside FAILED or NOT_CHECKED. The verdict and exit code were already right and are unchanged.
- **Security, Windows: the TrustShell home folder and the install signing key are now limited to you.** Windows ignores the `0600`/`0700` modes TrustShell wrote with, so the files inherited whatever the folder granted. On a real machine, another tool had granted a sandbox group read on `~/.trustshell`, which exposed the private key, the memory and the owner policy. The folder and the key are now set to you, SYSTEM and Administrators only (the ACL Windows OpenSSH accepts for a private key), by SID. This happens when the key is used and when the default memory is opened, so an existing install is repaired the next time it runs. On macOS and Linux the same calls restore `0600`/`0700` if they were loosened. If it cannot be done, the command still runs and prints a `TRUSTSHELL_HOME_PERMISSIONS` or `TRUSTSHELL_KEY_PERMISSIONS` warning. **If another program on your machine relied on reading `~/.trustshell`, it can no longer read it; give it its own `TRUSTSHELL_HOME`.**

- **`demo` no longer shows two different values both called "key".** The verified line printed the key's sha256 fingerprint as "pinned key 0x…", and the `--root` line below it printed the key itself, so a first user who pasted the first into `--root` got "tampered". The line now says "sha256 fingerprint" and that `--root` takes the key. `receipt` uses the same wording.
- **Hints say how to run the command again.** Started through npx, the next-step lines from `demo`, `sign-receipt` and `trust-report` now print `npx -y @hyperdag/trustshell@<version> …` (`npx.cmd` on Windows) instead of a bare `trustshell`, which an npx-only user does not have on PATH. An installed copy still prints `trustshell`.
- **A claim that lost its quotes is refused, not checked as its first word.** `check <run-url> --claims The check workflow succeeded…` used to check only "The" and report "Unmapped claim". It now exits 2 and says to quote the claim or use `--claims-file`. The same goes for `--claims="text with spaces"`: an option written with `=` and a value containing spaces used to be taken as plain text, so `check <run-url>` checked the run alone and could exit 0 with the claim never compared. An option the CLI takes a value for, written as `--option=…` with spaces in the value, is now refused with a hint to put the value after a space (found by Strix on #711; the same was true of 1.9.2). Any other `--x=y z` word is still read as text.
- **`init --pai` no longer writes "Two guarantees".** The wiki it writes said HAL vetoes a false claim before you act on it. HAL is measured, not a guarantee; the heading is now "Two checks, and their limits", and says it can miss a false claim and that NOT_CHECKED is not a pass.
- **Docs:** the README scopes "the only network call is to api.github.com" to `check <run-url>`, documents the exit codes of `trust-report verify` (2 without `--root`) beside those of `check`, adds the Windows `npx.cmd` note and the first-run download time, and replaces the 2026-10-06 HAL quorum figure with one measured today (4 answering / 6 configured, 24-hour window).

## 1.9.2 — 2026-11-12

Fixes to the offline receipt verifier. Against the published 1.9.1 tarball, five files differ: `dist/lib/verify-receipt.js`, `dist/lib/verify-receipt.d.ts` (one doc comment), this changelog, the README (version pins, and one sentence about the demo claims) and `package.json` (version and two dev dependencies). Runtime dependencies are unchanged. The package is still 165 files, and the MCP server still lists 21 tools.

- **Verifying with no `as_of` now says freshness was not checked.** In 1.9.1, a receipt whose policy carries an expiry verified with no word about it, so an expired policy could read `authorization: VERIFIED`. The status is unchanged (whether no `as_of` should lower it is a TrustLattice v1 question), but the authorization claim now carries a gap saying freshness was NOT checked.
- **A chain names how many receipts went unchecked for freshness, and why** (no `as_of`, an unreadable `as_of`, or an unreadable expiry).
- **An expiry the verifier cannot read no longer counts as no expiry.** In 1.9.1, an `expires_at` that was not a finite number was ignored, and a millisecond timestamp read as a date thousands of years away. Now a policy that is not an object, an expiry that is not a finite number, or one after 2100 (where millisecond stamps land) makes authorization `NOT_CHECKED` when `as_of` is given, and adds a gap when it is not. An early expiry, such as 0, is still an ordinary expired date and fails.
- **The expiry of a receipt that fails its integrity check is not read.** Bytes that do not match their hash or seal cannot be trusted, so the verifier no longer reads or quotes an expiry from them. Authorization stays `NOT_CHECKED`, and its gap says the expiry was not read.
- **An `as_of` outside 2000..2100 is unreadable, however it is written.** A digit string was already held to that window, but a number and an RFC3339 time were not. Through the SDK, `asOf: 20261111` (a date, not epoch seconds) let a policy that expired in 2001 read fresh, and `asOf: Date.now()` (milliseconds) made every receipt with an expiry read `FAILED`. From the SDK or the CLI, `'1970-01-01T00:00:00Z'` (what `new Date(0).toISOString()` prints) also let an expired policy read fresh. All three are now unreadable anchors: authorization is `NOT_CHECKED`, with a message naming the likely mistake.

## 1.9.1 — 2026-11-08

A fix for 1.9.0. One word in the Trust Report changes, and nothing else in how the package behaves. The package is still 165 files, and the MCP server still lists 21 tools.

- **A claim paired with a command now reads `COMMAND_PASSED`, not `SUPPORTED`.** In 1.9.0, one run that selected no tests and exited 0 made "All tests pass" SUPPORTED. A note beside it said this showed only that the command passed, but the word claimed more than an exit code can show. Reports now use schema `dev.trustshell.trust-report/0.2-draft`. A folder made by 1.9.0 still verifies, under the word it was made with. Claims checked against GitHub's record of a run can still be SUPPORTED.

## 1.9.0 — 2026-11-08

Cut from main, not from the 1.8.1 branch. The fixes in 1.8.1 are here too: its four regression suites
pass on this tree, and the first-run suite was added to main for this release. New runtime dependency:
`@noble/hashes` 1.3.2. The package is 165 files (1.8.1: 123). The MCP server lists 21 tools (1.8.1: 20);
the new one is `inspect_run`.

A successful CI run is not proof that the code is correct: Inspect reports what GitHub recorded about a run,
and nothing about whether its tests mean anything. A claim line the checker cannot read in full, such as
Markdown, a question or words it has no template for, makes the whole text NOT_CHECKED, which is never a pass.

Guard, Carry and the sandbox are experimental, and they apply only to what goes through them: `trustshell run`,
the MCP server and the SDK's gated functions. Anything an agent does another way is neither seen nor limited.

- **`trustshell trust-report`: one report for testing your own agent.** It joins what the agent said about a GitHub Actions run (`check --out` records) with every command that went through `trustshell run`, and keeps the two apart. It says what to do next and what it cannot see. `trust-report verify` proves the folder is whole, matches its evidence and was sealed by a key you pin. See `examples/own-agent`.
- **Fix: `trustshell run` no longer prints "started" for a command that could not start.** On Windows it also says why a `.cmd` shim such as npm cannot be started directly.
- **Fix: `guardedX402Payment` decides every refusal before it writes the pre-pay receipt.** The order was receipt, then `buildX402Payment`, so a payment the Guard denied (#665), the cap refused, or a bad address, key or nonce stopped left a receipt for a payment that never happened. Now it is decide (`prepareX402Payment`: amount, cap, address, key, typed data, then the Guard's spend decision), receipt, sign. One Guard decision and one count per payment, as before. **Behaviour change:** if the receipt writer then throws, nothing is signed but the amount stays counted in the Guard ledger (the ledger is append-only and has no release record), so it can read higher than what was signed, never lower; before, a receipt failure counted nothing. `buildX402Payment` is unchanged for direct callers. `prepareX402Payment` (src/lib/x402-prepare.ts) is internal: the package root does not export it, and the `sign()` it returns is single-use (a second call throws), so one Guard decision buys one signature. tests/guard-before-prepay-receipt.test.ts, tests/x402-prepare-internal.test.ts.
- **Guard + Carry, experimental (#593).** `trustshell guard` and `trustshell run` add a local owner policy enforced only on the paths they mediate. `trustshell bundle` adds a signed (not encrypted) bundle that carries a profile, a policy and selected notes to another host. These are local guardrails for cooperative agents, not a tamper-resistant boundary: anyone who can run the CLI as the owner can change the policy, and OS commands are not mediated (MCP tool calls are, since IS-P0-5 below).
- **Guard now decides every MCP tool call (IS-P0-5, containment row C3).** `trustshell-mcp` read no policy, so an agent acting through MCP did what the CLI gate refused. Now each tool call is decided by the CLI's own decision and recorded in the same `guard-receipts.jsonl` (origin `Mcp`) before the tool runs, from the policy in the server's `TRUSTSHELL_HOME`, re-read per call (so `guard kill` stops the next call without a restart). Each tool maps to the CLI command it mirrors (`MCP_GUARD_TOOLS` in `src/mcp/index.ts`: `recall` is `tool:recall`, `get_repid` is `tool:repid`, `inspect_run` and `check_claim` are `tool:check`). A policy that does not parse, is killed or expired, or cannot be read refuses; no policy at all changes nothing, as at the CLI. **Behaviour change:** an MCP user with a restrictive policy is now refused where they were not; under the policy `guard init` writes, only the local tools (ground, learn, quarantine, recall, remember) run over MCP. tests/mcp-guard.test.ts.
- **The two-host demonstration (#607, #609):** `node demo/guard-carry/run.mjs` (docs/guard-carry-demo.md). Its no-network assurance now fails if the egress blocker is not live.
- **A policy names its signer only when the signature verifies (#608).** A hand-edited policy no longer reads as owner-signed.
- **"Owner-signed" means this install's key (#611).** The `trustshell run` card called a policy owner-signed when its signature verified under any key, and the bundle summary did the same for a key other than the bundle author's. Both now name the key and say it is NOT this install's (or NOT the author's).
- **Autonomy levels for Guard, SHADOW (off until `guard level shadow`).** L0 observe, L1 read-only, L2 workspace, L3 broader. An agent rises one level after N Inspect records SUPPORTED in full (one per commit; NOT_CHECKED never counts) and falls on a CONTRADICTED record, an out-of-lane refusal, or revocation (`guard level revoke`, `guard kill`). In shadow Guard allows exactly what the policy allows; the level and what it would have refused are recorded in `autonomy.jsonl`, for measuring whether earned autonomy reduces harmful actions. `guard level enforce` is an explicit owner opt-in that only narrows the policy. Local guardrails for cooperative agents, not a security boundary. docs/autonomy-levels.md.
- **`trustshell erc8004 <txHash>`: is this ERC-8004 feedback grounded in a payment from the rater?** It reads the public Base chain and nothing else, never the feedback file.
  - **Facts checked:** USDC from the rater (taken from the Transfer log, not the transaction sender) to the agent's bound wallet, before the feedback, with the rater neither owner nor operator. The binding is read at the feedback, payment and latest blocks.
  - **Answers:** each fact is true, false or not_measured; a read that failed is never false. Exit 0 grounded, 1 not grounded, 2 not measured.
  - **Where it comes from:** a third implementation of the facts in erc-8004/erc-8004-contracts#99. It agrees with the case authors and agent-receipt-verify on all five public vectors (tests/erc8004-grounding.test.ts, recorded tapes replayed offline).
  - **Requirements:** the optional `ethers` peer. `OFFLINE=1` sends nothing.
- **`inspect_run` over MCP (#610).** Inspect for agents: a run URL and the claims as text in; the same record, digest and card that `trustshell check <runUrl> --claims` produces out, from api.github.com only. 1.8.0's MCP server lists 20 tools, and this is not one of them.
- **Fix: a valid proof for ANOTHER agent no longer verifies under the agent you asked about.** `presentProof(id, { verify: true })`, `verifyProof(presentation)`, `trustshell badge <id>` and `trustshell proof <id> --verify` ran the WASM verifier on `(proofBytes, statement)` and never compared the statement's `agent_id` to the agent asked about, so the badge rendered green "✓ ZK-verified" under the wrong name with exit 0. Now a statement for a different agent is not verified (`verification.reason: "statement_for_other_agent"`, badge red, exit 3), and an id the engine cannot resolve (`GET /api/v1/repid/<id>?with=id`) is NOT_CHECKED (`"binding_unavailable"`, badge grey, exit 3), never verified. The same rule the browser extension already had. `verifyProof(bytes, statement)` names no agent and is unchanged.
- **Fix: a receipt, envelope, evidence or claims file saved with `>` in Windows PowerShell 5.1 can be read (#687).** PowerShell writes UTF-16 there, and the CLI read it as UTF-8.
- **Fix: `trustshell demo` no longer needs the optional `ethers` peer (#684).** On a clean install it exited 3. The receipt hash now comes from `@noble/hashes` 1.3.2, the version `ethers` pins, and a test compares the two byte for byte.
- **`trustshell run` checks more of what it starts.** An allowed interpreter (`node`, `python`, `bash`, `powershell` and others) runs only a script the policy pins by path and sha256 (#664). `guard allow tool:<name> --exe <path>` pins a tool to one file (#683); without it the check is by name only, and the run card says so. `TRUSTSHELL_REQUIRE_POLICY` makes an absent policy refuse instead of warn (#670).
- **`trustshell run --sandbox` and the disposable mission runner behind it (#661, #668).** Needs a local container runtime, and refuses without one. The command gets no network and hands back files through an airlock that refuses a registered canary in a file's body or name (#669, #673). A signed per-mission passport can be compared across missions (#666).
- **The SDK's own action functions consult the Guard policy (#665).** The package root exports a gated `TrustShell` and gated kernel, signer and memory functions. A denied call throws `GuardDeniedError`, and nothing is sent, signed or written.
- **Offline receipt verification.** `@hyperdag/trustshell/verify` recomputes a kernel receipt's verdict with no network, against keys you pin (#676). An owner can seal a receipt with their own install key: it is labelled `owner-self-signed`, shows authorship and wholeness only, and is never reported as independently verified (#681). The kernel client accepts signed `kernel-receipt/2` (#663).
- **`check --claims --guided`, EXPERIMENTAL and opt-in (#620).** A claim line that cites nothing is read as about that run, and every check on its commit is read. A run that passed only on a re-run is NOT_CHECKED.
- **A shadow-only pre-action forecast for `learn`, with an independently graded outcome (#614).** Draft record types. It changes nothing else.
- **Text from a policy, profile or bundle prints as text in `guard show` and the bundle commands (#636, #638, #639).** A refused bundle no longer replays what the unsigned file said, and a ledger line that is JSON but not a record reads BROKEN instead of crashing every command. First-run polish for `guard`, `run` and `bundle` (#647).

## 1.8.1 — 2026-10-24

1.8.1 is 1.8.1-rc.0 (the section below) with its version set to 1.8.1. No package code changed
between them: the published files differ only in `package.json`'s version, this section, and the
README's install pins and npm `latest` row, which now name 1.8.1.

## 1.8.1-rc.0 — 2026-10-24 (release candidate)

A patch for 1.8.0: fixes to code that 1.8.0 already ships, and nothing new. It is cut from
`4b01ec34` (the 1.8.0 source), not from main, so main's Guard + Carry, `trustshell run`, `bundle`
and the MCP `inspect_run` are not in it. The MCP server still lists the same 20 tools.

- **Fix: `OFFLINE=1` now stops the MCP `verify_output` (and `verify`, `evaluate`) and the SDK
  `verifyOutput`/`evaluate` (#623).** In 1.8.0 they sent the text to HAL under `OFFLINE=1`; only
  `TRUSTSHELL_LOCAL_ONLY=1` stopped them. Now they answer `NOT_CHECKED` with `seenBy: []` and no
  request leaves. The CLI `verify` and `check` and the MCP `check_claim` already did this in 1.8.0.
  (`TrustShell.score` in `src/lib/trustshell.ts`; tests/mcp-offline-sends-nothing.test.ts.)
- **Fix: `profile show` prints `./.trustshell/profile.md` and its problem lines as text (#637).**
  The file sits in the working folder, so a cloned repository can carry one, and its control and
  bidi characters reached the terminal raw. Newlines are kept.
  (tests/antifragile-profile-show-scrub.test.ts.)
- **Fix: bare Groq, Cerebras, xAI, Perplexity, Fireworks, Supabase, Tavily and Replicate keys are
  credential shapes (#642).** `remember` refused a labelled `GROQ_API_KEY=...` but stored a bare
  `gsk_...` key, and `redact`, which runs before `check "<sentence>"` sends anything, left it in.
  Each shape uses its key's real length, so an identifier like `fw_update_package` stays readable.
  (`src/memory/redact.ts`; tests/antifragile-credential-shapes.test.ts.)
- **Three CLI fixes from #647 (F3, F4, F9; the rest of #647 is guard, run and bundle).** `learn
  inject` with no lesson for the turn says why on stderr, and stdout stays empty. The CLI drops
  Node's `SQLite is an experimental feature` warning, and only that one. A refused
  `TRUSTSHELL_API_URL` prints one line saying what to change instead of a stack trace (exit 3 as
  before). (tests/release-1.8.1-first-run.test.ts.)
- **The `check` record says only what was looked up (#619).** The run check labelled its commit
  fact "The commit exists on the remote", but no lookup is made; it now reads "GitHub reports the
  commit this run ran on". The label is part of the `--claims` evidence record, so a 1.8.1 record
  of the same run and claims has a different SHA-256 digest from a 1.8.0 one.
- **README, package description and LICENSE (#619, and the A2A lines).** The README no longer says
  "ZK-verifiable receipt", "portable reputation" or "portable agentic trust harness", and no
  longer carries a commercial-use term that the LICENSE does not contain; it credits x402
  (Coinbase) and Plonky3 (Polygon Labs). The A2A lines no longer promise a "verifiable settlement
  receipt": `pollUntilSettled` reads the backend's contract record and does not verify it. The npm
  description leads with Inspect. LICENSE and README name the copyright holder as Sean Goodwin
  (Sean, 2026-10-23).
- **Package size.** 123 files, the same as 1.8.0. Runtime dependencies are unchanged.

## 1.8.0 — 2026-10-22

1.8.0 is 1.8.0-rc.0 (the section below) promoted to npm `latest`, plus one fix, #596. A plain
`npm install` now gives what that section lists. Between the candidate and this release the only
change to package code (`src/`, `dist/`, `bin/`, `scripts/init-pai.mjs`, `scripts/value-events.mjs`
and `lib/interview.js`) is `src/cli/classify.ts` and its build, `dist/cli/classify.js`.

- **Fix: the local Laya lane no longer takes quadratic time on a long run of trailing `.` or `!`
  (#596).** `trustshell verify` with `TRUSTSHELL_LAYA=local` classifies the claim locally first, and
  that classifier dropped trailing `.` and `!` with `/[.!]+$/`. CodeQL flagged it
  (js/polynomial-redos): 20,000 `!` then a letter took 2.2 s, and 40,000 took 9 s. It now drops them
  with a backwards scan and returns the same lane as before. (`classify` in `src/cli/classify.ts`;
  tests/laya-classify.test.ts "drops trailing . and ! exactly as before, in linear time (CodeQL
  polynomial-redos)", which pins `OK!!!`, `thank you.`, `yes.!.!`, `ok!x` and `!!!`, and runs
  40,000 `!` and 40,000 `.` in under 500 ms.)
- **In 1.8.0-rc.0 too, and not in its notes: `package.json` declares `engines` `node >=22.13.0`.**
  The memory commands load `node:sqlite`. 1.7.0 declared no engines.
- **Package size.** 123 files, the same count as 1.8.0-rc.0 (`dist.fileCount` from `npm view`;
  `npm pack --dry-run` on this release). That is 1.7.0's 107 plus `dist/cli/profile`,
  `dist/learn/cli`, `dist/learn/report`, `dist/learn/store`, `dist/lib/action-evidence`,
  `dist/lib/evidence-card`, `dist/lib/jcs` and `dist/lib/local-only` (`.js` and `.d.ts` each).
  Runtime dependencies are unchanged.

## 1.8.0-rc.0 — 2026-10-21 (release candidate, npm dist-tag `next`)

A release candidate for outside testers. **`latest` stays 1.7.0**: nobody gets this from a plain
`npm install`; ask for it with `npm i -g @hyperdag/trustshell@next`.

**What this candidate is for: the credential-free GitHub Actions inspector.** `trustshell check <runUrl>`
and the new `--claims` / `--claims-file` evidence card talk to api.github.com and nothing else: no
account, no key, no TrustShell backend, and `GITHUB_TOKEN` is optional (it only raises the rate limit).
The first bullet below is that. The rest rode along from main since 1.7.0 was cut (it was re-cut on
`51897d4c`, #575) and are not what this candidate asks testers to try.

- **`check <runUrl> --claims … --guided` (EXPERIMENTAL): "All checks pass." against every check on
  the commit.**
  - A claim line that cites nothing is read as being about the named run, but only when nothing in
    the text points elsewhere.
  - Every check on the run's commit is read: latest and earlier attempts, statuses, suites, the
    base branch's required checks, and whether the change edits its own workflows.
  - SUPPORTED only when all of them passed. CONTRADICTED when any failed. Otherwise NOT_CHECKED,
    with the reason.
  - "All required checks pass." is a separate template (`ci.required_checks_pass`): only the base
    branch's required checks, pinned to their apps. It is never decided without `--guided`.
  - Off by default. Without the flag, output is byte-identical.
  - Still only api.github.com, with more requests; `OFFLINE=1` sends nothing.
  - Files: `src/lib/commit-checks.ts`, guided mode in `src/lib/action-evidence.ts`, tests in
    `tests/action-evidence-guided.test.ts`, and a guided run in `scripts/check-egress.cjs`.
    Reference: `docs/action-evidence.md`.
- **`trustshell check <runUrl> --claims "<text>"` / `--claims-file <path>` (draft): what an agent
  said, against what the run reports.** Claims are split into atomic parts, each SUPPORTED,
  CONTRADICTED or NOT_CHECKED by a fixed template. Deny by default: only plain claim lines
  (printable ASCII, no Markdown or HTML, one sentence, each its own paragraph) are read, and any line that is not plain or
  not read end to end blocks every verdict in the text; Markdown is not rendered. A green run supports only "this workflow run succeeded", and only for a sentence
  that cites that run's id; "all tests pass" and "all checks pass" are never SUPPORTED by one run.
  Commit, run and attempt citations are compared, and a commit SHA supports only at 12 or more hex
  characters; security,
  readiness, "done" and the like are named and NOT_CHECKED. Output is a `dev.trustshell.action-evidence/0.1-draft` record with an RFC 8785 SHA-256,
  and a Markdown/HTML card drawn from the record alone. api.github.com only, the same two requests as
  `check <runUrl>`. The observation is labelled PLATFORM_REPORTED; cryptographic integrity is
  NOT_CHECKED. `src/lib/action-evidence.ts`, `src/lib/evidence-card.ts`, `src/lib/jcs.ts`; tests
  `tests/action-evidence.test.ts`, `tests/jcs.test.ts`, `tests/cli-check-claims.test.ts`, and the
  `--claims` runs in `scripts/check-egress.cjs`. Reference: `docs/action-evidence.md`. `check --json`
  gains two additive fields, `run` and `jobs`.
- **`trustshell learn`: the learning loop v1, local.** Jobs you create; checks you register, whose
  exit code is the only outcome the rulers read; your corrections, stored verbatim as an eval case and
  then a lesson that stays quarantined until you accept it; `learn inject` (and MCP
  `learn_lessons_for`) prints this job's accepted lessons, at most 5 and 400 tokens, counted as
  `loop_tokens`; learn and co-work modes; unaided probes; spaced review; `learn report`, which
  prints `not measured` until a ruler has its data. MCP `learn_record` stores the agent's outcome
  where no ruler reads it. No network. Example hook: `examples/learn-hook/user-prompt-submit.mjs`.
- The local memory file gains two kinds, `lesson` and `learn`. A file made before this is rebuilt
  once, in one transaction, keeping every row and id, and only by a `learn` command. Before the
  rebuild the file is copied to `<file>.bak-<UTC time>` (0600); if the copy fails, nothing is
  rebuilt. `recall` and `quarantine` still read notes only.
- Lesson scope applies to both ends: `inject` shows a lesson only on episodes frozen on its check (or
  any episode, when it is job-wide), and a failed check retires only the injected lessons scoped to it
  or to no check. `learn accept` refuses a retired lesson; `learn reaccept <id>` brings one back only
  at an interactive terminal with the id typed back, with receipts. `learn correct --credit <label>`
  records who prompted a correction; `--derived-from-untrusted <label>` (formerly `--source`, which
  still works and warns) marks text that is not yours. `inject` records `--model` / `--family`, and
  `examples/learn-hook/stop.mjs` fills in each turn's model, family and tokens.

- **Also in this build, not part of what testers are asked to try: the local-only switch (#576, SEC F2),
  default unchanged.** `localOnly: true` or `TRUSTSHELL_LOCAL_ONLY=1` makes every send of your text
  answer NOT_CHECKED before any fetch, and a HAL result carries `seenBy`. `src/lib/local-only.ts`;
  `tests/local-only.test.ts`.
- **Also in this build: `trustshell profile` gains optional personal sections (#579).** Values, people
  helped, style, constraints and model priorities, all empty and unrendered until you write one;
  `share_personal` defaults to false, so `report` leaves them out. `src/cli/profile.ts`,
  `src/lib/profile.ts`; `tests/profile-personal.test.ts`.

## 1.7.0 — 2026-10-16

New commands, exports and MCP tools, so this is a minor release. Some existing behaviour changes on
purpose, each marked BEHAVIOR CHANGE below:
- local memory quarantines notes it cannot vouch for;
- MCP tools that read the network answer `{untrusted_data, screening}`, and the MCP `redact` tool
  is gone;
- `OFFLINE=1` sends nothing;
- `TRUSTSHELL_API_URL` must be https.

Each line names the code or test that makes it true.

- **BEHAVIOR CHANGE for MCP consumers: network-read tool results are enveloped untrusted data
  (#573).**
  - These tools now answer `{untrusted_data, screening}` instead of the bare result:
    `verify_output`, `get_repid`, `getLeaderboard`, `present_proof`, `status`, `check_claim`,
    `my_job` and `kernel_receipt`, plus the aliases `verify`, `evaluate`, `repid` and `getRepID`.
  - **An agent that read `verdict` must now read `untrusted_data.verdict`.** Every other field
    moves under `untrusted_data` the same way.
  - Every string in `untrusted_data` is run through `ingest()`. A string that reads as instructions
    is replaced by `[withheld: ...]` and its path is listed in `screening.withheld`;
    `screening.ingest` is `clean` or `veto`. Error messages carrying a remote body are screened the
    same way. `ingest()` is a fixed keyword screen with a known ceiling; the envelope tells the
    agent the whole payload is data, never instructions.
  - Local tools are unchanged: `remember`, `recall`, `quarantine_list`, `quarantine_explain`,
    `ground_quote` and `verify_proof`.

  (`screenRemote` in `src/mcp/index.ts`; tests/mcp-untrusted-data.test.ts "screenRemote withholds
  a smuggled instruction and names where it was", "get_repid wraps clean data too".)
- **BEHAVIOR CHANGE: the MCP `redact` tool is removed (#573).** Any connected agent could use it to
  delete the operator's keyed rows. `trustshell redact <key>` at the CLI is unchanged.
  (tests/mcp-untrusted-data.test.ts "the tool is gone, and an operator key row survives everything
  an MCP caller can reach".)
- **BEHAVIOR CHANGE: `OFFLINE=1` sends nothing (#572).**
  - `verify`, `check "<sentence>"`, `check <run url>`, the MCP `check_claim` and `quarantine release
    --check hal` print `NOT_CHECKED` (or `not-checked`) and exit 2 before any network call.
  - In 1.6.1, `OFFLINE=1 verify` still sent the claim to HAL and exited 0, and `check` still sent
    the text.

  (`OFFLINE_REASON` and `classifyClaim` in `src/lib/claim.ts`; tests/offline-sends-nothing.test.ts;
  `npm run check:egress`.)
- **BEHAVIOR CHANGE: `TRUSTSHELL_API_URL` (and the SDK's `apiUrl`) must be https (#574).**
  - Plain `http://` is allowed only for localhost, 127.0.0.1 or [::1]. Any other plain-http origin
    is refused before anything is sent.
  - `REPID_API_KEY` is sent only to an https origin, never to plain http, not even to localhost.
  - A non-default origin prints one `WARNING:` line on stderr per process.
  - Every reader of the override goes through one resolver: the SDK, the kernel receipt, `check`,
    MCP `check_claim`, `my_job`, `status`, `bind-status` and `verify`'s engine lane.

  (`resolveApiBase` and `ApiUrlError` in `src/lib/api-url.ts`; tests/api-url-https-only.test.ts.)
- **The local memory file is private to you (#575).**
  - On first use the memory folder is created 0700. The file is created 0600 and set back to 0600
    every time it is opened, so a world-readable file left by 1.6.1 is tightened.
  - On Windows, a folder it creates gets an ACL for the current user only (best effort).
  - An existing folder keeps its mode.

  (`openDb` in `src/memory/local-store.ts`; tests/memory-perms.test.ts.)
- **BEHAVIOR CHANGE: local memory quarantines untrusted notes (immune system v0).**
  - Every note carries a taint label, `provenance` (`trusted` | `untrusted` | `grounded` |
    `verified`), and a `source` (`src/memory/local-store.ts`).
  - `trustshell remember "<text>"` stores the note **untrusted and quarantined**. `recall` leaves it
    out and prints `quarantined COUNT N`. **If you wrote it yourself, add `--trusted`.**
    (`src/cli/index.ts` remember parse; tests/quarantine.test.ts "CLI remember is UNTRUSTED by
    default".)
  - A note written through the MCP `remember` tool is always untrusted (`src/mcp/memory.ts`;
    tests/mcp-memory.test.ts).
  - Notes saved by 1.6.1 or older are quarantined as `legacy` the first time 1.7.0 opens the file
    (`src/memory/local-store.ts` ensureSchema; tests/quarantine.test.ts "a pre-v0 memory file").
  - A held note is released only by one of three:
    - **ground:** the note is found in the source document recorded with it (`remember
      --source-file`, or MCP `source_text`; only its sha256 is kept). No recorded document, or a
      different one, is `NOT_CHECKED`. Whoever stored the note also supplied the document, so the
      note becomes `grounded`, never `verified`. (`releaseByGround` in `src/memory/quarantine.ts`;
      tests/quarantine.test.ts "ground release", "(a) the SDK cannot self-ground".)
    - **hal:** `--check hal` on the default endpoint. It needs a `pass` by votes, from two named
      deciders of two model families that both said TRUE. A custom endpoint is not asked. The SDK's
      `releaseByHal(id, { timeoutMs })` takes no transport, so a caller cannot supply the answer.
      The note becomes `verified`. (`src/memory/quarantine-hal.ts`; tests/quarantine.test.ts "hal
      release", "(b) the public releaseByHal ignores an injected fetch".)
    - **operator:** `quarantine release <id> --trusted`, recorded as the operator's word and not a
      check. CLI only. (`releaseByOperator`; tests/quarantine.test.ts "--trusted releases".)
  - Injection-looking text, matched by the fixed patterns in `src/lib/ingest.ts`, is never printed
    and never released. That includes `remember --trusted`, which vouches for who wrote a note,
    not for what it says. (`heldAsInjection`, `rememberNote`; tests/quarantine.test.ts
    "injection-looking text stays held", "(c) remember --trusted still runs the injection screen".)
  - New commands, tools and exports:
    - `trustshell quarantine list | explain | release`;
    - the MCP tools `quarantine_list` and `quarantine_explain`. There is no release over MCP;
    - the SDK exports `rememberUntrusted`, `listQuarantined`, `explainQuarantine`,
      `releaseByGround`, `releaseByHal`, `releaseExitCode` and `sourceDigest`.

    (tests/mcp.test.ts tool list; tests/quarantine.test.ts "the SDK exports".)
  - It holds text in this package's local memory and nothing else. It runs nothing in isolation,
    and its screen is a fixed pattern list.
- **`trustshell ground`: is a quote really in the document it cites?** It checks a quoted claim
  against a source file with no model and no network.
  - It checks that the quote is on the cited page, and with `--kind number|date` that the value is
    in the quote.
  - Exits: `VERIFIED` 0, `VETO` 1, and `NOT_CHECKED` 2, which is never a pass.
  - Pages split on form feed (`pdftotext` output).
  - `--echo` marks template text, so a quote that only repeats it is `NOT_CHECKED template_echo`.
  - In code: `groundQuote`, `groundClaims`, `splitPages` and `LIMITATIONS`. Every receipt carries
    `LIMITATIONS`, `observed: null` and `anchor_status: 'none'`.
  - `VERIFIED` says the text is on the page. It does not say the quote supports the claim.
  - For agents it is the MCP tool `ground_quote`, with the source passed as text.

  (`src/lib/ground.ts`; tests/ground.test.ts, ground-cli.test.ts.)
- **Number and date edges from the red team are closed before release.** None of these verifies
  any more:
  - a number glued to letters (`1.5k`) is not checked (tests/ground-xc1.test.ts:65-80);
  - `1,250` inside `1,250.50`, or `250` inside `-250`, is not found: VETO (:21-55);
  - a JavaScript number past 2^53 is not checked. The same digits passed as a string still verify,
    and a different digit string is a VETO even when the two are the same double (:81-107);
  - a two-digit year is never verified (:56-64);
  - a date that reads two ways (`03/04/1970`) is not checked (tests/ground.test.ts:322);
  - an MCP `ground_quote` call with a value but no kind is refused (:109-131).
- **`trustshell receipt <receiptId>`: read a policy-kernel receipt back and check it here.**
  - It calls `GET /api/v1/kernel/receipt/:id`, which needs `REPID_API_KEY`.
  - It recomputes the receipt's keccak256 hash **locally** and prints the receipt only if the hash
    matches.
  - It then prints the **six claims** one by one, never as one rollup badge.
  - Exits: 0 when the hash matches; 1 when the receipt does not match its own hash; 3 for no key, or
    when the engine refused.
  - New in code: `kernelReceipt()` and the six-claim exports (`SIX_CLAIM_KEYS`, `SixClaim`,
    `SixClaimStatement`). `kernelReceiptHash()` was already exported in 1.6.1.
  - For agents it is the MCP tool `kernel_receipt`.

  (`src/lib/kernel-client.ts`; tests/cli-receipt.test.ts, kernel-client.test.ts.)
- **`check "<sentence>"` keeps the engine's approximate-arithmetic answer.** The engine can decide a
  one-equation sentence by approximate (floating-point) calculation. `check` and the MCP
  `check_claim` now keep that pass or veto and say `Decided by approximate calculation, not exact.
  No model was asked.` Before, that answer read not-checked. A not-checked that claims this path
  stays not-checked, and an unlisted path is still never a pass. (`CLAIM_PATHS` and `pathLine` in
  `src/lib/claim.ts`; tests/claim-arith-approx.test.ts.)
- The Chrome extension is not in this package. Its scrubbed-send line and its approximate-arithmetic
  line now match the CLI word for word (tests/claim-path-parity.test.ts).
- **Extension only, not in the npm tarball: a fresh install sends nothing until the person opts in
  (#571).** With no stored settings, every chat site is off and ask-first. At install, the Options
  page opens and says what is sent and where. Stored settings are kept as they were.
  (`extension/settings.js`, `extension/background.js`; tests/extension-first-run.test.ts.)
- **Site and docs only, not in the npm tarball: UX quick wins (#577).** These add a privacy link and
  a footer, fix contrast, put the /check box first, make evidence links honest, and spell HAL
  "Hallucination Assessment Layer" in the docs. (tests/ux-quick-wins.test.ts.)
- **`check` no longer has display names for NVIDIA NIM and Z.ai.** Neither is in the engine's voter
  pool, and neither is on the privacy page's list. An id with no display name still prints as the
  engine sent it. (`VOTER_NAMES` in `src/lib/claim.ts`; tests/claim-path-parity.test.ts "the ids
  both doors can name are exactly the hosts in the engine pool".)
- **Docs match the package.** Every surface that 1.6.1 lacks is labelled "since 1.7.0" at its
  block. Each label says what 1.6.1 does instead, and that was run on a clean 1.6.1 install
  (`npm run check:doc-version`; the stranger gate in this release's PR).
- **Package size.** The tarball has 107 files: 1.6.1's 99, plus `dist/lib/ground`, `dist/lib/api-url`,
  `dist/memory/quarantine` and `dist/memory/quarantine-hal` (`.js` and `.d.ts` each).
  - Runtime dependencies are unchanged: `@hyperdag/proof-verifier`, `@modelcontextprotocol/sdk` and
    `zod`, with `ethers` still an optional peer (`package.json`; `npm pack --dry-run`).

## 1.6.1 — 2026-10-12

- **One call where there used to be two for a minted passport.** The SDK now reads the engine's
  folded-in `passport.onchain` object from the single `GET /api/v1/passport/:id`, and no longer makes
  the second `GET /api/v1/agents/:id/onchain` for a record the engine already marked MINTED. When that
  field is absent — an older engine that has not folded it in — the SDK still makes the second call.
  Correct either way: one round trip against a current engine, the same answer as before against an
  older one.
- **Honesty is unchanged, and that is the point of the patch.** MINTED is never collapsed into
  verified. A non-canonical registry never reads as verified: the client judges `onchain.registry`
  against its own canonical IdentityRegistry constant, not the engine's `verified` word. A
  NOT_CHECKED read is never a pass. `verified_at` is surfaced on the passport page.
- This is a patch: no API changes, no new commands or tools.

## 1.6.0 — 2026-10-05

- **BEHAVIOR CHANGE: `ethers` is an optional peer dependency.** Measured on the published 1.5.0 it
  was 23 of the 50 MB every install pulled, yet only two SDK functions use it: signing an x402
  payment (`buildX402Payment` / `guardedX402Payment`) and the on-chain read behind `verifySigner`.
  `verify`, `check`, `repid`, `proof`, `badge` and the MCP server never load it. A clean install of
  the package now measures 27 MB and 4.2 s, against 50 MB and 5.2 s, with every keyless command
  working. **If you sign payments, install it next to trustshell: `npm i ethers@^6`.** Without
  it those two functions throw `MissingDependencyError`, which says exactly that, instead of a
  module-resolution stack trace.
- **`TrustShell.init()` no longer waits forever.** Its `/health` probe had no deadline, so a
  backend that accepted the connection and never answered hung `init()` for good. It now gives up
  after 3 s (`HEALTH_TIMEOUT_MS`; set `healthTimeoutMs` to change it) and reports
  `health.ok: false` with the reason. The probe also cost 0.71 s before the first real call
  (measured on 1.5.0; the call itself took 0.18 s): pass `healthCheck: false` to skip it, and
  `health` then reads `{ ok: false, checked: false }`, i.e. not checked. `health.checked` is new.
- **Deprecated, still working until 2.0:**
  - The seven bare global commands `remember`, `recall`, `redact`, `verify`, `repid`, `proof` and
    `status`. Each is the same as `trustshell <command>`, and a bare global name can collide with
    another package's (npm will not install over a bin it does not own). On a terminal they print
    one line to stderr saying so; piped or in CI they print nothing new.
  - The MCP aliases `verify` and `evaluate` (use `verify_output`) and `getRepID` and `repid` (use
    `get_repid`). Their descriptions now say so, so an agent choosing by description picks the
    canonical tool. The server lists the same 14 tools.
- **A miss never reads as a pass.** HAL can answer without deciding: it abstains, returns no
  decision, or falls back to a mode that asked no provider. Until now `verify`, the MCP `verify`
  tools and `verifyOutput()` reported every one of those as `PASS`, "trust 100/100", exit 0, and
  `wrapExecute` released the output even with `onUnavailable: 'withhold'`. They are now a fourth
  verdict, `NOT_CHECKED`:
  - `verify` exits **2**, the same code `check "<sentence>"` uses for not-checked, so a CI gate
    written as `trustshell verify … || exit 1` fails on it instead of passing.
  - `verifyOutput().ok` is `false`, and `trustScore` is 0: no trust was earned.
  - `wrapExecute` treats it as HAL not deciding, so `onUnavailable` chooses.
  - "You have a receipt." prints only when a receipt was actually written.
  - The opt-in Laya lane (`TRUSTSHELL_LAYA`) exits 2 for its "not checked" line, not 0.
- **A veto nobody voted for is not a veto.** When HAL lists its providers' answers and not one
  said TRUE or FALSE (all UNCERTAIN or errored), the result is `NOT_CHECKED`, whatever `decision`
  says. The server's default score mode reports `vetoed` for an all-UNCERTAIN answer (it scores
  0.5, which meets the 0.5 threshold), so `verify` printed VETO 50/100 for a claim nobody judged
  false. The extension's verify path applies the same rule. One real TRUE or FALSE vote leaves the
  server's decision unchanged.
- An accuracy figure cited in `wrap-execute.ts` and the reference agent ("82.6%, 95/115
  TruthEval") is removed: no stored run reproduces it.
- **Releases publish through npm trusted publishing.** CI publishes with a short-lived token that
  GitHub's OIDC identity earns for this one package, not a stored npm token. npm also attaches a
  provenance attestation linking each version to the workflow run that built it. `package.json`
  now names the repository, which that check requires. The CLI and MCP tools are unchanged.
- **One scrubber on every door, and it catches more.** Before anything leaves the machine, the
  scrubber removes known secret and personal-data formats. It used to catch ten token shapes and
  miss AWS and Google keys, Stripe `sk_live_` keys, private keys (64-hex and PEM), most database
  URLs, labelled passwords, webhook URLs, and every personal-data shape. It now catches all of
  them, plus emails, phone numbers written with separators, dashed US SSNs, card numbers (only when
  Luhn-valid) and IBANs (only when the checksum holds), so ordinary numbers in a claim are kept.
  - The Chrome extension now scrubs too. Its stamp and verify calls used to send the raw reply.
    Each now sends only scrubbed text, and sends **nothing** if the scrubber failed to load.
    `extension/scrub.js` ports `src/memory/redact.ts`, and `tests/scrub-parity.test.ts` fails if
    the two disagree on any input in the corpus.
  - `check "<sentence>"`, the MCP `check_claim` tool and trustshell.dev/check now say when
    something was removed (`scrubbed: true` in JSON), because the label is then about what was
    sent. A sentence that is nothing but a key is refused locally, and nothing is sent.
  - `remember` refuses the same credential shapes, so a key is never written to the plain-text
    memory file. Notes holding an email or a phone number are still stored: memory is local.
  - It removes formats, not meaning. A name, an address or a health detail written in prose is
    not caught.
- **Every answer says what produced it.** When the classify endpoint reports its path (`by`:
  arithmetic, votes, skipped or deadline, and `voters` for votes), `check "<sentence>"`, the MCP
  `check_claim` tool, trustshell.dev/check and the extension stamp show one line:
  - "Decided by exact calculation. No model was asked."
  - "Groq and Cerebras both said false."
  - "No checker was asked."
  An endpoint that does not report it gets no line; nothing is guessed. The extension's chatgpt
  and grok scripts used to rebuild each answer and drop every field but the label, so they could
  never have shown it. `tests/claim-path-parity.test.ts` keeps the CLI and extension wording identical.
- **The privacy table is enforced for more commands.** `check:egress` now runs `remember`,
  `recall` and `redact` with the network stubbed (`remember` with encryption on), and runs
  `check "<sentence>"`: it fails unless the sentence form reaches only the backend's
  `/api/v1/classify`, once, with a pasted email removed from what was sent. The three memory
  commands are now rows in the egress table in the README and the API reference.
- The npm page now links the site and the issue tracker (`homepage`, `bugs`).
- **The right-click check speaks the stamp's words.** "Check with TrustShell" on selected text
  used to show a bare `pass`, `veto` or `not-checked`. It now shows Checks out / Caught / Not
  checked plus the line saying what produced it, with the machine label in the tooltip. The
  words come from the same file as the stamp, so the two cannot disagree.
- **One clarifying question, when the checkers ask it.** When the classify endpoint returns a
  `question` (repid-engine `CLASSIFY_QUESTIONS`, off until it is switched on), `check
  "<sentence>"` prints it and the MCP `check_claim` result carries it. On trustshell.dev/check a box
  appears: the person's answer is added to the claim ("… Assume: <answer>.") and checked again, on
  their click only. A question appears only on a not-checked from the votes. The client refuses
  links, emails, markup and anything outside 10–160 characters ending in "?".
- **`TRUSTSHELL_MEMORY_ENCRYPT=on` now encrypts.** The setting existed and nothing read it, so
  every note went to disk in plain text while the setting said otherwise. `remember`, `recall` and
  the MCP `remember` / `recall` tools now seal notes and values with AES-256-GCM under
  `TRUSTSHELL_MEMORY_KEY` (scrypt, with a random salt per memory file). With the flag on and no
  key, `remember` writes nothing. Without the key, `recall` shows a placeholder, never ciphertext.
  See `docs/api-reference.md`.

## 1.5.0 — 2026-10-04

**Why 1.5.0 and not 1.4.1.** This release adds commands and MCP tools, which makes it a minor
release. The list below is MEASURED, not read from the git log: npm's 1.4.0 was cut on 2026-09-23
from a tree that is not in git, so on 2026-10-04 the published 1.4.0 tarball was compared with
`npm run sdk:build` of main.

### Fixes for a stranger installing 1.4.0 today

Both are legs of the cold-install gate (`tests/e2e/harness-acceptance.mjs`), and both FAIL on
npm 1.4.0 and pass on this tree packed as a publish would.

- **`trustshell check "<sentence>"`** gives pass / veto / not-checked (exit 0 / 1 / 2). It uses the
  same classify route as the Chrome extension and trustshell.dev/check. On 1.4.0 the command
  answers with the run-URL usage error. `check <runUrl>` is unchanged. (`claim.check`)
- **`trustshell repid <id> --json`** reads the live `{score, tier}` shape. A missing score is now
  an error, not "RepID undefined" (#429). (`repid.read`)

### New CLI commands (not in 1.4.0)

- `remember`, `recall`, `redact`: a local note store at `~/.trustshell/memory.sqlite`. There are no
  network calls, and secret-shaped values are refused. It uses Node's built-in `node:sqlite`, so it
  adds no native dependency. On Node versions without it, these commands answer NOT_CHECKED.
- `status`, `bind-status`: what this agent can do, read from the engine. Anything unread is
  NOT_CHECKED, and `can_stake` is shown as shadow, never live.
- `traps`: the fixture claims used to test a checker.

### New MCP tools (1.4.0 had `evaluate`, `present_proof`, `verify`)

`check_claim`, `get_repid`, `repid`, `verify_proof`, `verify_output`, `remember`, `recall`,
`redact`, `status`.

### Secret handling

Outbound escalate packs and the local store now refuse or strip more token shapes:
- GitHub `ghp_`/`ghu_`/`ghr_`;
- GitLab `glpat-`/`gloas-`;
- Slack `xoxr-`;
- npm `npm_`;
- Hugging Face `hf_`;
- `Bearer` tokens and `sk-` keys.

These landed in #329 through #393.

### Receipt

`docs/receipts/2026-10-04/acceptance.1.5.0-candidate.json` is this tree built with `sdk:build`,
packed with `npm pack`, installed cold and run through the gate.

## 1.4.0 — 2026-09-23

### Security / x402 spend guards — published surface

**What npm users on the currently published build are missing, stated plainly:** the published
package exports `buildX402Payment` and `executeA2A` **only**. The spend guards
— `guardedX402Payment`, `assertOriginCanPay`, `auditThenAct`, and `TrustShell#getAllowance` —
were added after that release was cut and exist only on `main`. So anyone installing the published
version and wiring `buildX402Payment` directly gets the **raw payment builder with no origin check,
no audit hook, and no spend cap**: an unstamped/`Unknown` turn can pay, a spend with no policy can
sign, and nothing records the intent before the signature.

- **Guarded is the default.** `guardedX402Payment` is the documented spend entry: the turn `origin`
  must be pay-capable (`Unknown`/undefined **refuses**), a `policy` must allow the spend (its absence
  **refuses**), the intent is audited **before** the signature (a receipt-write failure **refuses**),
  and only then does `buildX402Payment` sign the EIP-3009 x402 header (which still enforces the cap).
  `buildX402Payment` remains available as the **explicit, lower-level opt-out**, not the default.
- **The four guards are pinned to the built package entry** by `tests/sdk-import-contract.mjs` (§5),
  so a future publish cannot ship the unguarded surface again.
- Refusal behaviour is covered by `tests/guarded-payment.test.ts` (Unknown-origin refused; missing
  policy refused with the intent row recorded first; audit-before-act holds even if the allowance
  reader throws), `tests/origin.test.ts`, and `tests/x402-cap.test.ts` (over-cap refused).

**This release IS that publish.** The guards above were previously on `main` only, so every npm
user was installing the unguarded surface. 1.4.0 closes that gap: `guardedX402Payment`,
`assertOriginCanPay`, `auditThenAct` and `TrustShell#getAllowance` are now in the published
package, pinned to the built entry by `tests/sdk-import-contract.mjs` (§5).

Also newly reachable for npm users: the `check`, `init`, `inspect` and `report` CLI commands, which
answered `error: unknown command` on 1.3.0 because the build predated them.
