/**
 * `trustshell rules test|check`: run your own JSON rules over one harness event, or check the rules' own
 * fixtures. Local, no network, no model. `check` fails closed: what it cannot check is never an allow.
 * Exit (test): 0 all ok, 1 a rule fails, 2 usage or unloadable rules.
 * Exit (check, json): 0 allow, 5 deny or ask, 2 NOT_CHECKED. (claude): 0 allow or ask, 2 deny.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluate, fromClaudeHook, loadRules, makeEvent, testRules, type Decision, type RawEvent } from '../lib/rules';
import { cleanCodePoints } from '../lib/action-evidence';
import { EXIT_REFUSED } from './guard';

/** Cleaned before encoding: an escaped control character would come back to life in whatever reads the JSON. */
const toJson = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) => (typeof x === 'string' ? cleanCodePoints(x, true) : x));

type IO = { out: (s: string) => void; err: (s: string) => void };

const STARTER = join(__dirname, '..', '..', 'rules', 'starter.json');
export const RULES_USAGE = `trustshell rules test [--rules <file|folder>] [--json]
  trustshell rules check [--rules <file|folder>] [--format json|claude]   (one event on stdin)`;

function readStdin(): string {
  if (process.stdin.isTTY) throw new Error('no event on stdin');
  return readFileSync(0, 'utf8');
}

/** The Claude Code hook refusal: exit 2 with the reason on stderr, and the hook JSON on stdout. */
function hookDeny(io: IO, hook: unknown, reason: string): number {
  const json =
    hook === 'UserPromptSubmit'
      ? { decision: 'block', reason }
      : { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
  io.out(toJson(json));
  io.err(reason);
  return 2;
}

const message = (d: Decision): string => `trustshell rule ${d.rule_id}: ${d.why} Fix: ${d.fix}`;

export function runRules(argv: string[], raw: IO, stdin: () => string = readStdin): number {
  // Rules files and arguments are text someone else may have written: print them as text.
  const io: IO = { out: (s) => raw.out(cleanCodePoints(s, true)), err: (s) => raw.err(cleanCodePoints(s, true)) };
  const [sub, ...rest] = argv;
  // Read the format first, so a later usage error still answers in the hook's protocol.
  const claude = rest[rest.indexOf('--format') + 1] === 'claude' && rest.includes('--format');
  let hook: unknown;
  try {
    let path = STARTER;
    let format = 'json';
    let json = false;
    for (let i = 0; i < rest.length; i += 1) {
      const a = rest[i];
      if (a === '--json' && sub === 'test') json = true;
      else if (a === '--rules' && rest[i + 1]) path = rest[(i += 1)] as string;
      else if (a === '--format' && sub === 'check' && (rest[i + 1] === 'json' || rest[i + 1] === 'claude')) format = rest[(i += 1)] as string;
      else throw new Error(`bad argument "${a}"\n${RULES_USAGE}`);
    }
    if (sub === 'test') {
      const results = testRules(loadRules(path));
      const bad = results.filter((r) => !r.ok);
      if (json) io.out(toJson(results));
      else if (bad.length === 0) io.out(`${results.length} rules ok`);
      else for (const r of bad) io.out(`${r.rule_id}: ${r.problems.join('; ')}`);
      return bad.length === 0 ? 0 : 1;
    }
    if (sub !== 'check') throw new Error(`unknown rules command "${sub ?? ''}"\n${RULES_USAGE}`);
    const payload = JSON.parse(stdin().replace(/^\uFEFF/, '')) as unknown;
    hook = (payload as { hook_event_name?: unknown } | null)?.hook_event_name;
    const event = format === 'claude' ? fromClaudeHook(payload) : makeEvent(payload as RawEvent);
    const d = evaluate(event, loadRules(path));
    if (format === 'json') {
      io.out(toJson(d));
      return d.decision === 'allow' ? 0 : EXIT_REFUSED;
    }
    if (d.decision === 'allow') return 0;
    // A prompt hook has no "ask": printing one would let the prompt through.
    if (d.decision === 'deny' || event.kind === 'prompt') return hookDeny(io, hook, message(d));
    io.out(toJson({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: message(d) } }));
    return 0;
  } catch (e) {
    const why = `NOT_CHECKED ${(e as Error).message}`;
    if (claude) return hookDeny(io, hook, `trustshell rules: ${why}. Nothing was allowed.`);
    if (sub === 'check') io.out(toJson({ decision: 'NOT_CHECKED', why }));
    io.err(why);
    return 2;
  }
}
