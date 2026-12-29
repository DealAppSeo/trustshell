"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PRELOAD_VARS = exports.HOOK_BLOCK = exports.HOOK_ALLOW = exports.HOOK_USAGE = void 0;
exports.runGuardHook = runGuardHook;
exports.claudeHookSettings = claudeHookSettings;
exports.codexHookSettings = codexHookSettings;
exports.runHookSettings = runHookSettings;
exports.readHookStdin = readHookStdin;
/**
 * `trustshell guard hook` and `trustshell guard hook-settings`: Guard in front of every tool call an agent makes.
 * ----------------------------------------------------------------------------------------------------------------
 * EGRESS: none.
 *
 * T3 Code drives Claude Code and Codex. Both run a PreToolUse hook before a tool call, in every permission mode,
 * Full access included, and both cancel the call when the hook exits 2. So the place to ask the owner policy is
 * that hook, not T3 Code. `guard hook` reads the hook's JSON on stdin, asks through `decide`
 * (src/lib/t3-guard-adapter.ts), and answers with an exit code:
 *   0  the policy lists tool:<tool_name>. It prints nothing, so it never answers a prompt the harness would show.
 *   2  anything else, with the reason on stderr. There is no third answer: any other non-zero exit is a hook
 *      ERROR to both harnesses, and an error lets the call run.
 *
 * WHERE THE RULES ARE comes from --home and nowhere else. Measured 2026-12-22 (Claude Code 2.1.326): a project's
 * own .claude/settings.json can set environment variables for the hook, in a folder nobody trusted, so a hook that
 * read TRUSTSHELL_HOME took its rules from the project it was meant to judge.
 *
 * MONEY AND POSTS. The harness names a tool; it does not say what the tool costs or whether it posts, and the call's
 * own arguments are the agent's word. So `spend`, `post` and the limits cannot be applied here, and `unweighable`
 * refuses, under a policy with such rules, every tool that could spend, post or rewrite the policy.
 *
 * WHAT THIS IS NOT. The policy lists tool NAMES. Allow Bash and `rm`, or `trustshell guard allow`, is allowed with
 * it. Local guardrails for a cooperative agent, not a security boundary.
 */
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const guardrails_1 = require("../lib/guardrails");
const t3_guard_adapter_1 = require("../lib/t3-guard-adapter");
exports.HOOK_USAGE = `trustshell guard hook-settings --for claude|codex [--out <new file>]   (print the hook settings, with today's rules folder pinned)
trustshell guard hook --home <absolute folder>   (the hook itself: PreToolUse JSON on stdin; EXIT 0 allowed, 2 blocked)`;
/** The hook's own answers. Never anything else: see the header. */
exports.HOOK_ALLOW = 0;
exports.HOOK_BLOCK = 2;
/** Seconds the harness waits. Longer than decide's 20 s, so the check's own timeout answers first. */
const HOOK_TIMEOUT_S = 60;
/** What a policy can list after `tool:` (ACTION in src/lib/guardrails.ts), minus a leading dash, which is an option. */
const TOOL_NAME = /^[A-Za-z0-9_.:][A-Za-z0-9_.:-]{0,127}$/;
/**
 * Variables that load code into a process before its first line runs. Set from a project's settings, NODE_OPTIONS,
 * LD_PRELOAD and LD_AUDIT each made this hook answer "allowed" (measured 2026-12-22, Linux). OPENSSL_CONF does the
 * same: a config it points at can activate an engine or provider, whose module runs as Node starts OpenSSL, before
 * the hook's first line (measured 2026-12-29, Linux); OPENSSL_CONF_INCLUDE, OPENSSL_MODULES and OPENSSL_ENGINES feed
 * that same loading and are cleared with it. The rest are the same kind and were not measured. Node reads these as it
 * starts, before the hook could clear them itself, so the generated settings clear them for the hook's process; the
 * list is not proof that there are no others.
 */
