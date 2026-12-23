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
declare const RuleSchema: z.ZodObject<{
    id: z.ZodString;
    kind: z.ZodDefault<z.ZodEnum<["tool", "prompt"]>>;
    decision: z.ZodEnum<["deny", "ask"]>;
    why: z.ZodString;
    fix: z.ZodString;
    when: z.ZodArray<z.ZodEffects<z.ZodObject<{
        tool: z.ZodOptional<z.ZodString>;
        not_tool: z.ZodOptional<z.ZodString>;
        all: z.ZodOptional<z.ZodArray<z.ZodUnion<[z.ZodString, z.ZodObject<{
            in: z.ZodString;
            re: z.ZodString;
        }, "strict", z.ZodTypeAny, {
            re: string;
            in: string;
        }, {
            re: string;
            in: string;
        }>]>, "many">>;
        none: z.ZodOptional<z.ZodArray<z.ZodUnion<[z.ZodString, z.ZodObject<{
            in: z.ZodString;
            re: z.ZodString;
        }, "strict", z.ZodTypeAny, {
            re: string;
            in: string;
        }, {
            re: string;
            in: string;
        }>]>, "many">>;
        subagent: z.ZodOptional<z.ZodBoolean>;
    }, "strict", z.ZodTypeAny, {
        none?: (string | {
            re: string;
            in: string;
        })[] | undefined;
        tool?: string | undefined;
        subagent?: boolean | undefined;
        not_tool?: string | undefined;
        all?: (string | {
            re: string;
            in: string;
        })[] | undefined;
    }, {
        none?: (string | {
            re: string;
            in: string;
        })[] | undefined;
        tool?: string | undefined;
        subagent?: boolean | undefined;
        not_tool?: string | undefined;
        all?: (string | {
            re: string;
            in: string;
        })[] | undefined;
    }>, {
        none?: (string | {
            re: string;
            in: string;
        })[] | undefined;
        tool?: string | undefined;
        subagent?: boolean | undefined;
        not_tool?: string | undefined;
        all?: (string | {
            re: string;
            in: string;
        })[] | undefined;
    }, {
        none?: (string | {
            re: string;
            in: string;
        })[] | undefined;
        tool?: string | undefined;
        subagent?: boolean | undefined;
        not_tool?: string | undefined;
        all?: (string | {
            re: string;
            in: string;
        })[] | undefined;
    }>, "many">;
    fixtures: z.ZodOptional<z.ZodObject<{
        deny: z.ZodOptional<z.ZodArray<z.ZodUnion<[z.ZodObject<{
            tool: z.ZodString;
            input: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
            cwd: z.ZodOptional<z.ZodString>;
            subagent: z.ZodOptional<z.ZodBoolean>;
        }, "strict", z.ZodTypeAny, {
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        }, {
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        }>, z.ZodObject<{
            prompt: z.ZodString;
        }, "strict", z.ZodTypeAny, {
            prompt: string;
        }, {
            prompt: string;
        }>]>, "many">>;
        allow: z.ZodOptional<z.ZodArray<z.ZodUnion<[z.ZodObject<{
            tool: z.ZodString;
            input: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
            cwd: z.ZodOptional<z.ZodString>;
            subagent: z.ZodOptional<z.ZodBoolean>;
        }, "strict", z.ZodTypeAny, {
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        }, {
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        }>, z.ZodObject<{
            prompt: z.ZodString;
        }, "strict", z.ZodTypeAny, {
            prompt: string;
        }, {
            prompt: string;
        }>]>, "many">>;
    }, "strict", z.ZodTypeAny, {
        allow?: ({
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        } | {
            prompt: string;
        })[] | undefined;
        deny?: ({
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        } | {
            prompt: string;
        })[] | undefined;
    }, {
        allow?: ({
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        } | {
            prompt: string;
        })[] | undefined;
        deny?: ({
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        } | {
            prompt: string;
        })[] | undefined;
    }>>;
}, "strict", z.ZodTypeAny, {
    kind: "tool" | "prompt";
    why: string;
    decision: "ask" | "deny";
    id: string;
    when: {
        none?: (string | {
            re: string;
            in: string;
        })[] | undefined;
        tool?: string | undefined;
        subagent?: boolean | undefined;
        not_tool?: string | undefined;
        all?: (string | {
            re: string;
            in: string;
        })[] | undefined;
    }[];
    fix: string;
    fixtures?: {
        allow?: ({
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        } | {
            prompt: string;
        })[] | undefined;
        deny?: ({
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        } | {
            prompt: string;
        })[] | undefined;
    } | undefined;
}, {
    why: string;
    decision: "ask" | "deny";
    id: string;
    when: {
        none?: (string | {
            re: string;
            in: string;
        })[] | undefined;
        tool?: string | undefined;
        subagent?: boolean | undefined;
        not_tool?: string | undefined;
        all?: (string | {
            re: string;
            in: string;
        })[] | undefined;
    }[];
    fix: string;
    kind?: "tool" | "prompt" | undefined;
    fixtures?: {
        allow?: ({
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        } | {
            prompt: string;
        })[] | undefined;
        deny?: ({
            tool: string;
            cwd?: string | undefined;
            subagent?: boolean | undefined;
            input?: Record<string, unknown> | undefined;
        } | {
            prompt: string;
        })[] | undefined;
    } | undefined;
}>;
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
export interface Rule extends Omit<z.infer<typeof RuleSchema>, 'when'> {
    when: CompiledClause[];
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
