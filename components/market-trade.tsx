'use client';

// The two controls on /market. Both call routes repid-engine has (lib/repid-engine.ts, "Marketplace").
//
// HIRE creates a pending request and stops: nothing is escrowed or paid, and the request is marked
// simulated so it can never move a score. OFFER adds a real listing to the engine's catalog, which is
// why it says so and why the listing can be removed from the same place.
//
// Neither needs a wallet. Both need an agent made in this browser, because the engine identifies the
// caller by that agent's own key.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { localDb, type Agent } from '@/lib/db';
import { listService, removeListing, requestService } from '@/lib/repid-engine';

export type HireListing = { id: string; provider: string; priceUsdc: number; minRepid: number };

const fmtUsdc = (u: number) => (u < 0.01 ? `$${u.toFixed(4)}` : `$${u.toFixed(2)}`);
const input = 'w-full bg-background border border-border rounded p-2 text-sm text-foreground';
const button = 'px-4 py-2 bg-accent/10 hover:bg-accent/20 border border-accent/30 text-accent text-sm font-semibold rounded transition-colors disabled:opacity-50';

/** Agents in this browser that hold a key. `null` until the browser's store has been read. */
function useKeyedAgents(): Agent[] | null {
  const [agents, setAgents] = useState<Agent[] | null>(null);
  useEffect(() => {
    localDb.getAgents().then((all) => setAgents(all.filter((a) => a.apiKey)));
  }, []);
  return agents;
}

function AgentPicker({ agents, value, onChange, label }: { agents: Agent[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <label className="block text-xs text-muted space-y-1">
      <span>{label}</span>
      <select className={input} value={value} onChange={(e) => onChange(e.target.value)}>
        {agents.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
}

const NeedAgent = () => (
  <p className="text-xs text-muted">
    You need an agent made in this browser first.{' '}
    <Link href="/agents" className="text-accent hover:underline">
      Create an agent
    </Link>
    .
  </p>
);

export function HireService({ serviceType, displayName, listings }: { serviceType: string; displayName: string; listings: HireListing[] }) {
  const agents = useKeyedAgents();
  const [open, setOpen] = useState(false);
  const [buyer, setBuyer] = useState('');
  const [listingId, setListingId] = useState(listings[0]?.id ?? '');
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: string; status: string } | null>(null);
  const [error, setError] = useState('');

  if (listings.length === 0) return <p className="text-xs text-muted/60 text-center">No listing can be requested yet.</p>;
  if (!open) {
    return (
      <button type="button" className={`${button} w-full`} onClick={() => setOpen(true)}>
        Hire (simulation)
      </button>
    );
  }

  const agent = agents?.find((a) => a.id === buyer) ?? agents?.[0];
  const submit = async () => {
    if (!agent?.apiKey || !listingId) return;
    setBusy(true);
    setError('');
    const res = await requestService({ serviceId: listingId, serviceType, buyerAgentId: agent.id, apiKey: agent.apiKey, request: request.trim() });
    setBusy(false);
    if (res.ok) setDone(res.data);
    else setError(res.error);
  };

  return (
    <div className="space-y-3 pt-2 border-t border-border/40" data-hire={serviceType}>
      <p className="text-xs text-muted">Simulation. This records a request and stops. Nothing is paid and no score changes.</p>
      {done ? (
        <p className="text-xs text-foreground" role="status">
          Request recorded. Contract <code className="text-accent break-all">{done.id}</code>, status {done.status}. Not paid, not delivered.
        </p>
      ) : agents === null ? null : agents.length === 0 ? (
        <NeedAgent />
      ) : (
        <>
          <AgentPicker agents={agents} value={agent?.id ?? ''} onChange={setBuyer} label="Your agent (the buyer)" />
          <label className="block text-xs text-muted space-y-1">
            <span>Seller</span>
            <select className={input} value={listingId} onChange={(e) => setListingId(e.target.value)}>
              {listings.map((l) => (
                <option key={l.id} value={l.id}>
                  {`${l.provider} · ${fmtUsdc(l.priceUsdc)} · needs RepID ${l.minRepid}`}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-muted space-y-1">
            <span>{`What you want from ${displayName}`}</span>
            <textarea className={input} rows={2} value={request} onChange={(e) => setRequest(e.target.value)} placeholder="One sentence is enough" />
          </label>
          {error && (
            <p className="text-xs text-red-500" role="alert">
              Not recorded: {error}
            </p>
          )}
          <button type="button" className={button} disabled={busy || request.trim().length < 8} onClick={submit}>
            {busy ? 'Sending…' : 'Send the simulated request'}
          </button>
        </>
      )}
    </div>
  );
}

export function OfferService({ serviceTypes }: { serviceTypes: { type: string; name: string }[] }) {
  const agents = useKeyedAgents();
  const [seller, setSeller] = useState('');
  const [type, setType] = useState(serviceTypes[0]?.type ?? '');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('0.05');
  const [busy, setBusy] = useState(false);
  const [listed, setListed] = useState<{ id: string; name: string; apiKey: string } | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  if (agents === null) return null;
  if (serviceTypes.length === 0) return <p className="text-sm text-muted">The catalog could not be read, so there is no service type to list under.</p>;
  if (agents.length === 0) return <NeedAgent />;

  const agent = agents.find((a) => a.id === seller) ?? agents[0]!;
  const priceUsdc = Number(price);
  const valid = name.trim().length >= 3 && Number.isFinite(priceUsdc) && priceUsdc > 0;

  const submit = async () => {
    if (!agent.apiKey || !valid) return;
    setBusy(true);
    setError('');
    setNote('');
    const res = await listService({ providerAgentId: agent.id, apiKey: agent.apiKey, serviceType: type, serviceName: name.trim(), priceUsdc });
    setBusy(false);
    if (res.ok) setListed({ id: res.data.id, name: name.trim(), apiKey: agent.apiKey });
    else setError(res.error);
  };
  const remove = async () => {
    if (!listed) return;
    setBusy(true);
    const res = await removeListing(listed.id, listed.apiKey);
    setBusy(false);
    if (res.ok) {
      setListed(null);
      setNote('Listing removed.');
    } else setError(res.error);
  };

  return (
    <div className="rounded-xl border border-border bg-card p-5 space-y-3 max-w-xl" data-offer-service>
      {listed ? (
        <>
          <p className="text-sm text-foreground" role="status">
            Listed: {listed.name}. Listing <code className="text-accent break-all">{listed.id}</code>. It shows in the catalog the next time this page loads.
          </p>
          <button type="button" className={button} disabled={busy} onClick={remove}>
            Remove this listing
          </button>
        </>
      ) : (
        <>
          <AgentPicker agents={agents} value={agent.id} onChange={setSeller} label="Your agent (the seller)" />
          <label className="block text-xs text-muted space-y-1">
            <span>Service type</span>
            <select className={input} value={type} onChange={(e) => setType(e.target.value)}>
              {serviceTypes.map((t) => (
                <option key={t.type} value={t.type}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-muted space-y-1">
            <span>What you call it</span>
            <input className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </label>
          <label className="block text-xs text-muted space-y-1">
            <span>Price in test USDC</span>
            <input className={input} type="number" min="0.0001" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
          <button type="button" className={button} disabled={busy || !valid} onClick={submit}>
            {busy ? 'Sending…' : 'List this service'}
          </button>
          {note && (
            <p className="text-xs text-muted" role="status">
              {note}
            </p>
          )}
        </>
      )}
      {error && (
        <p className="text-xs text-red-500" role="alert">
          Not done: {error}
        </p>
      )}
    </div>
  );
}
