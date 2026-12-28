'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FIELD } from '@/components/onboarding-bar';
import { useWallet } from '@/components/bind/use-wallet';
import type { Eip1193 } from '@/lib/agent-spend-client';
import {
  EXPIRY_DAYS,
  POLICY_TOOLS,
  buildPolicy,
  describePolicy,
  paysAnyone,
  sendPolicy,
  signPolicy,
  stopPolicy,
  type BuiltPolicy,
  type OwnerPolicy,
  type PolicyField,
  type PolicyOutcome,
  type ToolKind,
} from '@/lib/agent-policy';
import { localDb, type Agent } from '@/lib/db';
import { fetchAgentOwner, isDeclined, type AgentOwner } from '@/lib/human-bind';
import { REPID_ENGINE_URL } from '@/lib/repid-engine';

const OTHER = 'other';
const GROUPS: ReadonlyArray<{ kind: ToolKind; title: string }> = [
  { kind: 'look-up', title: 'Look things up' },
  { kind: 'own work', title: 'Keep its own work' },
  { kind: 'post', title: 'Write posts' },
  { kind: 'payment', title: 'Pay' },
];

/**
 * Fill in, read back, sign. What is read back comes from the object that gets signed, so the screen and the
 * signature cannot say different things. Changing the agent or the wallet throws the read-back away.
 *
 * A pasted key lives in this component's memory and goes to the engine in one header. It is never stored.
 */
