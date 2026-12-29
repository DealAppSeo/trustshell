/**
 * What each AI provider does with text it receives. Phase 1 of docs/MEMORY_AND_DATA_CHOICES.md.
 *
 * THE TABLE IS EMPTY ON PURPOSE. A row may be added only after somebody opens the provider's current
 * data policy and records the date (follow-up F2). Until then every provider reads as `unknown`,
 * which is the honest answer. Do not fill a row from memory.
 */
export type MayTrain = 'yes' | 'no' | 'unknown';

export interface ProviderPolicy {
  policy_url: string;
  /** YYYY-MM-DD the link and the training answer were last read. */
  policy_checked_on: string;
  may_train_on_input: MayTrain;
}

export const PROVIDER_POLICIES: Readonly<Record<string, ProviderPolicy>> = {};

/** A row older than this is no longer a fact about today. */
export const POLICY_MAX_AGE_DAYS = 90;

export function providerPolicy(
  name: string,
  now: Date,
  table: Readonly<Record<string, ProviderPolicy>> = PROVIDER_POLICIES,
): { policy_url: string | null; policy_checked_on: string | null; may_train_on_input: MayTrain } {
  const key = name.toLowerCase();
  const row = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
  const age = row ? (now.getTime() - Date.parse(row.policy_checked_on)) / 86_400_000 : NaN;
  // A missing, undated or future-dated row is unknown, not trusted.
  if (!row || !(age >= 0 && age <= POLICY_MAX_AGE_DAYS)) {
    return { policy_url: null, policy_checked_on: null, may_train_on_input: 'unknown' };
  }
  return { ...row };
}
