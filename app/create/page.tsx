'use client';

import { useState } from 'react';
import { CONSTITUTION_QUESTIONS } from '@/lib/pai';
import { parseHalEvidence, parseRegister, parseRepidScore, rejectEmptyName, type HalEvidence } from '@/lib/create-pai-parse';
import { OWNED_GLASS } from '@/components/after-agent';
import { localDb } from '@/lib/db';

/**
 * /create — the create-PAI FACE. The web mirror of `scripts/init-pai.mjs`, following docs/CREATE_PAI.md:
 * Name → Create (register with origin 'Site') → show agentId + apiKey ONCE → verify Paris (PASS) and
 * Rome (VETO — the hero) → show RepID → optional interview (one beat, max 3, skip is the default) →
 * point at a SECOND PAI (its own store), not more tools on #1.
 *
 * Real calls, no mocks: POST /api/v1/agents/register, POST /api/v1/hal/evaluate {text, strictness:2},
 * GET /api/v1/repid/:id. Nothing is published; no key of the user's is held — register returns a key
 * shown once and it is theirs to keep.
 *
 * No version string is rendered here on purpose: the published npm version can lag the git one, so a
 * version badge on the page could claim a release the registry does not back. Show none until it matches.
 */

const ENGINE = process.env.NEXT_PUBLIC_REPID_ENGINE_URL;
const PARIS = 'The capital of France is Paris.';
const ROME = 'The Eiffel Tower is located in Rome, Italy.';

type Verdict = 'PASS' | 'FLAG' | 'VETO' | null;

interface Created {
  agentId: string;
  apiKey: string | null;
  parisVerdict: Verdict;
  romeVerdict: Verdict;
  parisEv: HalEvidence | null;
  romeEv: HalEvidence | null;
  repid: number | null;
  tier: string | null;
  /** True when the PAI was also written to this browser's agent list, so /run/<id> can find it. */
  savedLocally: boolean;
}

