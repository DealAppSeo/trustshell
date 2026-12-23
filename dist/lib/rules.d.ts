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
export interface RawEvent {
    harness?: string;
    tool?: string;
    input?: unknown;
    prompt?: string;
    cwd?: string;
    subagent?: boolean;
}
export interface Decision {
    decision: 'allow' | 'ask' | 'deny';
    rule_id: string | null;
    why: string;
    fix: string;
    matched: string[];
}
export declare function makeEvent(raw: RawEvent): HarnessEvent;
export declare function fromClaudeHook(json: unknown): HarnessEvent;
interface Match {
    in: string;
    re: RegExp;
}
export interface CompiledClause {
    tool?: RegExp;
    not_tool?: RegExp;
    subagent?: boolean;
    all: Match[];
    none: Match[];
}
export interface RuleFixture {
    tool?: string;
    input?: Record<string, unknown>;
    cwd?: string;
    subagent?: boolean;
    prompt?: string;
}
/** Written out, not inferred: an inferred type puts the schema library's own types, and its version, into the published .d.ts. */
export interface Rule {
    id: string;
    kind: 'tool' | 'prompt';
    decision: 'deny' | 'ask';
    why: string;
    fix: string;
    when: CompiledClause[];
    fixtures?: {
        deny?: RuleFixture[];
        allow?: RuleFixture[];
    };
}
export declare function parseRules(input: unknown): Rule[];
export declare function loadRules(path: string): Rule[];
export declare function evaluate(event: HarnessEvent, rules: Rule[]): Decision;
export declare function testRules(rules: Rule[]): {
    rule_id: string;
    ok: boolean;
    problems: string[];
}[];
export {};
