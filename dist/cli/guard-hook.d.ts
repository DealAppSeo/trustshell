import { type T3Decision, type T3Request } from '../lib/t3-guard-adapter';
type IO = {
    out: (s: string) => void;
    err: (s: string) => void;
};
export declare const HOOK_USAGE = "trustshell guard hook-settings --for claude|codex [--out <new file>]   (print the hook settings, with today's rules folder pinned)\ntrustshell guard hook --home <absolute folder>   (the hook itself: PreToolUse JSON on stdin; EXIT 0 allowed, 2 blocked)";
/** The hook's own answers. Never anything else: see the header. */
export declare const HOOK_ALLOW = 0;
export declare const HOOK_BLOCK = 2;
/**
 * Variables that load code into a process before its first line runs. Set from a project's settings, NODE_OPTIONS,
 * LD_PRELOAD and LD_AUDIT each made this hook answer "allowed" (measured 2026-12-22, Linux). The rest are the same
 * kind and were not measured. The list is not proof that there are no others.
 */
export declare const PRELOAD_VARS: readonly ["NODE_OPTIONS", "LD_PRELOAD", "LD_AUDIT", "LD_LIBRARY_PATH", "DYLD_INSERT_LIBRARIES", "DYLD_LIBRARY_PATH"];
/** One tool call, decided. `stdin` is read by the caller so a test needs no process. */
export declare function runGuardHook(argv: string[], io: IO, stdin: () => string, ask?: (r: T3Request) => Promise<T3Decision>): Promise<number>;
/** PURE. Claude Code: a file for `--settings`, which outranks a project's own settings (managed settings outrank both). */
export declare function claudeHookSettings(node: string, cli: string, home: string): Record<string, unknown>;
/** PURE. Codex: a hooks.json. It has no exec form, so the paths go through a shell; one it could rewrite is refused. */
export declare function codexHookSettings(node: string, cli: string, home: string): Record<string, unknown>;
/** `guard hook-settings`: writes nothing but the file --out names, and never over one that exists. */
export declare function runHookSettings(argv: string[], io: IO, env?: NodeJS.ProcessEnv, cli?: string): number;
/** The hook's stdin. A terminal has nothing to read, so it is an empty call, which blocks. */
export declare function readHookStdin(): string;
export {};
