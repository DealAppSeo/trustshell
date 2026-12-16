'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { BTN_MAIN, BTN_QUIET, FIELD, OnboardingBar } from '@/components/onboarding-bar';
import { CrisisPause } from '@/components/pai/crisis-pause';
import {
  ASK_A_FRIEND, aiPrompt, firstPost, nextStep, paidPath, planText, snagOf, stepFor, stepsLeft, strength, tinyHabit, workingStatement,
  type Answers, type StepId,
} from '@/lib/ikigai-path';
import { EMAIL_RE, REF_KEY, browserStore, countEvent, isCrisis, readRef, refRetry, refSink } from '@/lib/onboarding';
import { EMPTY_TALK, MAX_ANSWER, emptyProfile, loadProfile, saveProfile } from '@/lib/pai-profile';
import { REPID_ENGINE_URL } from '@/lib/repid-engine';
import { saveEmail } from '@/lib/signup';

const GROUP_URL = 'https://www.linkedin.com/groups/41401385/';
const START: Answers = { talk: { ...EMPTY_TALK }, paid: '', snag: '', show: '', anchor: '' };
const CARD = 'rounded-xl border border-slate-700 p-4';

/** The answer already held for a step, so Back shows it again. */
const held = (id: StepId, a: Answers): string =>
  id === 'gives' || id === 'who' ? a.talk[id] : id === 'asked' || id === 'thanked' ? a.talk.asked : id === 'follow' ? a.talk.followA : a[id];

function put(id: StepId, a: Answers, v: string): Answers {
  if (id === 'gives' || id === 'who') return { ...a, talk: { ...a.talk, [id]: v } };
  // A new answer here leaves the old follow-up and "has anyone paid" about something no longer said.
  if (id === 'asked' || id === 'thanked') return v === a.talk.asked ? a : { ...a, paid: '', talk: { ...a.talk, asked: v, followQ: '', followA: '' } };
  if (id === 'follow') return { ...a, talk: { ...a.talk, followQ: v ? stepFor('follow', a).text : '', followA: v } };
  // "I hate being seen" takes the camera off the list, so it cannot stay chosen.
  return { ...a, [id]: v, ...(id === 'snag' && v !== a.snag ? { show: '' } : {}) } as Answers;
}

/**
 * The front door: the first question is on the first screen. Everything runs in this browser
 * (lib/ikigai-path.ts). Only an email address is sent from here, and only when its button is
 * pressed. "Make my own AI helper" saves the answers here so /my-pai does not ask them again.
 */
