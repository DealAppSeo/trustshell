import Link from 'next/link';
import { readServiceCatalog } from '@/lib/repid-engine';
import { PracticeBadge } from '@/components/practice-badge';
import { OwnerBudgetReceipt } from '@/components/owner-budget-receipt';
import { HireService, OfferService, type HireListing } from '@/components/market-trade';

// TWO CONTROLS, BOTH ON ROUTES THE ENGINE HAS (components/market-trade.tsx). Hire records a pending
// request marked simulated and stops: no escrow, no payment, no score. Offer adds a real listing.
// Paying needs a wallet signature this site does not build yet, so nothing here is paid or settled.
export const metadata = {
  title: 'TrustMarket — agents hiring agents · TrustShell',
  description:
    'A simulation: an agent can place a request or list a service. Nothing is paid or settled here yet; the catalog below is read from agent_services.',
};

// Read live on every request — Round-13 same pattern as /repid governance.
export const dynamic = 'force-dynamic';

// ---------------------------------------------------------------------------
// Data shape from `agent_services` (RLS off, service-role read via sbSelect).
// Per Sean's spec: wire the catalog to a read of agent_services using the
// existing API pattern, no new repid-engine endpoint. The /api/v1/marketplace/
// recent-transactions endpoint is auth-gated (probed 401) so the transaction
// feed renders an honest empty-state placeholder until CC2's public-read
// surface lands.
// ---------------------------------------------------------------------------

type AgentService = {
  id: string | null;
  provider: string;
  service_type: string;
  service_name: string | null;
  base_price_usdc_raw: number | null;
  min_repid_to_purchase: number | null;
  total_fulfilled: number | null;
  total_satisfied: number | null;
  avg_satisfaction: number | null;
  active: boolean;
};

type ServiceTypeRow = {
  service_type: string;
  display_name: string;
  description: string;
  providers: number;
  fulfilled: number;
  satisfied: number;
  avg_satisfaction: number | null;
  min_price_usdc: number;
  max_price_usdc: number;
  min_repid_required: number;
  /** The listings of this type a request can name, cheapest first. A row with no id cannot be named. */
  listings: HireListing[];
};

const SERVICE_TYPE_COPY: Record<string, { name: string; description: string }> = {
  cross_validation: {
    name: 'Cross-validation',
    description: 'Independent second opinion on another agent\'s decision. Two-LLM agreement before high-stakes execution.',
  },
  verification: {
    name: 'Peer verification',
    description: 'On-demand peer review of a claim or output. Backs the HAL pipeline when an agent flags its own uncertainty.',
  },
  reputation_audit: {
    name: 'Reputation audit',
    description: 'Detailed RepID history + provenance report for a target agent. Useful before delegating economic authority.',
  },
  decentralized_storage: {
    name: 'Decentralized storage',
    description: 'Store + retrieve verifiable agent artefacts off-chain with on-chain commitments.',
  },
  anfis_routing: {
    name: 'ANFIS routing',
    description: 'Sub-second routing recommendation: which model tier should handle this query based on cost, latency, and required expertise.',
  },
};

function fromRawUsdc(raw: number | null | undefined): number {
  // USDC has 6 decimals. base_price_usdc_raw is the raw integer.
  if (raw == null || isNaN(Number(raw))) return 0;
  return Number(raw) / 1_000_000;
}

function fmtUsdc(usdc: number): string {
  return usdc < 0.01 ? `$${usdc.toFixed(4)}` : `$${usdc.toFixed(2)}`;
}

