/**
 * The owner's signed policy: who an agent may pay, how much, until when, and with which tools.
 *
 * The trust gate in repid-engine (POST /api/v1/kernel/policy) records a policy only when the agent's
 * accountable owner signed exactly those terms. This module builds the terms, asks the wallet for the
 * signature and sends both. It holds no key and stores nothing.
 *
 * THE SIGNED SHAPE IS THE ENGINE'S (src/kernel/policy.ts): field names and their order are part of what is
 * signed. tests/agent-policy.test.ts keeps a copy of the engine's constants and fails if this file drifts.
 * If the engine's own shape changes, its answer is a refused signature, never a different policy.
 *
 * A LIMIT IS NEVER GUESSED. An empty or malformed field is an error the person reads, not a zero and not a
 * default, and an address that fails its checksum is refused rather than signed.
 */
import { TypedDataEncoder, getAddress, isAddress } from 'ethers';
import { BASE_SEPOLIA_CHAIN_ID, ensureBaseSepolia, parseUsdcInput, type Eip1193 } from './agent-spend-client';
import { engineFetch } from './repid-engine';

export type ToolKind = 'look-up' | 'own work' | 'post' | 'payment';

/** The tools the gate knows (repid-engine src/kernel/tool-list.ts). A name that is not here is refused there. */
export const POLICY_TOOLS: ReadonlyArray<{ name: string; kind: ToolKind; label: string }> = [
  { name: 'agent.http_get', kind: 'look-up', label: 'Read a page on the fixed list of sites' },
  { name: 'agent.read_engine_stats', kind: 'look-up', label: 'Read public statistics' },
  { name: 'agent.report_unmeasurable', kind: 'look-up', label: 'Say that something could not be measured' },
  { name: 'hal.evaluate', kind: 'look-up', label: 'Ask HAL to check a text' },
  { name: 'repid.read', kind: 'look-up', label: 'Read a RepID score' },
  { name: 'market.browse', kind: 'look-up', label: 'Look at the services on offer' },
  { name: 'contract.status', kind: 'look-up', label: 'See how far a job has got' },
  { name: 'agent.save_artifact', kind: 'own work', label: 'Save its own work for review' },
  { name: 'social.draft', kind: 'post', label: 'Put a social post in the queue' },
  { name: 'x402.pay', kind: 'payment', label: 'Pay for a job' },
  { name: 'agent.spend', kind: 'payment', label: "Spend from the owner's wallet or stake" },
];

/** The engine reads at most 64 entries in any list. */
const MAX_LIST = 64;
export const EXPIRY_DAYS = [7, 30, 90] as const;

/** The policy exactly as the engine reads it. Amounts are USDC in raw units (6 decimals). */
export type OwnerPolicy = {
  subject: string;
  owner: string;
  actions: string[];
  payees: string[];
  per_tx_raw: string;
  daily_raw: string;
  total_raw: string;
  /** Unix seconds. */
  expires_at: number;
  /** Only a higher number replaces the policy in force, so it is the time of signing in milliseconds. */
  nonce: string;
  authorized_impl_hashes: string[];
};

export type PolicyForm = {
  agentId: string;
  owner: string;
  tools: string[];
  /** One wallet address per line; commas and spaces also separate. */
  payees: string;
  perPayment: string;
  perDay: string;
  inTotal: string;
  days: number;
};

export type PolicyField = 'agent' | 'owner' | 'tools' | 'payees' | 'perPayment' | 'perDay' | 'inTotal' | 'days';
export type BuiltPolicy = { ok: true; policy: OwnerPolicy } | { ok: false; errors: Partial<Record<PolicyField, string>> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ZERO_ADDRESS = /^0x0{40}$/i;
const kindOf = (name: string) => POLICY_TOOLS.find((t) => t.name === name)?.kind;

export const paysAnyone = (tools: readonly string[]) => tools.some((t) => kindOf(t) === 'payment');

function readPayees(text: string): { ok: true; payees: string[] } | { ok: false; error: string } {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0) return { ok: false, error: 'Add at least one wallet it may pay.' };
  if (parts.length > MAX_LIST) return { ok: false, error: `At most ${MAX_LIST} wallets fit in one policy.` };
  const payees: string[] = [];
  for (const part of parts) {
    // isAddress also checks the capital letters, so one mistyped character in a copied address is caught here.
    if (!isAddress(part) || !part.startsWith('0x') || ZERO_ADDRESS.test(part)) return { ok: false, error: `This is not a wallet address: ${part.slice(0, 50)}` };
    const address = getAddress(part);
    if (payees.includes(address)) return { ok: false, error: `This wallet is listed twice: ${address}` };
    payees.push(address);
  }
  return { ok: true, payees };
}