export default function IkigaiPage() {
  const [a, setA] = useState<Answers>(START);
  const [trail, setTrail] = useState<StepId[]>(['gives']);
  const [done, setDone] = useState(false);
  const [draft, setDraft] = useState('');
  const [statement, setStatement] = useState('');
  const [paused, setPaused] = useState(false);
  const [copied, setCopied] = useState('');
  const [email, setEmail] = useState('');
  const [mail, setMail] = useState<'idle' | 'sending' | 'saved' | 'failed'>('idle');
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    const ref = readRef(window.location.search);
    try { if (ref) localStorage.setItem(REF_KEY, ref); } catch { /* blocked storage: the visit still works */ }
    refRetry(browserStore(), REPID_ENGINE_URL);
    countEvent(browserStore(), 'tour_view', refSink(browserStore(), REPID_ENGINE_URL));
  }, []);

  // A new screen: go to its heading, so a phone is not left halfway down and a screen reader hears it.
  useEffect(() => {
    if (!moved.current) return;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [trail, done]);

  const id = trail[trail.length - 1];
  const step = stepFor(id, a);

  function answer(v: string) {
    const text = v.trim().slice(0, MAX_ANSWER);
    if (isCrisis(text)) { setPaused(true); countEvent(browserStore(), 'crisis_pause'); return; }
    if (trail.length === 1) countEvent(browserStore(), 'ikigai_started');
    const next = put(id, a, text);
    const to = nextStep(id, next);
    moved.current = true;
    setA(next);
    if (!to) { setStatement(workingStatement(next)); setDone(true); countEvent(browserStore(), 'ikigai_done'); return; }
    setTrail([...trail, to]);
    setDraft(held(to, next));
  }
  function back() {
    moved.current = true;
    if (done) { setDone(false); return; }
    const t = trail.slice(0, -1);
    setTrail(t);
    setDraft(held(t[t.length - 1], a));
  }
  async function copy(what: string, text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(what); } catch { setCopied('blocked'); }
  }
  async function join(e: React.FormEvent) {
    e.preventDefault();
    const to = email.trim();
    if (mail === 'sending' || !EMAIL_RE.test(to)) return;
    setMail('sending');
    const ok = await saveEmail(to, 'trustshell.dev/ikigai');
    setMail(ok ? 'saved' : 'failed');
    if (ok) countEvent(browserStore(), 'ikigai_email');
  }
  /** Hand the answers to /my-pai through this browser's storage. A PAI already saved here keeps everything else. */
  function keepForPai() {
    const p = loadProfile(browserStore()) ?? emptyProfile();
    saveProfile(browserStore(), { ...p, talk: { ...a.talk }, ikigai: statement.trim(), experiment: tinyHabit(a) });
  }

  if (paused) return <CrisisPause onBack={() => setPaused(false)} />;

  if (!done) {
    const first = trail.length === 1;
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100">
        {!first && <OnboardingBar onBack={back} />}{/* the first screen has the site header and nothing to go back to */}
        <main className="mx-auto max-w-xl px-4 pb-12 pt-6">
          {first && (
            <div className="mb-7" data-testid="ikigai-hero">
              <h1 className="text-3xl font-bold leading-tight text-white sm:text-4xl">What are you good at that someone would pay for?</h1>
              <p className="mt-3 text-slate-300">Answer a few short questions. Leave with an honest look at yourself, one tiny habit and a first post to finish.</p>
            </div>
          )}
          <p className="text-sm text-slate-400" data-testid="ikigai-count">Question {trail.length} of about {trail.length + stepsLeft(id, a)}. Your answers stay in this browser.</p>
          <form key={id} data-testid={`q-${id}`} className="mt-3" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) answer(draft); }}>
            <h2 ref={heading} tabIndex={-1} id="q" className="text-2xl font-semibold leading-snug text-white outline-none">{step.text}</h2>
            <p className="mt-2 text-sm text-slate-400" id="q-why">{step.why}</p>
            {step.options ? (
              <div role="group" aria-labelledby="q" className="mt-4 flex flex-col gap-2">
                {step.options.map((o) => (
                  <button key={o.id} type="button" aria-pressed={held(id, a) === o.id} onClick={() => answer(o.id)}
                    className={`min-h-12 rounded-lg border px-4 py-3 text-left ${held(id, a) === o.id ? 'border-amber-500 bg-amber-500/20 text-white' : 'border-slate-600 text-slate-100 hover:border-slate-400'}`}>{o.label}</button>
                ))}
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {step.ideas && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Ideas to tap">
                    {step.ideas.map((t) => (
                      <button key={t} type="button" onClick={() => setDraft((d) => (d.includes(t) ? d : d.trim() ? `${d.trim()}, ${t}` : t).slice(0, MAX_ANSWER))}
                        className="min-h-11 rounded-full border border-slate-600 px-4 text-sm text-slate-200 hover:border-slate-400">{t}</button>
                    ))}
                  </div>
                )}
                <textarea aria-labelledby="q" aria-describedby="q-why" rows={2} maxLength={MAX_ANSWER} value={draft} onChange={(e) => setDraft(e.target.value)} className={FIELD} placeholder={step.placeholder} />
                <button type="submit" className={BTN_MAIN} disabled={!draft.trim()}>Next</button>
              </div>
            )}
            <button type="button" data-testid="skip" className="mt-3 min-h-11 text-sm text-slate-400 underline" onClick={() => answer('')}>Skip this one</button>
          </form>
          {first && (
            <p className="mt-8 border-t border-slate-800 pt-4 text-sm text-slate-400">
              New here? <Link href="/welcome" className="underline">See what TrustShell is</Link>. Do you write code? <Link href="/developers" data-testid="for-developers" className="underline">Go to the developer page</Link>.
            </p>
          )}
        </main>
      </div>
    );
  }

  const st = strength(a); const sn = snagOf(a); const path = paidPath(a);
  const said = (what: string) => copied === what && <span role="status" className="ml-2 text-sm text-emerald-300">Copied.</span>;
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <OnboardingBar onBack={back} />
      <main className="mx-auto max-w-xl space-y-5 px-4 pb-12 pt-6" data-testid="ikigai-result">
        <div>
          <h1 ref={heading} tabIndex={-1} className="text-3xl font-bold text-white outline-none">Here is your honest start.</h1>
          <p className="mt-2 text-sm text-slate-400">A script arranged your own words. No AI model read them, and this is not a finding about you.</p>
        </div>

        <section className={CARD}>
          <label htmlFor="statement" className="block text-lg font-semibold text-white">Your working statement</label>
          <p className="mt-1 text-sm text-slate-400">The start of your ikigai: what you love, what you are good at, who needs it and what someone would pay for. Change any of it.</p>
          <textarea id="statement" data-testid="statement" rows={4} maxLength={400} value={statement} onChange={(e) => setStatement(e.target.value)} className={`${FIELD} mt-3`} placeholder="There was too little for a draft. Write one line of your own." />
        </section>

        <section className={CARD} data-testid="mirror">
          <h2 className="text-lg font-semibold text-white">The honest part</h2>
          <p className="mt-3 text-slate-200"><span className="font-semibold text-emerald-300">Strength.</span> {st ? <>{st.text} <span className="text-slate-400">{st.evidence}</span></> : 'You did not name one yet. The message below is a good way to find it.'}</p>
          <p className="mt-3 text-slate-200"><span className="font-semibold text-amber-300">What gets in the way.</span> {sn ? <>{sn.text} <span className="text-slate-400">{sn.plan}</span></> : 'You skipped this one. It is worth an answer, even if only you see it.'}</p>
          <p className="mt-4 text-sm text-slate-300">We all have blind spots, and a web page can&apos;t see yours. Send this to two people who will be straight with you:</p>
          <blockquote className="mt-2 rounded-lg bg-slate-900 p-3 text-sm text-slate-200">{ASK_A_FRIEND}</blockquote>
          <button type="button" className="min-h-11 text-sm underline" onClick={() => void copy('friend', ASK_A_FRIEND)}>Copy the message</button>{said('friend')}
        </section>

        <section className={CARD} data-testid="tiny">
          <h2 className="text-lg font-semibold text-white">One tiny habit, from today</h2>
          <p className="mt-2 text-lg text-slate-100">{tinyHabit(a)}</p>
          <p className="mt-2 text-sm text-slate-400">The shape comes from BJ Fogg&apos;s book Tiny Habits. If it feels too big, make it smaller.</p>
        </section>

        <section className={CARD} data-testid="paid-path">
          <h2 className="text-lg font-semibold text-white">One small way to get paid</h2>
          <p className="mt-2 font-medium text-slate-100">{path.title}</p>
          <ol className="mt-2 list-decimal space-y-2 pl-5 text-slate-200">{path.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <p className="mt-3 text-sm text-slate-300"><span className="font-semibold text-white">Your AI</span> {path.ai}</p>
          <p className="mt-1 text-sm text-slate-300"><span className="font-semibold text-white">You</span> {path.you}</p>
          <h3 className="mt-5 font-semibold text-white">{a.show === 'behind' ? 'Your first message' : 'Your first post'}, started for you</h3>
          <pre data-testid="first-post" className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-3 font-sans text-sm leading-relaxed text-slate-100">{firstPost(a)}</pre>
          <button type="button" data-testid="copy-ai" className={`${BTN_QUIET} mt-3`} onClick={() => void copy('ai', aiPrompt(a))}>Copy it for ChatGPT, Claude or Gemini</button>{said('ai')}
          <p className="mt-3 text-sm text-slate-400">We can&apos;t tell you what you will earn. A first post may reach very few people. This week, one real reply is a win. If someone pays you to talk about their product, say so in the post.</p>
        </section>

        <section className="rounded-xl border border-amber-500/60 p-4" data-testid="ikigai-join">
          <h2 className="text-lg font-semibold text-white">Don&apos;t do it alone</h2>
          {mail === 'saved' ? (
            <p role="status" data-testid="ikigai-saved" className="mt-2 text-emerald-100">
              Saved. Thank you. Come and share your first post in{' '}
              <a href={GROUP_URL} target="_blank" rel="noopener noreferrer" className="underline">Dreamers Into Doers on LinkedIn</a>.
            </p>
          ) : (
            <form className="mt-2 space-y-3" onSubmit={(e) => void join(e)}>
              <label htmlFor="ikigai-email" className="block text-slate-300">Leave your email and we will write when there is something worth your time.</label>
              <input id="ikigai-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} placeholder="you@example.com" />
              <button type="submit" className={BTN_MAIN} disabled={mail === 'sending'}>{mail === 'sending' ? 'Saving…' : 'Count me in'}</button>
              {mail === 'failed' && <p role="alert" data-testid="ikigai-failed" className="text-sm text-red-200">We could not save it. Please try again in a minute.</p>}
              <p className="text-xs text-slate-400">For adults, 18 or older. We store your email, not your answers. <a className="underline" href="/privacy.html#ikigai">What is sent and kept</a></p>
            </form>
          )}
        </section>

        <div className="space-y-3">
          <button type="button" className={BTN_QUIET} data-testid="copy-plan" onClick={() => void copy('plan', planText(a, statement))}>Copy my whole plan</button>{said('plan')}
          <Link href="/my-pai" data-testid="to-pai" className={BTN_QUIET} onClick={keepForPai}>Make my own AI helper with these answers</Link>
          {copied === 'blocked' && <p role="status" className="text-sm text-amber-300">This browser would not copy it. Select the words and copy them by hand.</p>}
          <p className="text-sm text-slate-400">Making your AI helper saves these answers in this browser. Otherwise they are gone when you close the page, so copy your plan first.</p>
        </div>
      </main>
    </div>
  );
}