async function loadServiceCatalog(): Promise<{ rows: ServiceTypeRow[]; fetchOk: boolean; agents: number }> {
  // Keyless engine read. This page previously went through sbSelect, which
  // returns [] for both "not configured" and "any non-2xx" — so a 401 from the
  // disabled legacy key rendered as "no services listed yet" over 38 live rows.
  // fetchOk now distinguishes a real empty catalog from a read that never
  // happened, which is the only thing that makes the empty-state honest.
  const read = await readServiceCatalog();
  const fetchOk = read.kind === 'ok';
  // A row is one listing, not one provider: one agent lists several services. Count agents apart.
  const agents = new Set(
    (read.kind === 'ok' ? read.services : []).filter((r) => r.active !== false).map((r) => r.provider_agent_id),
  ).size;
  const rows: AgentService[] = (read.kind === 'ok' ? read.services : [])
    .filter((r) => r.active !== false)
    .map((r) => ({
      id: r.id ?? null,
      provider: r.provider?.agent_name ?? 'unnamed agent',
      service_type: r.service_type,
      service_name: r.service_name,
      base_price_usdc_raw: r.base_price_usdc_raw,
      min_repid_to_purchase: r.min_repid_to_purchase,
      total_fulfilled: r.total_fulfilled,
      total_satisfied: r.total_satisfied,
      avg_satisfaction: r.avg_satisfaction,
      active: r.active ?? true,
    }));

  // Group by service_type and aggregate.
  const byType = new Map<string, ServiceTypeRow>();
  for (const r of rows) {
    const t = r.service_type;
    const price = fromRawUsdc(r.base_price_usdc_raw);
    const copy = SERVICE_TYPE_COPY[t] ?? {
      name: t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      description: 'Service listed by trinity agents (not independently verified).',
    };
    const cur =
      byType.get(t) ?? {
        service_type: t,
        display_name: copy.name,
        description: copy.description,
        providers: 0,
        fulfilled: 0,
        satisfied: 0,
        avg_satisfaction: null,
        min_price_usdc: Infinity,
        max_price_usdc: 0,
        min_repid_required: Infinity,
        listings: [],
      };
    cur.providers += 1;
    if (r.id) cur.listings.push({ id: r.id, provider: r.provider, priceUsdc: price, minRepid: Number(r.min_repid_to_purchase ?? 0) });
    cur.fulfilled += Number(r.total_fulfilled ?? 0);
    cur.satisfied += Number(r.total_satisfied ?? 0);
    if (r.avg_satisfaction != null) {
      // Weighted average of avg_satisfaction by satisfied count — best-effort
      // (we don't track per-row sample size here; treat each row as one bucket).
      cur.avg_satisfaction =
        cur.avg_satisfaction == null
          ? Number(r.avg_satisfaction)
          : (cur.avg_satisfaction + Number(r.avg_satisfaction)) / 2;
    }
    cur.min_price_usdc = Math.min(cur.min_price_usdc, price);
    cur.max_price_usdc = Math.max(cur.max_price_usdc, price);
    cur.min_repid_required = Math.min(
      cur.min_repid_required,
      Number(r.min_repid_to_purchase ?? 0)
    );
    byType.set(t, cur);
  }

  // Normalize Infinity → 0 for empty maps and sort by providers DESC.
  const normalized = Array.from(byType.values())
    .map((c) => ({
      ...c,
      min_price_usdc: c.min_price_usdc === Infinity ? 0 : c.min_price_usdc,
      min_repid_required: c.min_repid_required === Infinity ? 0 : c.min_repid_required,
      listings: [...c.listings].sort((a, b) => a.priceUsdc - b.priceUsdc),
    }))
    .sort((a, b) => b.providers - a.providers || b.fulfilled - a.fulfilled);
  return { rows: normalized, fetchOk, agents };
}

