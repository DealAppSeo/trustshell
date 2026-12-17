type IO = {
    out: (s: string) => void;
    err: (s: string) => void;
};
export declare const RECORD_USAGE = "trustshell record <sub> [--db <path>] [--json]\n  init | goal add | rule add|set|retire|import | note | import-observations | outcome add | report";
export declare function runRecord(argv: string[], io: IO, env?: NodeJS.ProcessEnv): number;
export {};
