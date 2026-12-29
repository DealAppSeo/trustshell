/**
 * Rules as data: a harness event in, allow / ask / deny out. Pure (only loadRules reads files), no model,
 * no network. Rules are JSON, so loading someone's rules never runs their code.
 * A rule is a text match, not a sandbox: a command built at run time gets past it.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

export interface HarnessEvent {
  harness: string;
  kind: 'tool' | 'prompt';
  tool: string;
  text: string;
  path: string;
  input: Record<string, unknown>;
  cwd: string;
  subagent: boolean;
}
export interface RawEvent { harness?: string; tool?: string; input?: unknown; prompt?: string; cwd?: string; subagent?: boolean }
export interface Decision { decision: 'allow' | 'ask' | 'deny'; rule_id: string | null; why: string; fix: string; matched: string[] }

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const squash = (s: string): string => s.replace(/\s+/g, ' ').toLowerCase();
/**
 * GrokCode nests the real input under input.tool_input. With anything else beside it, one half can be a decoy for the
 * other and nothing here says which half runs, so the call is refused, not judged on a guess.
 */
function realInput(input: Obj): Obj {
  if (!isObj(input.tool_input)) return input;
  if (Object.keys(input).some((k) => k !== 'tool_input' && k !== 'tool_name')) throw new Error('ambiguous call: a nested tool_input beside other input');
  return input.tool_input;
}

export function makeEvent(raw: RawEvent): HarnessEvent {
  if (!isObj(raw)) throw new Error('event is not a JSON object');
  const base = { harness: typeof raw.harness === 'string' ? raw.harness : 'unknown', cwd: typeof raw.cwd === 'string' ? raw.cwd : '', subagent: raw.subagent === true };
  if (raw.tool === undefined && typeof raw.prompt === 'string') {
    return { ...base, kind: 'prompt', tool: '', text: squash(raw.prompt), path: '', input: { prompt: raw.prompt } };
  }
  if (typeof raw.tool !== 'string' || !raw.tool) throw new Error('event has neither a tool nor a prompt');
  const input = raw.input === undefined ? {} : raw.input;
  if (!isObj(input)) throw new Error('event input is not an object');
  const real = realInput(input);
  let tool = raw.tool.toLowerCase();
  if (tool === 'use_tool' && typeof input.tool_name === 'string' && input.tool_name) tool = input.tool_name.toLowerCase();
  if (tool === 'run_terminal_command' || tool === 'run_terminal_cmd') tool = 'bash';
  if (tool === 'search_replace') tool = 'edit';
  if (!tool.startsWith('mcp__') && /^[a-z0-9_-]+__[a-z0-9_-]+$/.test(tool)) tool = `mcp__${tool}`;
  const rest = { ...real };
  delete rest.description;
  const text = typeof real.command === 'string' ? real.command : JSON.stringify(rest);
  const path = String(real.file_path || real.notebook_path || real.target_file || '').toLowerCase();
  return { ...base, kind: 'tool', tool, text: squash(text), path, input };
}

export function fromClaudeHook(json: unknown): HarnessEvent {
  if (!isObj(json)) throw new Error('hook payload is not a JSON object');
  const base = { harness: 'claude-code', cwd: typeof json.cwd === 'string' ? json.cwd : '', subagent: typeof json.agent_id === 'string' };
  if (json.hook_event_name === 'UserPromptSubmit' && typeof json.prompt === 'string') return makeEvent({ ...base, prompt: json.prompt });
  if (json.hook_event_name === 'PreToolUse' && typeof json.tool_name === 'string' && isObj(json.tool_input)) {
    return makeEvent({ ...base, tool: json.tool_name, input: json.tool_input });
  }
  throw new Error('not a PreToolUse or UserPromptSubmit hook payload');
}

const nonEmpty = z.string().min(1);
const Pattern = z.union([nonEmpty, z.strictObject({ in: z.string().regex(/^(text|path|tool|input\..+)$/), re: nonEmpty })]);
const Clause = z
  .strictObject({ tool: nonEmpty.optional(), not_tool: nonEmpty.optional(), all: z.array(Pattern).min(1).optional(), none: z.array(Pattern).min(1).optional(), subagent: z.boolean().optional() })
  .refine((c) => c.tool !== undefined || c.all !== undefined || c.none !== undefined, 'a clause needs tool, all or none');
const Fixture = z.union([
  z.strictObject({ tool: nonEmpty, input: z.record(z.string(), z.unknown()).optional(), cwd: z.string().optional(), subagent: z.boolean().optional() }),
  z.strictObject({ prompt: z.string() }),
]);
const RuleSchema = z.strictObject({
  id: nonEmpty,
  kind: z.enum(['tool', 'prompt']).default('tool'),
  decision: z.enum(['deny', 'ask']),
  why: nonEmpty,
  fix: nonEmpty,
  when: z.array(Clause).min(1),
  fixtures: z.strictObject({ deny: z.array(Fixture).optional(), allow: z.array(Fixture).optional() }).optional(),
});

interface Match { in: string; re: RegExp }
export interface CompiledClause { tool?: RegExp; not_tool?: RegExp; subagent?: boolean; all: Match[]; none: Match[] }
export interface RuleFixture { tool?: string; input?: Record<string, unknown>; cwd?: string; subagent?: boolean; prompt?: string }
/** Written out, not inferred: an inferred type puts the schema library's own types, and its version, into the published .d.ts. */
export interface Rule {
  id: string;
  kind: 'tool' | 'prompt';
  decision: 'deny' | 'ask';
  why: string;
  fix: string;
  when: CompiledClause[];
  fixtures?: { deny?: RuleFixture[]; allow?: RuleFixture[] };
}