/** Turn the form into a policy, or say what is wrong with each field. */
export function buildPolicy(form: PolicyForm, nowMs: number): BuiltPolicy {
  const errors: Partial<Record<PolicyField, string>> = {};
  if (!UUID.test(form.agentId.trim())) errors.agent = 'Choose an agent, or paste its full ID.';
  if (!isAddress(form.owner)) errors.owner = 'Connect your wallet first.';
  const tools = POLICY_TOOLS.map((t) => t.name).filter((n) => form.tools.includes(n));
  if (tools.length === 0 || tools.length !== new Set(form.tools).size) errors.tools = 'Choose at least one thing it may do.';
  if (!(EXPIRY_DAYS as readonly number[]).includes(form.days)) errors.days = 'Choose when it ends.';

  let payees: string[] = [];
  const raw = { perPayment: '0', perDay: '0', inTotal: '0' };
  if (paysAnyone(tools)) {
    const list = readPayees(form.payees);
    if (list.ok) payees = list.payees;
    else errors.payees = list.error;
    const read = (field: 'perPayment' | 'perDay' | 'inTotal'): bigint | null => {
      const v = parseUsdcInput(form[field]);
      if (v === null || v === BigInt(0)) {
        errors[field] = 'Write an amount of USDC above zero, for example 1 or 2.50.';
        return null;
      }
      raw[field] = v.toString();
      return v;
    };
    const one = read('perPayment');
    const day = read('perDay');
    const all = read('inTotal');
    if (one !== null && day !== null && day < one) errors.perDay = 'The daily limit is lower than the limit for one payment.';
    if (day !== null && all !== null && all < day) errors.inTotal = 'The total is lower than the daily limit.';
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    policy: {
      subject: form.agentId.trim().toLowerCase(),
      owner: getAddress(form.owner),
      actions: tools.reduce<string[]>((acts, t) => {
        const kind = kindOf(t);
        const act = kind === 'payment' ? 'spend' : kind === 'post' ? 'post' : `tool:${t}`;
        return acts.includes(act) ? acts : [...acts, act];
      }, []),
      payees,
      per_tx_raw: raw.perPayment,
      daily_raw: raw.perDay,
      total_raw: raw.inTotal,
      expires_at: Math.floor(nowMs / 1000) + form.days * 86_400,
      nonce: String(nowMs),
      authorized_impl_hashes: tools,
    },
  };
}

/** A policy that allows nothing. Signed over the one in force, it is how an owner takes everything back. */
export function stopPolicy(agentId: string, owner: string, nowMs: number): BuiltPolicy {
  const errors: Partial<Record<PolicyField, string>> = {};
  if (!UUID.test(agentId.trim())) errors.agent = 'Choose an agent, or paste its full ID.';
  if (!isAddress(owner)) errors.owner = 'Connect your wallet first.';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    policy: {
      subject: agentId.trim().toLowerCase(),
      owner: getAddress(owner),
      actions: [],
      payees: [],
      per_tx_raw: '0',
      daily_raw: '0',
      total_raw: '0',
      expires_at: Math.floor(nowMs / 1000) + 365 * 86_400,
      nonce: String(nowMs),
      authorized_impl_hashes: [],
    },
  };
}

/** Raw USDC units as a person writes them. Exact: no floating point. */
export function usdc(raw: string): string {
  const s = raw.padStart(7, '0');
  const cents = s.slice(-6).replace(/0+$/, '');
  return `${s.slice(0, -6)}${cents ? `.${cents.padEnd(2, '0')}` : ''} USDC`;
}