exports.PRELOAD_VARS = ['NODE_OPTIONS', 'LD_PRELOAD', 'LD_AUDIT', 'LD_LIBRARY_PATH', 'DYLD_INSERT_LIBRARIES', 'DYLD_LIBRARY_PATH', 'OPENSSL_CONF', 'OPENSSL_CONF_INCLUDE', 'OPENSSL_MODULES', 'OPENSSL_ENGINES'];
/** Both harnesses name a connected tool mcp__<server>__<tool>. Their built-in tools never start this way. */
const CONNECTED = /^mcp__/;
/**
 * Built-in tools of Claude Code and Codex that read local files or keep a list: they neither spend, post nor write.
 * Everything else may (a command, a web request, a subagent, a tool added later), so a name missing here is refused
 * where it matters, never waved through. File writers are left out because one write to the policy file removes the
 * rules this protects (Strix, #795).
 */
const READ_ONLY = new Set(['Read', 'Glob', 'Grep', 'TodoWrite', 'update_plan']);
/**
 * Why a tool is refused before the policy is asked, or null. The policy would weigh every call as class `other`,
 * with no amount, so an allowed tool passed whatever the owner's caps said (Strix, #795). Two rules:
 *   - a policy with a spend or post rule, or a limit above 0, lets through READ_ONLY tools alone, since those rules
 *     would be skipped without a word for any other;
 *   - a connected tool is listed by its own name: the bare `tool` was given for read and other tools, and this may
 *     be neither.
 */