export function parseRules(input: unknown): Rule[] {
  if (!Array.isArray(input)) throw new Error('rules must be a JSON array');
  const seen = new Set<string>();
  return input.map((raw, n) => {
    const name = isObj(raw) && typeof raw.id === 'string' ? raw.id : `#${n + 1}`;
    const parsed = RuleSchema.safeParse(raw);
    if (!parsed.success) {
      const i = parsed.error.issues[0];
      const unknown = i?.code === 'unrecognized_keys' ? ` (${i.keys.join(', ')})` : '';
      throw new Error(`rule ${name}: field ${i?.path.join('.') || '(rule)'}: ${i?.message}${unknown}`);
    }
    const r = parsed.data;
    if (seen.has(r.id)) throw new Error(`rule ${r.id}: field id: duplicate id`);
    seen.add(r.id);
    const compile = (re: string, field: string): RegExp => {
      try {
        return new RegExp(re, 'i');
      } catch (e) {
        throw new Error(`rule ${r.id}: field ${field}: ${(e as Error).message}`);
      }
    };
    const pattern = (p: z.infer<typeof Pattern>, field: string): Match =>
      typeof p === 'string' ? { in: 'text', re: compile(p, field) } : { in: p.in, re: compile(p.re, field) };
    const when = r.when.map((c, i): CompiledClause => ({
      tool: c.tool === undefined ? undefined : compile(c.tool, `when.${i}.tool`),
      not_tool: c.not_tool === undefined ? undefined : compile(c.not_tool, `when.${i}.not_tool`),
      subagent: c.subagent,
      all: (c.all ?? []).map((p, j) => pattern(p, `when.${i}.all.${j}`)),
      none: (c.none ?? []).map((p, j) => pattern(p, `when.${i}.none.${j}`)),
    }));
    return { ...r, when };
  });
}

export function loadRules(path: string): Rule[] {
  const files = statSync(path).isDirectory() ? readdirSync(path).filter((f) => f.endsWith('.json')).sort().map((f) => join(path, f)) : [path];
  const all = files.flatMap((f) => {
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
    } catch (e) {
      throw new Error(`${f}: ${(e as Error).message}`);
    }
    if (!Array.isArray(data)) throw new Error(`${f}: a rules file is a JSON array`);
    return data as unknown[];
  });
  if (all.length === 0) throw new Error(`no rules in ${path}`);
  return parseRules(all);
}

function field(event: HarnessEvent, name: string): string {
  if (name === 'text' || name === 'path' || name === 'tool') return event[name];
  const input = realInput(event.input);
  const key = name.slice('input.'.length);
  const v = Object.prototype.hasOwnProperty.call(input, key) ? input[key] : undefined;
  return v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v);
}

function fires(rule: Rule, event: HarnessEvent): boolean {
  if (rule.kind !== event.kind) return false;
  const hit = (m: Match): boolean => m.re.test(field(event, m.in));
  return rule.when.some((c) => (c.subagent === undefined || c.subagent === event.subagent) && (!c.tool || c.tool.test(event.tool)) && !c.not_tool?.test(event.tool) && c.all.every(hit) && !c.none.some(hit));
}

export function evaluate(event: HarnessEvent, rules: Rule[]): Decision {
  const fired = rules.filter((r) => fires(r, event));
  const top = fired.find((r) => r.decision === 'deny') ?? fired[0];
  return { decision: top?.decision ?? 'allow', rule_id: top?.id ?? null, why: top?.why ?? '', fix: top?.fix ?? '', matched: fired.map((r) => r.id) };
}

/** `{{x30}}` becomes 30 x's, so a fake credential never appears whole in a rules file. */
const expand = <T>(v: T): T => JSON.parse(JSON.stringify(v).split('{{x30}}').join('x'.repeat(30))) as T;

export function testRules(rules: Rule[]): { rule_id: string; ok: boolean; problems: string[] }[] {
  return rules.map((rule) => {
    const problems: string[] = [];
    const events: HarnessEvent[] = [];
    for (const want of ['deny', 'allow'] as const) {
      const list = rule.fixtures?.[want] ?? [];
      if (list.length === 0) problems.push(`no ${want} fixture`);
      list.forEach((f, i) => {
        const event = makeEvent(expand(f));
        events.push(event);
        if (fires(rule, event) !== (want === 'deny')) problems.push(`${want} fixture ${i + 1} ${want === 'deny' ? 'did not fire' : 'fired'}`);
      });
    }
    const before = events.map((e) => fires(rule, e));
    const survives = (when: CompiledClause[]): boolean => events.every((e, i) => fires({ ...rule, when }, e) === before[i]);
    rule.when.forEach((c, i) => {
      if (survives(rule.when.filter((_, k) => k !== i))) problems.push(`clause ${i + 1} is untested: deleting it changes no fixture`);
      if (c.subagent !== undefined && survives(rule.when.map((x, k) => (k === i ? { ...c, subagent: undefined } : x)))) {
        problems.push(`clause ${i + 1} subagent is untested: deleting it changes no fixture`);
      }
      if (c.not_tool !== undefined && survives(rule.when.map((x, k) => (k === i ? { ...c, not_tool: undefined } : x)))) {
        problems.push(`clause ${i + 1} not_tool is untested: deleting it changes no fixture`);
      }
      c.none.forEach((_, j) => {
        const without = { ...c, none: c.none.filter((__, k) => k !== j) };
        if (survives(rule.when.map((x, k) => (k === i ? without : x)))) problems.push(`clause ${i + 1} none ${j + 1} is untested: deleting it changes no fixture`);
      });
    });
    return { rule_id: rule.id, ok: problems.length === 0, problems };
  });
}