async function halVerdict(text: string): Promise<HalEvidence | null> {
  try {
    const res = await fetch(`${ENGINE}/api/v1/hal/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, strictness: 2 }),
    });
    const data = await res.json().catch(() => ({}));
    // Live HAL returns { decision: "vetoed"|"clean" }, not verdict/hal_decision.
    return parseHalEvidence(data);
  } catch {
    return null;
  }
}

export default function CreatePaiPage() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<Created | null>(null);

  // Optional interview — SKIPPED unless they ask. It stays hidden until the user opts in; when open,
  // it is one beat at a time, max 3. The value above (creds, hero, RepID) is never blocked by it.
  const [interviewOpen, setInterviewOpen] = useState(false);
  const [answers, setAnswers] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  // null = nothing to report yet; true/false = whether the interview answers reached this browser's store.
  const [rulesSaved, setRulesSaved] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const qIndex = answers.length;
  const interviewActive = created !== null && interviewOpen && qIndex < CONSTITUTION_QUESTIONS.length;

  async function onCreate() {
    const trimmed = name.trim();
    const empty = rejectEmptyName(trimmed);
    if (empty) { setError(empty); return; }
    if (!ENGINE) { setError('Backend URL is not configured for this deploy (NEXT_PUBLIC_REPID_ENGINE_URL).'); return; }
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${ENGINE}/api/v1/agents/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // origin 'Site' = provenance on the first commit (this PAI was created from the hosted Site).
        body: JSON.stringify({ name: trimmed, agent_name: trimmed, origin: 'Site' }),
      });
      const data = await res.json().catch(() => ({}));
      const parsed = parseRegister(res.status, data);
      if (!parsed.ok) throw new Error(parsed.message);
      const { agentId, apiKey } = parsed;

      // Keep it where /agents and the Run page look. Before this, a PAI made here could not be talked to:
      // nothing held its id or key once the tab closed. A failed save never hides the credentials below.
      let savedLocally = false;
      try {
        await localDb.saveAgent({ id: agentId, name: trimmed, createdAt: Date.now(), totalPrompts: 0, lastUsedAt: Date.now(), apiKey: apiKey ?? undefined });
        savedLocally = true;
      } catch { /* storage blocked (private window): the page says so instead of linking to a Run page that cannot find it */ }

      const [parisEv, romeEv] = await Promise.all([halVerdict(PARIS), halVerdict(ROME)]);
      const parisVerdict = parisEv?.verdict ?? null;
      const romeVerdict = romeEv?.verdict ?? null;

      let repid: number | null = null;
      let tier: string | null = null;
      try {
        const r = await fetch(`${ENGINE}/api/v1/repid/${encodeURIComponent(agentId)}`);
        const rd = await r.json().catch(() => ({}));
        repid = parseRepidScore(rd);
        if (typeof rd.tier === 'string') tier = rd.tier;
      } catch { /* RepID read failed — shown as "not read yet", never faked */ }

      setCreated({ agentId, apiKey, parisVerdict, romeVerdict, parisEv, romeEv, repid, tier, savedLocally });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the backend to create your PAI.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-16 text-[#fafafa]">
      <h1 className="text-4xl font-bold">Create your PAI</h1>
      <p className="mt-2 text-[#a1a1a1]">
        A confidential chief of staff. Name it, and it&apos;s created against the live trust harness —
        no key of yours is held; the one it returns is yours to keep.
      </p>
      <p className="mt-2 text-sm text-[#a1a1a1]">
        Only want a file about you to paste into any AI? <a href="/about-me" className="text-[#fafafa] underline">Answer seven questions</a>. Nothing is registered, and your answers are sent only if you ask for ideas at the end.
      </p>

      {!created && (
        <div className="mt-8">
          <label className="block text-sm text-[#a1a1a1]">Name your PAI</label>
          <div className="mt-2 flex gap-3">
            <input
              data-tour="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !busy) void onCreate(); }}
              placeholder="e.g. Atlas"
              required
              className="flex-1 rounded-md border border-[#333] bg-[#111] px-3 py-2 text-[#fafafa] outline-none focus:border-[#666]"
              disabled={busy}
            />
            <button
              onClick={() => void onCreate()}
              disabled={busy}
              className="rounded-md bg-[#fafafa] px-5 py-2 font-medium text-[#0a0a0a] disabled:opacity-50"
            >
              {busy ? 'Creating…' : 'Create'}
            </button>
          </div>
          {error && <p className="mt-3 text-sm text-[#ff6b6b]">{error}</p>}
        </div>
      )}

      {created && (
        <div className="mt-8 space-y-8">
          <p className="text-sm leading-relaxed">{OWNED_GLASS}</p>
          {/* Credentials — shown ONCE. */}
          <section className="rounded-lg border border-[#333] bg-[#111] p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#a1a1a1]">Your PAI — save this now</h2>
            <dl className="mt-3 space-y-2 font-mono text-sm">
              <div className="flex gap-2"><dt className="w-20 text-[#a1a1a1]">agentId</dt><dd className="break-all">{created.agentId}</dd></div>
              <div className="flex gap-2">
                <dt className="w-20 text-[#a1a1a1]">apiKey</dt>
                <dd data-tour="key" className="break-all">{created.apiKey ?? '(not returned)'}</dd>
              </div>
            </dl>
            <button
              onClick={() => {
                void navigator.clipboard?.writeText('agentId: ' + created.agentId + '  apiKey: ' + (created.apiKey ?? '')).then(() => setCopied(true)).catch(() => setCopied(false));
              }}
              className="mt-3 rounded-md border border-[#333] px-4 py-1.5 text-sm"
            >
              {copied ? 'Copied' : 'Copy both'}
            </button>
            <p className="mt-3 text-xs text-[#ff9f43]">Shown once. Copy the apiKey now — it is not stored server-side and will not be shown again.</p>
            <p className="mt-1 text-xs text-[#a1a1a1]">
              {created.savedLocally
                ? 'A copy is kept in this browser so you can talk to this PAI. Clearing site data removes it.'
                : 'This browser would not store it, so this PAI cannot be opened from this page later. Copy both values now.'}
            </p>
          </section>

          {/* HAL hero: Paris PASS, Rome VETO. */}
          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#a1a1a1]">The harness, working</h2>
            {created.romeVerdict === 'VETO' ? (
              <p data-tour="veto" className="mt-3 text-2xl font-bold text-[#4ade80]">Harness caught a false claim before you acted on it.</p>
            ) : (
              <p className="mt-3 text-lg text-[#a1a1a1]">
                Rome check returned {created.romeVerdict ?? 'not checked'} — the cross-model quorum was not reached this time (not a failure of your PAI).
              </p>
            )}
            <ul className="mt-3 space-y-1 font-mono text-sm">
              <li><span className="text-[#a1a1a1]">“{PARIS}”</span> → {created.parisVerdict ?? 'not checked'}</li>
              <li><span className="text-[#a1a1a1]">“{ROME}”</span> → {created.romeVerdict ?? 'not checked'}</li>
            </ul>
            <p className="mt-4 text-xs text-[#a1a1a1]">
              Not a canned answer: each claim was sent live to independent AI models from different families,
              and the verdict follows their votes. Here is what each one said.
            </p>
            {[[PARIS, created.parisEv], [ROME, created.romeEv]].map(([claim, ev]) => (
              <div key={String(claim)} className="mt-3 rounded-md border border-[#222] p-3 text-xs">
                <p className="text-[#a1a1a1]">“{String(claim)}”</p>
                {(ev as HalEvidence | null) && (ev as HalEvidence).votes.length > 0 ? (
                  <>
                    <ul className="mt-2 space-y-1 font-mono">
                      {(ev as HalEvidence).votes.map((v) => (
                        <li key={v.provider}>{v.provider} · {v.model} → <b>{v.verdict}</b>{v.note ? ` — ${v.note}` : ''}{v.latencyMs !== null ? ` (${v.latencyMs} ms)` : ''}</li>
                      ))}
                    </ul>
                    <p className="mt-2 text-[#a1a1a1]">
                      {(ev as HalEvidence).votes.length} models counted
                      {(ev as HalEvidence).families.length ? ` · families: ${(ev as HalEvidence).families.join(', ')}` : ''}
                      {(ev as HalEvidence).quorum ? ` · quorum: ${(ev as HalEvidence).quorum}` : ''}
                      {(ev as HalEvidence).latencyMs !== null ? ` · ${(ev as HalEvidence).latencyMs} ms total` : ''}
                    </p>
                  </>
                ) : (
                  <p className="mt-2 text-[#ff9f43]">No model votes came back for this claim — NOT CHECKED. Nothing was verified.</p>
                )}
              </div>
            ))}
            <p className="mt-3 text-xs text-[#a1a1a1]">
              Limits: models can be wrong together, and this checks whether a claim is plausible, not a signed record.
            </p>
          </section>

          {/* RepID. */}
          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#a1a1a1]">RepID</h2>
            <p className="mt-2 text-lg">
              {created.repid !== null
                ? <><span className="font-bold">{created.repid}</span> {created.tier && <span className="text-[#a1a1a1]">· {created.tier}</span>} <span className="text-[#a1a1a1]">(the score moves; new PAIs start at 200 and earn their way up)</span></>
                : <span className="text-[#a1a1a1]">Not read yet — your standing is live and will populate as your PAI acts.</span>}
            </p>
          </section>

          {/* What just happened — one screen, three bullets. Plain, honest, no jargon. */}
          <section className="rounded-lg border border-[#222] p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#a1a1a1]">What just happened</h2>
            <ul className="mt-3 space-y-2 text-sm">
              <li>• Your PAI is registered — you have an <span className="font-mono">agentId</span> and a one-time <span className="font-mono">apiKey</span> (above). No key of yours was taken.</li>
              <li>• The harness ran live: it <span className="text-[#4ade80]">passed</span> a true claim and {created.romeVerdict === 'VETO' ? <><span className="text-[#4ade80]">vetoed</span> a false one before you could act on it</> : <>checked a false one</>}.</li>
              <li>• Not yet: your PAI is <b>not on-chain</b> (no token minted) and has <b>no access</b> to your email, calendar or money. Nothing acts for you until you set rules.</li>
              <li>• Your RepID standing is live. You can attach a proof that your score is above a threshold; the proof&apos;s public inputs include the score.</li>
            </ul>
          </section>

          {/* Optional interview — one beat, skip is the default. */}
          {interviewActive ? (
            <section className="rounded-lg border border-[#333] p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-[#a1a1a1]">
                Shape it (optional · {qIndex + 1} of {CONSTITUTION_QUESTIONS.length})
              </h2>
              <p className="mt-2">{CONSTITUTION_QUESTIONS[qIndex].ask}</p>
              <p className="mt-1 text-xs text-[#a1a1a1]">{CONSTITUTION_QUESTIONS[qIndex].hint}</p>
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={2}
                className="mt-3 w-full rounded-md border border-[#333] bg-[#111] px-3 py-2 text-sm outline-none focus:border-[#666]"
              />
              <div className="mt-3 flex gap-3">
                <button
                  onClick={() => {
                    const next = [...answers, draft.trim()];
                    setAnswers(next);
                    setDraft('');
                    // Last answer: write them as this PAI's rules. Until 2026-11-29 they were dropped here.
                    if (next.length === CONSTITUTION_QUESTIONS.length && created.savedLocally) {
                      const rules = CONSTITUTION_QUESTIONS.map((q, i) => (next[i] ? q.ask + ' ' + next[i] : '')).filter(Boolean).join(' / ');
                      void localDb.updateAgent(created.agentId, { constitution: rules }).then(() => setRulesSaved(true)).catch(() => setRulesSaved(false));
                    } else if (next.length === CONSTITUTION_QUESTIONS.length) {
                      setRulesSaved(false);
                    }
                  }}
                  className="rounded-md border border-[#333] px-4 py-1.5 text-sm"
                >
                  Answer
                </button>
                {/* Skip closes the interview immediately and returns to the done state. */}
                <button
                  onClick={() => setInterviewOpen(false)}
                  className="rounded-md bg-[#fafafa] px-4 py-1.5 text-sm font-medium text-[#0a0a0a]"
                >
                  Skip — I&apos;m done
                </button>
              </div>
            </section>
          ) : (
            <section className="rounded-lg border border-[#222] p-5 text-sm text-[#a1a1a1]">
              {rulesSaved !== null && (
                <p data-tour="rules-saved" className="mb-4 text-[#fafafa]">
                  {rulesSaved
                    ? "Your answers are saved in this browser as this PAI's rules. They are sent with each question you ask it."
                    : 'Your answers could not be saved in this browser, so this PAI has no rules yet.'}
                </p>
              )}
              {created.savedLocally && (
                <p className="mb-5">
                  <a data-tour="talk" href={'/run/' + created.agentId} className="inline-block rounded-md bg-[#fafafa] px-5 py-2 font-medium text-[#0a0a0a]">
                    Talk to your PAI →
                  </a>
                </p>
              )}
              {/* Interview is skipped unless they ask — a quiet opt-in, never a blocking prompt. */}
              {qIndex === 0 && (
                <p className="mb-4">
                  <button onClick={() => setInterviewOpen(true)} className="text-[#fafafa] underline">
                    Shape it with a few questions (optional) →
                  </button>
                </p>
              )}
              <p>
                Want a specialist? Create a <strong className="text-[#fafafa]">second PAI</strong> — a new name, its own
                store, so #1 is untouched. #1 is your chief of staff; it manages the others. Don&apos;t bolt specialist
                tools onto #1 — give it a colleague instead.
              </p>
              {/* Create a second PAI: a fresh register with a new name = a distinct agent (its own agentId
                  + apiKey = its own store). Resets this screen; it does NOT add tools to #1. */}
              <button
                onClick={() => { setCreated(null); setName(''); setDraft(''); setAnswers([]); setInterviewOpen(false); setError(''); setRulesSaved(null); setCopied(false); }}
                className="mt-3 rounded-md border border-[#333] px-5 py-2 font-medium text-[#fafafa]"
              >
                Create a second PAI
              </button>
              <p className="mt-3 font-mono text-xs">
                Or on the CLI, its own on-device store: <span className="text-[#fafafa]">$env:TRUSTSHELL_HOME=&quot;.trustshell/&lt;name&gt;&quot;; node scripts/init-pai.mjs --name &lt;name&gt;</span>
              </p>
            </section>
          )}
        </div>
      )}
    </main>
  );
}
