export declare const DISCLOSURE_POLICY_SCHEMA = "trustshell.disclosure-policy/1";
export declare const DISCLOSURE_RECORD_SCHEMA = "trustshell.disclosure-record/1";
export interface DestinationRule {
    fields: string[];
    templates: string[];
    max_chars: number;
    max_total_chars: number;
}
export interface DisclosurePolicy {
    schema: typeof DISCLOSURE_POLICY_SCHEMA;
    /** unix seconds. At or after it, everything is denied. */
    expires_at: number;
    destinations: Record<string, DestinationRule>;
    observers: string[][];
    never_together: string[][];
    documents: string[];
    names: string[];
}
export interface DisclosureRequest {
    destination: string;
    template: string;
}
export interface DisclosureRecord {
    schema: typeof DISCLOSURE_RECORD_SCHEMA;
    seq: number;
    ts: string;
    destination: string;
    /** The destination and every one grouped with it at the time: later policy changes do not undo what they were told. */
    read_by: string[];
    decision: 'ALLOWED' | 'DENIED';
    /** Codes and fact ids only. */
    reasons: string[];
    /** The facts released, found inside another one included (ALLOWED), or asked for (DENIED). */
    fields: string[];
    /** Facts too short to search for in the text, so the scan says nothing about them. */
    not_scanned: string[];
    /** Keyed and tied to this record's number: a template can hold a private value, so neither a hash nor a repeat may confirm a guess. */
    template: string;
    chars: number;
    /** HMAC of the payload under this record's own key; null when denied (nothing was released). */
    payload_commitment: string | null;
    /** Keyed: a plain hash would let a reader test guesses about what the policy holds. */
    policy_commitment: string | null;
    prev: string | null;
    hash: string;
}
export type DisclosureDecision = {
    ok: true;
    payload: string;
    record: DisclosureRecord;
} | {
    ok: false;
    record: DisclosureRecord;
};
export declare const templateHash: (t: string) => string;
/** The policy, or null when any part of it is not exactly the shape above. Null denies everything. */
export declare function parseDisclosurePolicy(input: unknown): DisclosurePolicy | null;
/** Fact ids (not in `skip`) whose value appears in `text`, and the ids too short to look for. */
export declare function scanForFacts(text: string, facts: Readonly<Record<string, string>>, skip: readonly string[], names?: readonly string[]): {
    found: string[];
    not_scanned: string[];
};
/**
 * Every record in order, or null when a line is unreadable or the chain does not link. The chain alone is unkeyed: it does
 * not catch records missing from the end or a chain rebuilt from scratch. The gate checks the keyed head for those.
 */
export declare function readDisclosureLedger(text: string): DisclosureRecord[] | null;
/** Is `payload` the exact text this record released? Needs that record's opening, which only the owner can produce. */
export declare function verifyPayload(record: DisclosureRecord, payload: string, opening: string): boolean;
/** Where the ledger lives. Both calls are synchronous: a write still in flight is a write that may never happen. */
export interface DisclosureStore {
    read(): {
        ledger: string;
        head: string | null;
    };
    /** Store both durably before returning, or throw. Keep `head` apart from the ledger. */
    append(line: string, head: string): void;
}
export interface DisclosureGateOptions {
    policy: unknown;
    /** The private vault. Stays in this process: no value is ever written to a record or a reason. */
    facts: Record<string, string>;
    /** At least 32 bytes, kept by the owner. */
    key: Buffer;
    store: DisclosureStore;
    nowS?: () => number;
}
export declare class DisclosureGate {
    private readonly o;
    private readonly policy;
    private readonly facts;
    private stopped;
    constructor(o: DisclosureGateOptions);
    private mac;
    /** The key that opens one record's commitment and no other. */
    opening(seq: number): string;
    private history;
    /**
     * Decide, record, and only then return the payload. Call it again for every retry and every fallback: each is
     * another disclosure, to that destination, under that destination's own rule.
     * ponytail: re-reads the whole ledger each time, so gates in one process share it. Two processes need Guard's file lock.
     */
    decide(input: DisclosureRequest): DisclosureDecision;
}