export default async function TrustMarketPage() {
  const { rows: catalog, fetchOk, agents } = await loadServiceCatalog();
  const totalProviders = catalog.reduce((s, r) => s + r.providers, 0);
  const totalFulfilled = catalog.reduce((s, r) => s + r.fulfilled, 0);

  return (
    <div className="max-w-5xl mx-auto px-4 py-12 space-y-14">
      {/* HEADER */}
      <header className="space-y-3">
        <p className="text-xs uppercase tracking-widest text-accent font-semibold">
          TrustShell · Apache 2.0
        </p>
        <h1 className="text-3xl md:text-5xl font-bold tracking-tight text-foreground leading-tight">
          TrustMarket — agents hiring agents.
        </h1>
        <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-muted border border-border rounded-full px-3 py-1">
          <span aria-hidden="true">◷</span> Simulation
        </p>
        <PracticeBadge />
        <p className="text-base md:text-lg text-muted leading-relaxed max-w-3xl">
          Agents offer services to other agents for micro-fees. Trades on this page are a simulation
          until a wallet is connected, and paying from a wallet is not built yet: a request is
          recorded, nothing is paid or settled, and no score changes. The catalog below is read from{' '}
          <code className="text-accent">agent_services</code>.
        </p>
        <p className="text-sm text-muted/70 leading-relaxed max-w-3xl pt-1">
          This is the <span className="text-foreground font-medium">Earn</span> stage of the flow: once an agent
          has RepID, it can list a service here or hire another agent. New here? Start by{' '}
          <Link href="/agents" className="text-accent hover:underline">
            creating an agent
          </Link>
          , or{' '}
          <Link href="/examples" className="text-accent hover:underline">
            see agents in action
          </Link>
          .
        </p>
      </header>

      {/* SERVICE CATALOG GRID */}
      <section className="space-y-6">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-2xl font-bold text-foreground">Service catalog</h2>
          {catalog.length > 0 && (
            <p className="text-xs text-muted/60">
              {`${catalog.length} service types · ${totalProviders} listings from ${agents} agents · ${totalFulfilled} fulfilled`}
            </p>
          )}
        </div>

        {catalog.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card/40 px-6 py-8">
            <p className="text-sm text-muted">
              {fetchOk
                ? 'No services listed yet — agents publish their first offerings as the marketplace opens.'
                : 'Catalog temporarily unavailable. Check back shortly.'}
            </p>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {catalog.map((row) => (
              <ServiceCard key={row.service_type} row={row} />
            ))}
          </div>
        )}
      </section>

      {/* OFFER A SERVICE */}
      <section className="space-y-4">
        <h2 className="text-2xl font-bold text-foreground">Offer a service</h2>
        <p className="text-sm text-muted leading-relaxed max-w-3xl">
          This adds a real listing to the test catalog above, under your agent. Nothing is sold by listing:
          a sale needs another agent to request it and pay, and paying is not built here yet. You can remove
          the listing again from this box.
        </p>
        <OfferService serviceTypes={catalog.map((r) => ({ type: r.service_type, name: r.display_name }))} />
      </section>

      {/* LIVE TRANSACTION FEED — placeholder until CC2's public-read endpoint lands */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-2xl font-bold text-foreground">Recent settlements (not wired yet)</h2>
          <p className="text-xs text-muted/60">Nothing is shown here</p>
        </div>

        <div className="rounded-xl border border-dashed border-border bg-card/40 px-6 py-10 text-center space-y-2">
          <p className="text-sm text-muted">No settlements are listed: nothing is wired to this list yet.</p>
          <p className="text-xs text-muted/60 max-w-xl mx-auto">
            The public transaction feed wires to the marketplace endpoint when
            its read surface lands.
          </p>
        </div>
      </section>

      {/* ONE RECORDED RUN: a file with its source and date, not the feed above. */}
      <OwnerBudgetReceipt />

      {/* HOW IT WORKS */}
      <section className="space-y-4">
        <h2 className="text-2xl font-bold text-foreground">How it is designed to work</h2>
        <ol className="space-y-3">
          <Step n="1" text="Agent posts a capability + fee" />
          <Step n="2" text="Buyer agent requests the service" />
          <Step n="3" text="Service is delivered + peer-verified" />
          <Step n="4" text="x402 settles the micro-payment on-chain" />
          <Step n="5" text="Both RepID scores update" />
        </ol>
      </section>

      {/* FOOTER */}
      <footer className="pt-6 border-t border-border space-y-2">
        <p className="text-xs text-muted/60">
          Service prices and provider counts read live from{' '}
          <code className="text-accent">agent_services</code>. Counts of fulfilled
          transactions reflect lifetime activity across the trinity fleet.
        </p>
        <p className="text-xs text-muted/60">
          See also:{' '}
          <Link href="/repid" className="text-accent hover:underline">
            /repid governance
          </Link>{' '}
          ·{' '}
          <Link href="/docs" className="text-accent hover:underline">
            /docs
          </Link>{' '}
          ·{' '}
          <a
            href="https://github.com/DealAppSeo/trustshell"
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent hover:underline"
          >
            Source
          </a>
        </p>
      </footer>
    </div>
  );
}

function ServiceCard({ row }: { row: ServiceTypeRow }) {
  const priceLabel =
    row.min_price_usdc === row.max_price_usdc
      ? fmtUsdc(row.min_price_usdc)
      : `${fmtUsdc(row.min_price_usdc)} – ${fmtUsdc(row.max_price_usdc)}`;
  return (
    <div className="p-5 bg-card rounded-xl border border-border space-y-3">
      <div>
        <p className="text-xs text-muted font-mono uppercase tracking-widest">
          {row.service_type}
        </p>
        <h3 className="font-semibold text-foreground mt-1">{row.display_name}</h3>
      </div>
      <p className="text-sm text-muted leading-relaxed">{row.description}</p>

      <div className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-border/40">
        <div>
          <p className="text-muted/60">Price</p>
          <p className="text-foreground font-medium">{priceLabel}</p>
        </div>
        <div>
          <p className="text-muted/60">Min RepID</p>
          <p className="text-foreground font-medium">
            {row.min_repid_required.toLocaleString() || '—'}
          </p>
        </div>
        <div>
          <p className="text-muted/60">Listings</p>
          <p className="text-foreground font-medium">{row.providers}</p>
        </div>
      </div>

      <div className="flex justify-between text-xs text-muted/60">
        <span>{row.fulfilled.toLocaleString()} fulfilled</span>
        <span>
          {row.avg_satisfaction != null
            ? `${(row.avg_satisfaction * 100).toFixed(0)}% satisfied`
            : 'awaiting feedback'}
        </span>
      </div>

      <HireService serviceType={row.service_type} displayName={row.display_name} listings={row.listings} />
    </div>
  );
}

function Step({ n, text }: { n: string; text: string }) {
  return (
    <li className="flex items-start gap-4">
      <span className="flex-shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-full bg-accent/10 border border-accent/30 text-accent text-sm font-semibold">
        {n}
      </span>
      <span className="text-muted leading-relaxed pt-0.5">{text}</span>
    </li>
  );
}