export function PolicyForm() {
  const wallet = useWallet();
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [picked, setPicked] = useState('');
  const [otherId, setOtherId] = useState('');
  const [otherKey, setOtherKey] = useState('');
  const [tools, setTools] = useState<string[]>([]);
  const [payees, setPayees] = useState('');
  const [perPayment, setPerPayment] = useState('');
  const [perDay, setPerDay] = useState('');
  const [inTotal, setInTotal] = useState('');
  const [days, setDays] = useState<number>(30);
  const [errors, setErrors] = useState<Partial<Record<PolicyField | 'key', string>>>({});
  const [review, setReview] = useState<OwnerPolicy | null>(null);
  const [phase, setPhase] = useState<'idle' | 'signing' | 'sending'>('idle');
  const [note, setNote] = useState('');
  const [outcome, setOutcome] = useState<PolicyOutcome | null>(null);
  const [owner, setOwner] = useState<{ id: string; found: AgentOwner | null } | null>(null);

  useEffect(() => {
    localDb.getAgents().then((all) => setAgents(all.filter((a) => a.apiKey)), () => setAgents([]));
  }, []);

  const choice = picked || agents?.[0]?.id || OTHER;
  const local = choice === OTHER ? undefined : agents?.find((a) => a.id === choice);
  const agentId = (local?.id ?? otherId).trim().toLowerCase();
  const apiKey = (local?.apiKey ?? otherKey).trim();

  useEffect(() => {
    if (!/^[0-9a-f-]{36}$/.test(agentId)) return;
    let ignore = false;
    fetchAgentOwner(agentId).then((found) => {
      if (!ignore) setOwner({ id: agentId, found });
    });
    return () => {
      ignore = true;
    };
  }, [agentId]);

  const boundTo = owner?.id === agentId && owner.found?.owned ? owner.found.owner?.wallet : undefined;
  const wrongWallet = !!boundTo && !!wallet.address && boundTo.toLowerCase() !== wallet.address.toLowerCase();
  const reading = review && review.subject === agentId && review.owner.toLowerCase() === wallet.address?.toLowerCase() ? review : null;
  const busy = phase !== 'idle';
  const pays = paysAnyone(tools);

  const show = (built: BuiltPolicy) => {
    setNote('');
    setOutcome(null);
    const found: typeof errors = built.ok ? {} : { ...built.errors };
    if (!apiKey) found.key = 'This agent needs its key.';
    setErrors(found);
    setReview(built.ok && apiKey ? built.policy : null);
  };

  const sign = async () => {
    const eth = (window as unknown as { ethereum?: Eip1193 }).ethereum;
    if (!reading || !eth || busy) return;
    setNote('');
    setPhase('signing');
    let signature: string;
    try {
      signature = await signPolicy(eth, reading);
    } catch (e) {
      setNote(isDeclined(e) ? 'You declined in your wallet. Nothing was signed.' : 'Your wallet did not sign. Check that it is on Base Sepolia, the test network, and try again.');
      setPhase('idle');
      return;
    }
    setPhase('sending');
    setOutcome(await sendPolicy(REPID_ENGINE_URL, apiKey, reading, signature));
    setPhase('idle');
  };

  if (!REPID_ENGINE_URL) return <p className="mt-8 text-muted">The backend URL is not set for this deploy, so nothing can be signed here.</p>;

  if (reading) {
    const stops = reading.actions.length === 0;
    return (
      <section className="ts-card mt-8" aria-labelledby="read-back">
        <h2 id="read-back" className="text-[28px]">{stops ? 'Stop this agent' : 'This is what you sign'}</h2>
        <p className="mt-2 break-all text-muted">For {local ? `${local.name}, ` : ''}{reading.subject}</p>
        <dl className="mt-5 space-y-4">
          {describePolicy(reading).map((row) => (
            <div key={row.label}>
              <dt className="font-semibold">{row.label}</dt>
              {row.value.map((v) => <dd key={v} className="break-all text-muted">{v}</dd>)}
            </div>
          ))}
        </dl>
        {outcome?.state === 'recorded' ? (
          <p role="status" className="mt-6 text-(--state-measured)">
            {stops ? 'Recorded. The gate now refuses everything from this agent.' : 'Recorded. The gate now holds this agent to these limits.'} To change that, sign again.
          </p>
        ) : (
          <>
            {outcome && (
              <p role="alert" className={`mt-6 ${outcome.state === 'refused' ? 'text-(--state-failed)' : 'text-(--state-not-checked)'}`}>
                {outcome.state === 'refused' ? 'Not recorded. ' : 'Not checked. '}{outcome.message}
              </p>
            )}
            {note && <p role="alert" className="mt-6 text-(--state-failed)">{note}</p>}
          </>
        )}
        <div className="mt-6 flex flex-wrap gap-3">
          {!outcome && (
            <button type="button" className="ts-btn" onClick={sign} disabled={busy}>
              {phase === 'signing' ? 'Waiting for your wallet…' : phase === 'sending' ? 'Sending it to the gate…' : 'Sign with my wallet'}
            </button>
          )}
          <button type="button" className="ts-btn-quiet" onClick={() => { setReview(null); setOutcome(null); setNote(''); }} disabled={busy}>
            {outcome ? 'Back to the form' : 'Change something'}
          </button>
        </div>
      </section>
    );
  }

  const say = (field: PolicyField | 'key') => errors[field] && <p id={`${field}-error`} role="alert" className="mt-2 text-(--state-failed)">{errors[field]}</p>;
  const amount = (field: 'perPayment' | 'perDay' | 'inTotal', label: string, value: string, set: (v: string) => void) => (
    <div>
      <label htmlFor={field} className="mb-1 block font-semibold">{label}</label>
      <input id={field} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} className={FIELD} aria-invalid={!!errors[field]} aria-describedby={errors[field] ? `${field}-error` : undefined} />
      {say(field)}
    </div>
  );

  return (
    <form className="mt-8 space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); show(buildPolicy({ agentId, owner: wallet.address ?? '', tools, payees, perPayment, perDay, inTotal, days }, Date.now())); }}>
      <section className="ts-card" aria-labelledby="step-agent">
        <h2 id="step-agent" className="text-[28px]">1. Your agent</h2>
        <label htmlFor="agent" className="mt-4 mb-1 block font-semibold">Which agent</label>
        <select id="agent" value={choice} onChange={(e) => { setPicked(e.target.value); setOtherKey(''); }} className={FIELD}>
          {(agents ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          <option value={OTHER}>An agent made somewhere else</option>
        </select>
        {choice === OTHER && (
          <div className="mt-4 space-y-4">
            <div>
              <label htmlFor="agent-id" className="mb-1 block font-semibold">Its ID</label>
              <input id="agent-id" value={otherId} onChange={(e) => { setOtherId(e.target.value); setOtherKey(''); }} autoComplete="off" spellCheck={false} className={FIELD} />
            </div>
            <div>
              <label htmlFor="agent-key" className="mb-1 block font-semibold">A key the engine accepts for it</label>
              <input id="agent-key" type="password" value={otherKey} onChange={(e) => setOtherKey(e.target.value)} autoComplete="off" className={FIELD} />
              <p className="mt-2 text-sm text-muted">Sent to the TrustShell engine with your policy. It is not saved in this browser.</p>
            </div>
          </div>
        )}
        {say('agent')}
        {say('key')}
      </section>

      <section className="ts-card" aria-labelledby="step-wallet">
        <h2 id="step-wallet" className="text-[28px]">2. Your wallet</h2>
        {!wallet.available ? (
          <p className="mt-4 text-muted">There is no wallet in this browser. Install one, for example MetaMask, and come back.</p>
        ) : wallet.address ? (
          <p className="mt-4 break-all text-muted">Connected: {wallet.address}</p>
        ) : (
          <button type="button" className="ts-btn mt-4" onClick={wallet.connect} disabled={wallet.connecting}>{wallet.connecting ? 'Connecting…' : 'Connect wallet'}</button>
        )}
        {wallet.error && <p role="alert" className="mt-2 text-(--state-failed)">{wallet.error}</p>}
        {wrongWallet && <p role="alert" className="mt-2 break-all text-(--state-failed)">This agent belongs to {boundTo}. Switch your wallet to that one. A policy signed by any other is refused.</p>}
        {wallet.address && owner?.id === agentId && owner.found?.owned === false && (
          <p className="mt-2 text-muted">Nobody has claimed this agent. The gate accepts only the wallet it has on record for it. If that is not yours, <Link href="/bind" className="ts-link">claim the agent</Link> first.</p>
        )}
        {say('owner')}
      </section>

      <fieldset className="ts-card">
        <legend className="sr-only">What it may do</legend>
        <h2 className="text-[28px]">3. What it may do</h2>
        <p className="mt-2 text-muted">Anything you leave out is refused.</p>
        {GROUPS.map((g) => (
          <div key={g.kind} className="mt-5">
            <h3 className="text-xl">{g.title}</h3>
            {POLICY_TOOLS.filter((t) => t.kind === g.kind).map((t) => (
              <label key={t.name} className="flex min-h-11 items-center gap-3">
                <input type="checkbox" className="size-5" checked={tools.includes(t.name)} onChange={(e) => setTools(e.target.checked ? [...tools, t.name] : tools.filter((n) => n !== t.name))} />
                <span>{t.label}</span>
              </label>
            ))}
          </div>
        ))}
        {say('tools')}
      </fieldset>

      {pays && (
        <section className="ts-card space-y-4" aria-labelledby="step-pay">
          <h2 id="step-pay" className="text-[28px]">4. Who it may pay, and how much</h2>
          <div>
            <label htmlFor="payees" className="mb-1 block font-semibold">Wallets it may pay, one on each line</label>
            <textarea id="payees" rows={4} value={payees} onChange={(e) => setPayees(e.target.value)} spellCheck={false} className={FIELD} aria-invalid={!!errors.payees} aria-describedby={errors.payees ? 'payees-error' : undefined} />
            {say('payees')}
          </div>
          {amount('perPayment', 'Most for one payment, in USDC', perPayment, setPerPayment)}
          {amount('perDay', 'Most in one day, in USDC', perDay, setPerDay)}
          {amount('inTotal', 'Most in total, in USDC', inTotal, setInTotal)}
          <p className="text-sm text-muted">Signing a new policy starts the total again from zero.</p>
        </section>
      )}

      <section className="ts-card" aria-labelledby="step-end">
        <h2 id="step-end" className="text-[28px]">{pays ? '5' : '4'}. When it ends</h2>
        <label htmlFor="days" className="mt-4 mb-1 block font-semibold">Ends after</label>
        <select id="days" value={days} onChange={(e) => setDays(Number(e.target.value))} className={FIELD}>
          {EXPIRY_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}
        </select>
        {say('days')}
      </section>

      {Object.keys(errors).length > 0 && <p role="alert" className="text-(--state-failed)">Something above still needs fixing.</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="ts-btn" disabled={wrongWallet}>Read it back to me</button>
        <button type="button" className="ts-btn-quiet" disabled={wrongWallet} onClick={() => show(stopPolicy(agentId, wallet.address ?? '', Date.now()))}>Stop this agent</button>
      </div>
      <p className="text-sm text-muted">Neither button signs anything. You see the exact terms first.</p>
    </form>
  );
}
