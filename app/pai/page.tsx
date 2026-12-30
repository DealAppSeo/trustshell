'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { composeHistory, composeRunPrompt } from '@/lib/agent-rules';
import { localDb, Agent } from '@/lib/db';
import { forgetChat, loadChat, saveChat, type ChatTurn } from '@/lib/pai-chat';
import { RememberChat } from '@/components/pai/remember-chat';
import { tokenHeader, fetchGateStatus } from '@/lib/agent-gate';
import {
  CONSTITUTION_QUESTIONS,
  composeConstitution,
  profileRules,
  relevantKernelRead,
  type ConstitutionAnswers,
  type KernelRead,
} from '@/lib/pai';
import { founderMode, FOUNDER_EVENT_LABEL, type FounderEventKind } from '@/lib/founder-mode';
import { FounderPanel } from '@/components/founder-panel';
import { TrustBadge } from '@/components/trust-state';
import { engineFetch } from '@/lib/repid-engine';
import { JourneySteps } from '@/components/journey-steps';
import { CrisisPause } from '@/components/pai/crisis-pause';
import { isCrisis } from '@/lib/onboarding';
import { loadProfile } from '@/lib/pai-profile';

/**
 * The PAI: one conversation in front of the trust kernel.
 *
 * Everything below the chrome is machinery that already exists and is already live —
 * `POST /api/v1/agents/register` (the same call `/agents` makes), `POST /api/v1/llm/complete`
 * on the free tier-0 pool, and `POST /api/v1/agents/:id/score-event` for HAL scoring and the
 * RepID delta. Nothing here is a mock, and nothing here is a second copy of Passport,
 * Authority, Grants or Activity — it links to them when they are what you actually asked
 * about.
 *
 * Honest about failure: a run that could not be scored says so on the message. It never
 * renders a "Δ 0.00" it did not measure — that exact fake-zero is a bug this codebase has
 * already shipped once (see the note in `/run/[agentId]`).
 */

const PAI_AGENT_KEY = 'trustshell_pai_agent_id';
const ENGINE = process.env.NEXT_PUBLIC_REPID_ENGINE_URL;

type Phase = 'loading' | 'interview' | 'registering' | 'ready';

interface Msg {
  id: string;
  role: 'pai' | 'you';
  text: string;
  /** Set on a PAI answer that went through scoring. */
  repidDelta?: number;
  halDecision?: string | null;
  /** Set when scoring genuinely could not run — shown, never silently swallowed. */
  scoreError?: string | null;
  /** A kernel page worth opening for what was just discussed. */
  kernelRead?: KernelRead | null;
  /** Part of the conversation itself, so it can be remembered. Welcome lines and the interview are not. */
  turn?: true;
}

let msgSeq = 0;
const mkMsg = (role: Msg['role'], text: string, extra: Partial<Msg> = {}): Msg => ({
  id: `m${++msgSeq}`,
  role,
  text,
  ...extra,
});

const turnsOf = (list: Msg[]): ChatTurn[] =>
  list.filter((m) => m.turn).map((m) => ({ role: m.role, text: m.text, ...(m.halDecision ? { hal: m.halDecision } : {}), ...(m.scoreError ? { unscored: m.scoreError } : {}) }));

