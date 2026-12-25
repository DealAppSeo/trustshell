type IO = {
    out: (s: string) => void;
    err: (s: string) => void;
};
export declare const RULES_USAGE = "trustshell rules test [--rules <file|folder>] [--json]\n  trustshell rules check [--rules <file|folder>] [--format json|claude]   (one event on stdin)";
export declare function runRules(argv: string[], raw: IO, stdin?: () => string): number;
export {};