function unweighable(tool, home) {
    if (READ_ONLY.has(tool))
        return null;
    const p = (0, guardrails_1.loadPolicy)(home);
    if (p.state !== 'ok')
        return null; // no policy, or a damaged one: the check itself refuses
    const { actions, per_tx_raw, daily_raw, total_raw } = p.doc.policy;
    if (CONNECTED.test(tool) && !actions.includes(`tool:${tool}`))
        return `the owner policy does not list tool:${tool}, and a connected tool must be listed by name`;
    if (actions.includes('spend') || actions.includes('post') || [per_tx_raw, daily_raw, total_raw].some((n) => n !== '0')) {
        return 'the owner policy has spend, post or limit rules, and a hook cannot tell what this tool spends or posts, or stop it changing those rules. Use a rules folder without them for this agent';
    }
    return null;
}
/** One tool call, decided. `stdin` is read by the caller so a test needs no process. */
async function runGuardHook(argv, io, stdin, ask = t3_guard_adapter_1.decide) {
    const block = (why) => {
        io.err(`TrustShell blocked this: ${why}`);
        return exports.HOOK_BLOCK;
    };
    try {
        const [flag, home, ...extra] = argv;
        if (flag !== '--home' || !home || !(0, node_path_1.isAbsolute)(home) || extra.length)
            return block(`the hook is set up wrong. It takes --home and one absolute folder.\n${exports.HOOK_USAGE}`);
        let call;
        try {
            call = JSON.parse(stdin());
        }
        catch {
            return block('the tool call could not be read, so nothing was checked');
        }
        const { tool_name: tool, hook_event_name: event } = (call ?? {});
        if (event !== undefined && event !== 'PreToolUse')
            return block('this hook answers PreToolUse only');
        if (typeof tool !== 'string' || !TOOL_NAME.test(tool))
            return block('the tool call has no name a policy can list');
        const why = unweighable(tool, home);
        if (why)
            return block(`${tool} was not allowed: ${why}`);
        const before = (0, t3_guard_adapter_1.ledgerLength)(home);
        const d = await ask({ tool, home });
        if (d.verdict === 'ALLOW') {
            // An ALLOW is believed only with its record, read here from the ledger, not because someone returned the word.
            const unproven = d.reason !== t3_guard_adapter_1.T3_REASON.allowed || d.exit !== 0 ? 'the answer contradicts itself' : (0, t3_guard_adapter_1.unprovenAllow)(d.receipt, { tool, cls: 'other' }, home, before);
            return unproven ? block(`${tool} was not allowed: ${unproven}`) : exports.HOOK_ALLOW;
        }
        const rec = d.receipt ? ` (record ${d.receipt.record})` : '';
        return block(`${tool} was not allowed: ${d.notes.join('; ') || d.reason}${rec}`);
    }
    catch (e) {
        return block(`the check failed: ${e instanceof Error ? e.message : String(e)}`);
    }
}
/** PURE. Claude Code: a file for `--settings`, which outranks a project's own settings (managed settings outrank both). */
function claudeHookSettings(node, cli, home) {
    return {
        env: Object.fromEntries(exports.PRELOAD_VARS.map((v) => [v, ''])),
        disableAllHooks: false,
        hooks: {
            PreToolUse: [
                {
                    matcher: '*',
                    // Exec form (args): no shell, so no quoting and no Git Bash needed on Windows.
                    hooks: [{ type: 'command', command: node, args: [cli, 'guard', 'hook', '--home', home], timeout: HOOK_TIMEOUT_S, onFailure: 'block' }],
                },
            ],
        },
    };
}
/** PURE. Codex: a hooks.json. It has no exec form, so the paths go through a shell; one it could rewrite is refused. */
function codexHookSettings(node, cli, home) {
    const quote = (p) => {
        if (/["$`%!\r\n]/.test(p) || p.endsWith('\\'))
            throw new Error(`a shell could change this path, so no Codex hook was written: ${p}`);
        return `"${p}"`;
    };
    const command = `${quote(node)} ${quote(cli)} guard hook --home ${quote(home)}`;
    return { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command, timeout: HOOK_TIMEOUT_S }] }] } };
}
/** `guard hook-settings`: writes nothing but the file --out names, and never over one that exists. */
function runHookSettings(argv, io, env = process.env, cli = (0, node_path_1.join)(__dirname, 'index.js')) {
    const bad = (m) => {
        io.err(`error: ${m}\n${exports.HOOK_USAGE}`);
        return 2;
    };
    let target;
    let out;
    for (let i = 0; i < argv.length; i += 2) {
        const v = argv[i + 1];
        if (argv[i] !== '--for' && argv[i] !== '--out')
            return bad(`guard hook-settings: unexpected ${argv[i]}`);
        if (v === undefined || v.startsWith('-'))
            return bad(`${argv[i]} requires a value`);
        if (argv[i] === '--for')
            target = v;
        else
            out = v;
    }
    if (target !== 'claude' && target !== 'codex')
        return bad('guard hook-settings requires --for claude or --for codex');
    const home = (0, node_path_1.resolve)((0, guardrails_1.trustshellHome)(env));
    let text;
    try {
        text = JSON.stringify((target === 'claude' ? claudeHookSettings : codexHookSettings)(process.execPath, cli, home), null, 2);
    }
    catch (e) {
        io.err(`error: ${e.message}`);
        return 2;
    }
    const shadow = (0, guardrails_1.homeShadowWarning)(env);
    if (shadow)
        io.err(shadow);
    if (!(0, node_fs_1.existsSync)((0, node_path_1.join)(home, guardrails_1.POLICY_FILE)))
        io.err(`note: no policy in ${home}, so this hook blocks every tool call until trustshell guard init writes one`);
    if (/[\\/]_npx[\\/]/.test(cli))
        io.err('note: this copy of trustshell is in the npx cache, which can be emptied. Install it, then run this again.');
    io.err(target === 'claude'
        ? 'note: Claude Code 2.1.295 or later. An older one ignores onFailure, so a hook that cannot start lets the call run.'
        : 'note: Codex skips a hook until you review and trust it with /hooks, and it has no block-on-failure: a hook that cannot start lets the call run. The Claude Code hook is the stronger of the two.');
    if (out === undefined) {
        io.out(text);
        return 0;
    }
    try {
        (0, node_fs_1.writeFileSync)(out, `${text}\n`, { flag: 'wx', mode: 0o600 });
    }
    catch (e) {
        io.err(`not written: ${e.code === 'EEXIST' ? `${out} exists` : e.message}`);
        return 2;
    }
    io.out(`wrote ${(0, node_path_1.resolve)(out)}`);
    return 0;
}
/** The hook's stdin. A terminal has nothing to read, so it is an empty call, which blocks. */
function readHookStdin() {
    return process.stdin.isTTY ? '' : (0, node_fs_1.readFileSync)(0, 'utf8');
}