export default function PaiPage() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  /** What the person calls their agent. Optional: left empty, it stays "My PAI". */
  const [paiName, setPaiName] = useState('');
  const [agent, setAgent] = useState<Agent | null>(null);
  const [answers, setAnswers] = useState<ConstitutionAnswers>({});
  const [qIndex, setQIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState('');
  /*
    Claiming is offered only AFTER the agent has answered something. Asking for
    a wallet from someone who has not yet found out whether they want the thing
    is the friction this flow exists to defer.
  */
  const [hasRun, setHasRun] = useState(false);
  const [founderOn, setFounderOn] = useState(false);
  // The Founder Mode button is for the person building this, not for visitors. It is drawn only
  // when this browser already has the mode on, or the address carries ?founder. This hides a
  // control; it is not access control: the mode only tags notes kept in this browser.
  const [founderShown, setFounderShown] = useState(false);
  const [runsLeft, setRunsLeft] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Follow the conversation once the person has said something. Not on open: the opening messages
  // would scroll the header and the "where you are" bar off a phone screen before anyone reads them.
  useEffect(() => {
    if (!msgs.some((m) => m.role === 'you')) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    bottomRef.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
  }, [msgs]);

  // Boot: resume an existing PAI, or open the interview.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const on = await founderMode.isOn();
      if (!cancelled) {
        setFounderOn(on);
        setFounderShown(on || new URLSearchParams(window.location.search).has('founder'));
      }

      fetchGateStatus()
        .then((s) => {
          if (!cancelled && s?.enabled) setRunsLeft(s.remaining);
        })
        .catch(() => {});

      // One PAI, not two: the one made on /my-pai is used here too. `?mine` asks for it by name;
      // without it, an agent already built on this page still wins.
      const mine = loadProfile(localStorage);
      const wantMine = new URLSearchParams(window.location.search).has('mine');
      const savedId = (wantMine && mine?.agentId) || localStorage.getItem(PAI_AGENT_KEY) || mine?.agentId;
      const found = savedId
        ? (await localDb.getAgents()).find((a) => a.id === savedId) ?? null
        : null;
      const isMine = !!found && found.id === mine?.agentId;
      const existing = isMine
        ? { ...found, name: mine.paiName || found.name, constitution: profileRules(mine) }
        : found;

      if (cancelled) return;

      if (existing) {
        setAgent(existing);
        setPhase('ready');
        setMsgs([
          mkMsg(
            'pai',
            isMine
              ? `I'm ${existing.name}. I work from the rules you set and the lessons you approved. What you type here, with those rules, is sent to TrustShell's engine and an outside AI model.`
              : `Welcome back. I'm ${existing.name}, working under the constitution you wrote. Ask me something, or ask me what I can back.`,
          ),
        ]);
      } else {
        setPhase('interview');
        setMsgs([
          mkMsg(
            'pai',
            "I'm your agent. Before I do anything on your behalf, you write the rules I work under — three questions, then we're done. You can change any of it later.",
          ),
          mkMsg('pai', CONSTITUTION_QUESTIONS[0].ask),
        ]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // --- remembered chat: kept in this browser only (lib/pai-chat.ts), and only when ticked ---
  const [remember, setRemember] = useState(false);
  const [rememberFailed, setRememberFailed] = useState(false);
  const agentId = agent?.id ?? '';
  const addTurn = (m: Msg) => setMsgs((all) => [...all, { ...m, turn: true }]);
  // Bring it back once the PAI is known, below its welcome line.
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      const kept = agentId ? loadChat(localStorage, agentId) : null;
      if (cancelled || !kept) return;
      setMsgs((all) => [...all, ...kept.map((t) => mkMsg(t.role, t.text, { turn: true, halDecision: t.hal ?? null, scoreError: t.unscored ?? null }))]);
      setRemember(true);
    });
    return () => { cancelled = true; };
  }, [agentId]);
  useEffect(() => {
    if (!remember || !agentId) return;
    const ok = saveChat(localStorage, agentId, turnsOf(msgs));
    void Promise.resolve().then(() => setRememberFailed(!ok));
  }, [msgs, remember, agentId]);
  const changeRemember = (on: boolean) => {
    const ok = on ? saveChat(localStorage, agentId, turnsOf(msgs)) : forgetChat(localStorage);
    setRememberFailed(!ok);
    if (ok) setRemember(on);
  };

  const toggleFounder = async () => {
    const next = !founderOn;
    await founderMode.set(next);
    setFounderOn(next);
  };

  const fileFounderNote = async (kind: FounderEventKind) => {
    const note = input.trim();
    if (!note) {
      setError('Type the note in the box first, then file it.');
      return;
    }
    const ev = await founderMode.record({
      kind,
      surface: '/pai',
      note,
      agentId: agent?.id,
    });
    setInput('');
    setError('');
    setMsgs((m) => [
      ...m,
      mkMsg(
        'pai',
        ev
          ? `Filed as ${FOUNDER_EVENT_LABEL[kind]} — founder signal, kept out of end-user telemetry. Stored on this device only; there is no durable backend for founder events yet.`
          : 'Founder Mode is off, so nothing was filed.',
      ),
    ]);
  };

  // --- interview -----------------------------------------------------------

  const submitInterview = async (text: string) => {
    const q = CONSTITUTION_QUESTIONS[qIndex];
    const nextAnswers = { ...answers, [q.id]: text };
    setAnswers(nextAnswers);
    setMsgs((m) => [...m, mkMsg('you', text)]);

    const next = qIndex + 1;
    if (next < CONSTITUTION_QUESTIONS.length) {
      setQIndex(next);
      setMsgs((m) => [...m, mkMsg('pai', CONSTITUTION_QUESTIONS[next].ask)]);
      return;
    }

    // Last answer in — register a real agent with the composed constitution.
    setPhase('registering');
    setMsgs((m) => [
      ...m,
      mkMsg('pai', "That's my constitution. Registering me against the live backend now…"),
    ]);

    // The name shown here is the person's own words. The registered name is a slug of it plus a
    // suffix, because agent names are unique on the backend and two people may both pick "Ada".
    const label = paiName.trim().slice(0, 40) || 'My PAI';
    const slug = paiName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'my-pai';

    try {
      const res = await engineFetch(`${ENGINE}/api/v1/agents/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${slug}-${crypto.randomUUID().slice(0, 8)}`,
          description: 'Personal agent created through the PAI conversation.',
          constitution_text: composeConstitution(nextAnswers),
          // Provenance on the first commit: this PAI is created from the hosted Site.
          origin: 'Site',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.agent_id) {
        throw new Error('register failed'); // the catch below says it plainly; this text is never shown
      }

      const created: Agent = {
        id: data.agent_id,
        name: label,
        description: 'Personal agent created through the PAI conversation.',
        constitution: composeConstitution(nextAnswers),
        createdAt: Date.now(),
        totalPrompts: 0,
        lastUsedAt: Date.now(),
        // Returned once by the backend; without it score events can't authenticate.
        apiKey: typeof data.api_key === 'string' ? data.api_key : undefined,
      };
      await localDb.saveAgent(created);
      localStorage.setItem(PAI_AGENT_KEY, created.id);
      setAgent(created);
      setPhase('ready');
      setMsgs((m) => [
        ...m,
        mkMsg(
          'pai',
          `Done — I am registered now, with an ID and a Passport you can read. That is a record, not an on-chain identity, and not yet ownership: claiming me is what makes me yours. I hold no keys of yours: I run on the free shared pool, and anything beyond that needs a grant you issue explicitly. Ask me anything.`,
          { kernelRead: relevantKernelRead('passport') },
        ),
      ]);
    } catch {
      setPhase('interview');
      // Not the raw error (DESIGN_PRINCIPLES rule 9). Whether the engine kept a half-made agent is not
      // known here, so the sentence says only what is certain: nothing was saved in this browser.
      setError('Your PAI was not saved: the engine did not confirm it was registered. Check your connection, then send your last answer again.');
    }
  };

  // --- chat ----------------------------------------------------------------

  const sendChat = async (text: string) => {
    addTurn(mkMsg('you', text));
    setBusy(true);
    setError('');

    try {
      // Tier-0 only, and NO `user_paid_keys` — the PAI never receives your provider keys.
      const res = await engineFetch(`${ENGINE}/api/v1/llm/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...tokenHeader() },
        // Its rules go with every message, as on /run (lib/agent-rules.ts). Until 2026-10-07 this
        // sent the text alone, while the welcome line said it was "working under the constitution
        // you wrote".
        // Earlier turns go too (bounded, lib/agent-rules.ts composeHistory); until 2026-12-02 each
        // message was sent alone, so it could not answer a follow-up.
        body: JSON.stringify({
          prompt: composeRunPrompt(agent?.constitution, text, null, msgs.map(({ role, text: t }) => ({ role, text: t }))),
          tier_preference: 'tier0_first',
        }),
      });
      const data = await res.json();

      const remaining = res.headers.get('x-taste-remaining');
      if (remaining !== null) setRunsLeft(Number(remaining));

      if (!res.ok) {
        setError(
          data.error === 'daily_cap'
            ? data.message || "That's today's free runs used — it resets tomorrow."
            : 'Your PAI could not answer that just now: the engine did not run it. Try again in a minute.',
        );
        setBusy(false);
        return;
      }

      // Score it for real. A failure here is reported, never rendered as a zero delta.
      let repidDelta: number | undefined;
      let halDecision: string | null = null;
      let scoreError: string | null = null;

      if (!agent?.apiKey) {
        scoreError =
          'this agent has no stored API key, so the run could not be scored (start a new PAI to fix)';
      } else {
        try {
          const scoreRes = await engineFetch(`${ENGINE}/api/v1/agents/${agent.id}/score-event`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${agent.apiKey}`,
            },
            body: JSON.stringify({
              llm_provider: data.provider ?? 'unknown',
              llm_model: data.model ?? null,
              certainty: 0.85,
              decision_text: data.answer,
              outcome: 'success',
              task_domain: 'general',
              // The checker gets the earlier turns too. Until 2026-12-02 it got the new question
              // alone, so a right answer whose only source was the conversation was vetoed.
              prompt: [composeHistory(msgs.map(({ role, text: t }) => ({ role, text: t }))), text].filter(Boolean).join('\n\n'),
            }),
          });
          const scoreData = await scoreRes.json();
          if (scoreRes.ok) {
            if (typeof scoreData.delta === 'number') repidDelta = scoreData.delta;
            halDecision = scoreData.hal_decision ?? null;
          } else if (scoreRes.status === 403 && scoreData.error === 'Constitutional block') {
            halDecision = 'vetoed';
          } else {
            scoreError = 'the scoring service refused it, so this run was NOT scored';
          }
        } catch {
          scoreError = 'scoring was unreachable — this run was NOT scored';
        }
      }

      addTurn(
        mkMsg('pai', data.answer, {
          repidDelta,
          halDecision,
          scoreError,
          kernelRead: relevantKernelRead(text),
        }),
      );

      if (agent) {
        setHasRun(true);
        await localDb.updateAgent(agent.id, {
          totalPrompts: agent.totalPrompts + 1,
          lastUsedAt: Date.now(),
        });
      }
    } catch {
      setError('Backend unavailable. Try again in a moment.');
    }
    setBusy(false);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    // Before anything is sent, as on /my-pai.
    if (isCrisis(text)) { setPaused(true); return; }
    setInput('');
    if (phase === 'interview') void submitInterview(text);
    else if (phase === 'ready') void sendChat(text);
  };

  // --- render --------------------------------------------------------------

  if (paused) return <CrisisPause onBack={() => setPaused(false)} />;

  if (phase === 'loading') {
    // Fills the screen below the nav (h-14) so the footer starts below the fold in this state and in the loaded one;
    // a short placeholder left the footer mid-screen and it jumped down when the page arrived (CLS 0.93 at 375 px).
    // mx-auto max-w-3xl px-4 too: React reuses this div for the loaded page, so a full-width placeholder became a
    // centred 768 px column on arrival and the whole box counted as shifted (CLS 0.19 at 1280 px).
    return <div className="mx-auto min-h-[calc(100svh-3.5rem)] max-w-3xl px-4 pt-20 text-center text-[#94a3b8]">Waking your agent…</div>;
  }

  const q = phase === 'interview' ? CONSTITUTION_QUESTIONS[qIndex] : null;

  return (
    <div className="mx-auto flex min-h-[calc(100svh-3.5rem)] max-w-3xl flex-col gap-4 px-4 py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            {agent ? agent.name : 'Build your agent in three questions'}
          </h1>
          {/*
            The keyless promise, stated once and only once. Repeating a guarantee reads as
            reassurance rather than fact — and this one is structural, not aspirational: this
            module never imports the vault, so there is no code path by which the agent could
            receive a provider key.
          */}
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-[#a8b3c2]">
            Agents don&apos;t hold your keys. They only act inside grants you can revoke.
          </p>
        </div>

        {founderShown && <button
          type="button"
          onClick={toggleFounder}
          aria-pressed={founderOn}
          className={`shrink-0 min-h-11 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
            founderOn
              ? 'border-amber-500/60 bg-amber-600/15 text-amber-400'
              : 'border-[#1e293b] text-[#94a3b8] hover:text-white'
          }`}
        >
          Founder Mode {founderOn ? 'ON' : 'off'}
        </button>}
      </header>

      {/* The same "where you are" bar as /bind (2026-10-16): the PAI is step 1 of the agent path. */}
      <JourneySteps current="create" compact />

      {/*
        The banner stays above the fold because it changes what every subsequent action MEANS —
        you need to know your clicks are being tagged before you make them. The panel itself
        goes below the conversation: it is a control and reference surface, and on a phone,
        putting it here pushed the chat past fourteen role-pack cards. The answer is the
        primary object on this screen; the tools are not.
      */}
      {founderOn && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-600/5 px-4 py-3 text-xs leading-relaxed text-amber-200/80">
          Founder Mode is on. Everything you file is tagged <strong>actor=founder</strong> and
          stays out of end-user telemetry — so testing your own product never gets counted as
          adoption of it. It grants no keys and bypasses nothing: every gate that fails closed
          still fails closed. Stored on this device only; the durable event contract is still
          being specified.
        </p>
      )}

      <div className="space-y-4 rounded-xl border border-[#1e293b] bg-[#0f172a] p-5">
        {msgs.map((m) => (
          <div key={m.id} className={m.role === 'you' ? 'text-right' : ''}>
            <div
              className={`inline-block max-w-[90%] whitespace-pre-wrap rounded-xl px-4 py-3 text-sm leading-relaxed ${
                m.role === 'you'
                  ? 'bg-[#1e293b] text-[#e2e8f0]'
                  : 'bg-[#0a0f1a] text-white'
              }`}
            >
              {m.text}
            </div>

            {/*
              Two different axes, deliberately not merged into one indicator: the badge says
              whether this answer was scored AT ALL, and the HAL word says what the scoring
              found. Collapsing them is how "we did not look" becomes "it passed" — the exact
              two-outcome failure the three-state discipline exists to prevent.
            */}
            {m.role === 'pai' && (m.scoreError || typeof m.repidDelta === 'number' || m.halDecision) && (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {m.scoreError ? (
                  <TrustBadge state="NOT_CHECKED" detail={m.scoreError} />
                ) : (
                  <TrustBadge
                    state={m.halDecision === 'vetoed' ? 'FAILED' : 'MEASURED'}
                    detail={
                      m.halDecision === 'vetoed'
                        ? 'HAL vetoed this answer — it was not allowed to stand'
                        : m.halDecision === 'flagged'
                          ? 'HAL flagged something worth checking'
                          : 'HAL found nothing to flag'
                    }
                  />
                )}

                {typeof m.repidDelta === 'number' && (
                  <span className="font-mono text-[11px] tabular-nums text-[#8b97a8]">
                    RepID{' '}
                    <span className={m.repidDelta >= 0 ? 'text-[#5eead4]' : 'text-[#fda4af]'}>
                      {m.repidDelta > 0 ? '+' : ''}
                      {m.repidDelta.toFixed(2)}
                    </span>
                  </span>
                )}
              </div>
            )}

            {m.kernelRead && (
              <Link
                href={m.kernelRead.href}
                className="mt-2 flex items-start gap-3 rounded-lg border border-[#1e293b] bg-[#0a0f1a] px-4 py-3 text-left text-xs transition-colors hover:border-amber-600/50"
              >
                <span className="font-semibold text-amber-500">{m.kernelRead.label} →</span>
                <span className="text-[#94a3b8]">{m.kernelRead.answers}</span>
              </Link>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {error && (
        <p className="rounded-lg border border-red-900 bg-red-900/20 px-4 py-3 text-sm text-red-400">
          {error}
        </p>
      )}

      <form onSubmit={onSubmit} className="space-y-2">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            phase === 'interview' ? 'Your answer…' : busy ? 'Thinking…' : 'Ask your agent…'
          }
          rows={3}
          className="w-full resize-none rounded-xl border border-[#334155] bg-[#0a0f1a] p-4 text-white"
        />
        {q && <p className="text-xs text-[#94a3b8]">{q.hint}</p>}
        {(phase === 'interview' || phase === 'registering') && (
          <label className="block text-xs text-[#94a3b8]">
            Name your agent (optional)
            <input
              value={paiName}
              onChange={(e) => setPaiName(e.target.value)}
              maxLength={40}
              placeholder="My PAI"
              className="mt-1 block w-full rounded-xl border border-[#334155] bg-[#0a0f1a] px-4 min-h-11 text-base text-white"
            />
          </label>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {founderOn &&
              (Object.keys(FOUNDER_EVENT_LABEL) as FounderEventKind[]).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => void fileFounderNote(kind)}
                  className="rounded-lg border border-amber-600/40 px-3 py-1.5 text-xs font-medium text-amber-400/90 hover:bg-amber-600/10"
                >
                  {FOUNDER_EVENT_LABEL[kind]}
                </button>
              ))}
          </div>

          <button
            type="submit"
            disabled={busy || phase === 'registering'}
            className="rounded-xl bg-amber-600 min-h-11 px-6 py-2.5 text-sm font-bold text-black hover:bg-amber-500 disabled:opacity-50"
          >
            {phase === 'registering' ? 'Registering…' : busy ? 'Running…' : 'Send'}
          </button>
        </div>
      </form>

      {agent && phase === 'ready' && <RememberChat on={remember} failed={rememberFailed} onChange={changeRemember} />}
      <p className="text-xs text-[#94a3b8]" data-testid="what-is-kept">
        {agent
          ? "Sending passes your message, the recent chat and your PAI's rules to our engine and to outside AI models that answer and check it. Our engine keeps the score, not the chat. Those companies can keep their own copy."
          : 'Nothing you type is sent until your last answer. Then our engine keeps the name and the three answers as this agent\'s rules.'}{' '}
        <a className="underline" href="/privacy.html#chat">What is sent and kept</a>
      </p>

      <p className="text-xs text-[#94a3b8]">
        Runs on the free shared pool{runsLeft !== null ? ` · ${runsLeft} left today` : ''}.
      </p>

      {/*
        The one place the flow asks for anything. It appears only once the agent
        has actually answered something, because until then there is nothing to
        own — and it states the cost honestly rather than selling the step.
      */}
      {agent && hasRun && (
        <Link
          href="/bind"
          className="group flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 rounded-xl border border-[#1e293b] bg-[#0f172a] px-5 py-4 transition-colors hover:border-amber-600/50"
        >
          <span className="space-y-1">
            <span className="block text-sm font-semibold text-white">
              Make {agent.name} yours
            </span>
            <span className="block max-w-prose text-xs leading-relaxed text-[#94a3b8]">
              Right now this agent lives in this browser. Signing once with a wallet records
              that it is yours — checkable by anyone, revocable by you. No email, no name, no
              transaction.
            </span>
          </span>
          <span className="shrink-0 text-sm font-semibold text-amber-500 transition-colors group-hover:text-amber-400">
            Claim it →
          </span>
        </Link>
      )}

      {founderOn && (
        <FounderPanel onFiled={(msg) => setMsgs((m) => [...m, mkMsg('pai', msg)])} />
      )}
    </div>
  );
}
