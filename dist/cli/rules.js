"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RULES_USAGE = void 0;
exports.runRules = runRules;
/**
 * `trustshell rules test|check`: run your own JSON rules over one harness event, or check the rules' own
 * fixtures. Local, no network, no model. `check` fails closed: what it cannot check is never an allow.
 * Exit (test): 0 all ok, 1 a rule fails, 2 usage or unloadable rules.
 * Exit (check, json): 0 allow, 5 deny or ask, 2 NOT_CHECKED. (claude): 0 allow or ask, 2 deny.
 */
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const rules_1 = require("../lib/rules");
const action_evidence_1 = require("../lib/action-evidence");
const guard_1 = require("./guard");
/** Cleaned before encoding: an escaped control character would come back to life in whatever reads the JSON. */
const toJson = (v) => JSON.stringify(v, (_k, x) => (typeof x === 'string' ? (0, action_evidence_1.cleanCodePoints)(x, true) : x));
const STARTER = (0, node_path_1.join)(__dirname, '..', '..', 'rules', 'starter.json');
exports.RULES_USAGE = `trustshell rules test [--rules <file|folder>] [--json]
  trustshell rules check [--rules <file|folder>] [--format json|claude]   (one event on stdin)`;
function readStdin() {
    if (process.stdin.isTTY)
        throw new Error('no event on stdin');
    return (0, node_fs_1.readFileSync)(0, 'utf8');
}
/** The Claude Code hook refusal: exit 2 with the reason on stderr, and the hook JSON on stdout. */
function hookDeny(io, hook, reason) {
    const json = hook === 'UserPromptSubmit'
        ? { decision: 'block', reason }
        : { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
    io.out(toJson(json));
    io.err(reason);
    return 2;
}
const message = (d) => `trustshell rule ${d.rule_id}: ${d.why} Fix: ${d.fix}`;
function runRules(argv, raw, stdin = readStdin) {
    // Rules files and arguments are text someone else may have written: print them as text.
    const io = { out: (s) => raw.out((0, action_evidence_1.cleanCodePoints)(s, true)), err: (s) => raw.err((0, action_evidence_1.cleanCodePoints)(s, true)) };
    const [sub, ...rest] = argv;
    // Read the format first, so a later usage error still answers in the hook's protocol.
    const claude = rest[rest.indexOf('--format') + 1] === 'claude' && rest.includes('--format');
    let hook;
    try {
        let path = STARTER;
        let format = 'json';
        let json = false;
        for (let i = 0; i < rest.length; i += 1) {
            const a = rest[i];
            if (a === '--json' && sub === 'test')
                json = true;
            else if (a === '--rules' && rest[i + 1])
                path = rest[(i += 1)];
            else if (a === '--format' && sub === 'check' && (rest[i + 1] === 'json' || rest[i + 1] === 'claude'))
                format = rest[(i += 1)];
            else
                throw new Error(`bad argument "${a}"\n${exports.RULES_USAGE}`);
        }
        if (sub === 'test') {
            const results = (0, rules_1.testRules)((0, rules_1.loadRules)(path));
            const bad = results.filter((r) => !r.ok);
            if (json)
                io.out(toJson(results));
            else if (bad.length === 0)
                io.out(`${results.length} rules ok`);
            else
                for (const r of bad)
                    io.out(`${r.rule_id}: ${r.problems.join('; ')}`);
            return bad.length === 0 ? 0 : 1;
        }
        if (sub !== 'check')
            throw new Error(`unknown rules command "${sub ?? ''}"\n${exports.RULES_USAGE}`);
        const payload = JSON.parse(stdin().replace(/^\uFEFF/, ''));
        hook = payload?.hook_event_name;
        const event = format === 'claude' ? (0, rules_1.fromClaudeHook)(payload) : (0, rules_1.makeEvent)(payload);
        const d = (0, rules_1.evaluate)(event, (0, rules_1.loadRules)(path));
        if (format === 'json') {
            io.out(toJson(d));
            return d.decision === 'allow' ? 0 : guard_1.EXIT_REFUSED;
        }
        if (d.decision === 'allow')
            return 0;
        // A prompt hook has no "ask": printing one would let the prompt through.
        if (d.decision === 'deny' || event.kind === 'prompt')
            return hookDeny(io, hook, message(d));
        io.out(toJson({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: message(d) } }));
        return 0;
    }
    catch (e) {
        const why = `NOT_CHECKED ${e.message}`;
        if (claude)
            return hookDeny(io, hook, `trustshell rules: ${why}. Nothing was allowed.`);
        if (sub === 'check')
            io.out(toJson({ decision: 'NOT_CHECKED', why }));
        io.err(why);
        return 2;
    }
}