/** The policy in plain words, read from the object that gets signed and not from the form. */
export function describePolicy(p: OwnerPolicy): Array<{ label: string; value: string[] }> {
  if (p.actions.length === 0) return [{ label: 'May do', value: ['Nothing. Every request is refused.'] }];
  const pays = p.actions.includes('spend');
  return [
    { label: 'May do', value: p.authorized_impl_hashes.map((n) => POLICY_TOOLS.find((t) => t.name === n)?.label ?? n) },
    { label: 'May pay', value: pays ? p.payees : ['Nobody'] },
    ...(pays
      ? [
          { label: 'One payment', value: [`Up to ${usdc(p.per_tx_raw)}`] },
          { label: 'In a day', value: [`Up to ${usdc(p.daily_raw)}`] },
          { label: 'In total', value: [`Up to ${usdc(p.total_raw)}`] },
        ]
      : []),
    { label: 'Ends', value: [new Date(p.expires_at * 1000).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' })] },
  ];
}

// ── what the wallet signs ───────────────────────────────────────────────────────────────────────

const FIELDS = [
  { name: 'subject', type: 'string' },
  { name: 'owner', type: 'address' },
  { name: 'actions', type: 'string[]' },
  { name: 'payees', type: 'address[]' },
  { name: 'perTxRaw', type: 'uint256' },
  { name: 'dailyRaw', type: 'uint256' },
  { name: 'totalRaw', type: 'uint256' },
  { name: 'expiresAt', type: 'uint64' },
  { name: 'nonce', type: 'uint256' },
];

/** The typed data for a policy. Version 2 also covers the tools; the engine picks by whether any are named. */
export function policyTypedData(p: OwnerPolicy) {
  const v2 = p.authorized_impl_hashes.length > 0;
  return {
    domain: { name: 'HyperDAG Kernel Owner Policy', version: v2 ? '2' : '1', chainId: BASE_SEPOLIA_CHAIN_ID },
    types: { OwnerPolicy: v2 ? [...FIELDS, { name: 'authorizedImplHashes', type: 'string[]' }] : FIELDS },
    primaryType: 'OwnerPolicy' as const,
    message: {
      subject: p.subject,
      owner: p.owner,
      actions: p.actions,
      payees: p.payees,
      perTxRaw: p.per_tx_raw,
      dailyRaw: p.daily_raw,
      totalRaw: p.total_raw,
      expiresAt: p.expires_at,
      nonce: p.nonce,
      ...(v2 ? { authorizedImplHashes: p.authorized_impl_hashes } : {}),
    },
  };
}

/** The fingerprint of the signed terms. The engine sends its own back, and the two must match. */
export function policyHash(p: OwnerPolicy): string {
  const t = policyTypedData(p);
  return TypedDataEncoder.hash(t.domain, t.types, t.message);
}

/** Ask the owner's wallet to sign. Nothing is sent to the engine from here, and no transaction is made. */
export async function signPolicy(eth: Eip1193, policy: OwnerPolicy): Promise<string> {
  await ensureBaseSepolia(eth); // wallets refuse typed data that names a network they are not on
  const t = policyTypedData(policy);
  const typed = {
    ...t,
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
      ],
      ...t.types,
    },
  };
  return String(await eth.request({ method: 'eth_signTypedData_v4', params: [policy.owner, JSON.stringify(typed)] }));
}

// ── sending it ──────────────────────────────────────────────────────────────────────────────────

export type PolicyOutcome =
  | { state: 'recorded' }
  /** The engine answered no, so the policy in force has not changed. */
  | { state: 'refused'; message: string }
  /** No usable answer. The policy may or may not have been recorded, and saying either would be a guess. */
  | { state: 'unknown'; message: string };

const REFUSED: ReadonlyMap<string, string> = new Map([
  ['malformed_policy', 'The gate could not read this policy.'],
  ['policy_already_expired', 'The end date has already passed.'],
  ['agent_not_bound_to_key', 'That key belongs to a different agent.'],
  ['owner_none', 'Nobody is on record as answering for this agent, so nobody can set its policy yet. Claim the agent first.'],
  ['signer_not_owner', 'This wallet is not the one on record for this agent. Switch your wallet to the owner’s and sign again.'],
  ['bad_signature', 'The signature did not match this policy. Sign again.'],
  ['nonce_not_higher', 'A newer policy is already in force. Sign again to replace it.'],
  ['owner_not_checked', 'The gate could not read who owns this agent. Try again in a minute.'],
  ['signature_not_checked', 'The gate could not check the signature. Try again in a minute.'],
]);
const UNKNOWN = 'No clear answer came back, so this policy may or may not be in force. Signing again is safe: a newer policy replaces an older one.';

/**
 * Send the signed policy. Only a 201 that names the same agent and the same fingerprint counts as recorded:
 * anything else is a refusal the engine stated, or unknown.
 */
export async function sendPolicy(engine: string, apiKey: string, policy: OwnerPolicy, signature: string): Promise<PolicyOutcome> {
  let status: number;
  let body: { ok?: unknown; error?: unknown; subject?: unknown; policy_hash?: unknown } | null;
  try {
    const { authorized_impl_hashes: tools, ...rest } = policy;
    const res = await engineFetch(`${engine}/api/v1/kernel/policy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify({ policy: tools.length > 0 ? policy : rest, signature }),
    });
    status = res.status;
    body = await res.json().catch(() => null);
  } catch {
    return { state: 'unknown', message: UNKNOWN };
  }
  if (status === 201 && body?.ok === true && body.subject === policy.subject && body.policy_hash === policyHash(policy)) return { state: 'recorded' };
  const known = typeof body?.error === 'string' ? REFUSED.get(body.error) : undefined;
  if (status >= 400 && known) return { state: 'refused', message: known };
  if (status === 401 || status === 403) return { state: 'refused', message: 'The gate did not accept that key.' };
  if (status === 429) return { state: 'refused', message: 'Too many requests. Try again in a minute.' };
  if (status === 400) return { state: 'refused', message: 'The gate could not read this request.' };
  return { state: 'unknown', message: UNKNOWN };
}
