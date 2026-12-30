'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AskAi } from '@/components/ikigai/ask-ai';
import { Facts } from '@/components/did-you-know';
import { IkigaiScene } from '@/components/ikigai/scene';
import { useTune } from '@/components/ikigai/use-tune';
import { BTN_MAIN, BTN_QUIET, FIELD } from '@/components/onboarding-bar';
import { IkigaiVenn } from '@/components/ikigai/venn';
import { CrisisPause } from '@/components/pai/crisis-pause';
import { PaiLanding } from '@/components/pai-landing/landing';
import { answeredFeel, lookAt, tone } from '@/lib/ikigai-mood';
import { FACTS } from '@/lib/did-you-know';
import {
  ASK_A_FRIEND, MAIN_GIG_SIGNS, aiPrompt, circles, echo, firstPost, gigSum, hasBlanks, idea, kindOf, laterPath, nextStep, paidPath, planText, snagOf, isChoice, stepFor, stepsLeft, strength, tinyHabit, workingStatement,
  type Answers, type StepId,
} from '@/lib/ikigai-path';
import { PLAN_HASH, keepPlan, readPlan, tabStore } from '@/lib/ikigai-plan';
import { EMAIL_RE, REF_KEY, TAGLINE, browserStore, countEvent, isCrisis, readRef, refRetry, refSink } from '@/lib/onboarding';
import { EMPTY_TALK, MAX_ANSWER, emptyProfile, loadProfile, saveProfile } from '@/lib/pai-profile';
import { REPID_ENGINE_URL } from '@/lib/repid-engine';
import { saveEmail } from '@/lib/signup';

// Read on 23 Dec 2026. The study: Raffiee and Feng, "Should I Quit My Day Job?", Academy of Management Journal, 2014.
const DAY_JOB_URL = 'https://www.inc.com/jessica-stillman/should-you-quit-your-day-job-study-says-no.html';
const GROUP_URL = 'https://www.linkedin.com/groups/41401385/';
const START: Answers = { talk: { ...EMPTY_TALK }, paid: '', snag: '', show: '', anchor: '' };
// Nearly solid: the picture behind shows at the edges, never through the words.
const CARD = 'rounded-xl border border-slate-700 bg-slate-950/90 p-4';
const ACCENT = { background: 'var(--ik-accent)' } as const;

/** The answer already held for a step, so Back shows it again. */
const held = (id: StepId, a: Answers): string =>
  id === 'gives' || id === 'who' ? a.talk[id] : id === 'asked' || id === 'thanked' ? a.talk.asked : id === 'follow' ? a.talk.followA : a[id] ?? '';

/** What goes back in the text box: what they typed, never the id of a tapped choice. */
const typed = (id: StepId, a: Answers): string => (isChoice(id) ? a.own?.[id] ?? '' : held(id, a));

function put(id: StepId, a: Answers, v: string): Answers {
  if (id === 'gives' || id === 'who') return { ...a, talk: { ...a.talk, [id]: v } };
  // A new answer here leaves the old follow-up and "has anyone paid" about something no longer said.
  if (id === 'asked' || id === 'thanked') return v === a.talk.asked ? a : { ...a, paid: '', talk: { ...a.talk, asked: v, followQ: '', followA: '' } };
  if (id === 'follow') return { ...a, talk: { ...a.talk, followQ: v ? stepFor('follow', a).text : '', followA: v } };
  // A tapped choice is kept as its id. Anything else is their own words, kept as written.
  const tapped = !!stepFor(id, a).options?.some((o) => o.id === v);
  const own = { ...a.own, [id]: tapped ? '' : v };
  const choice = tapped ? v : '';
  // "I hate being seen" takes the camera off the list, so it cannot stay chosen.
  const changed = id === 'snag' && (choice !== a.snag || (own.snag ?? '') !== (a.own?.snag ?? ''));
  return { ...a, [id]: choice, own: changed ? { ...own, show: '' } : own, ...(changed ? { show: '' } : {}) } as Answers;
}

/**
 * The front door: the first question is on the first screen. Everything runs in this browser
 * (lib/ikigai-path.ts). The colors and the tune change only after the question about them (lib/ikigai-mood.ts). Two
 * things can be sent, each by its own button: an email address, and, for someone who left blanks,
 * a question to an AI (components/ikigai/ask-ai.tsx). "Make my own AI helper" saves the answers
 * here so /my-pai does not ask them again, and keeps the plan in this tab so Back shows it (lib/ikigai-plan.ts).
 */
export default function IkigaiPage() {
  const [a, setA] = useState<Answers>(START);
  const [fromEvie, setFromEvie] = useState(false);
  // `/` opens on the Personal AI landing (components/pai-landing). Its buttons start this interview here,
  // on the same page. A link that names the interview (/ikigai, ?start, #interview, an Evie referral) skips it.
  const [started, setStarted] = useState(false);
  const [fromLanding, setFromLanding] = useState(false);
  const [trail, setTrail] = useState<StepId[]>(['gives']);
  const [done, setDone] = useState(false);
  const [draft, setDraft] = useState('');
  const [statement, setStatement] = useState('');
  const [paused, setPaused] = useState(false);
  const [copied, setCopied] = useState('');
  const [need, setNeed] = useState('');
  const [each, setEach] = useState('');
  const [email, setEmail] = useState('');
  const [mail, setMail] = useState<'idle' | 'sending' | 'saved' | 'failed'>('idle');
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    const ref = readRef(window.location.search);
    if (ref?.startsWith('evie')) void Promise.resolve().then(() => setFromEvie(true)); // after the first paint, as the server draws it without
    const { pathname, search, hash } = window.location;
    const direct = ref?.startsWith('evie') || pathname.startsWith('/ikigai') || new URLSearchParams(search).has('start') || hash === '#interview';
    const plan = hash === PLAN_HASH ? readPlan(tabStore()) : null; // Back from /my-pai, or a reload of that same page
    if (direct || plan) void Promise.resolve().then(() => {
      setStarted(true);
      if (!plan) return;
      moved.current = true;
      setA(plan.a); setTrail(plan.trail); setStatement(plan.statement); setDraft(typed(plan.trail[plan.trail.length - 1], plan.a)); setDone(true);
    });
    try { if (ref) localStorage.setItem(REF_KEY, ref); } catch { /* blocked storage: the visit still works */ }
    refRetry(browserStore(), REPID_ENGINE_URL);
    countEvent(browserStore(), 'tour_view', refSink(browserStore(), REPID_ENGINE_URL));
  }, []);

  // A new screen: go to its heading, so a phone is not left halfway down and a screen reader hears it.
  useEffect(() => {
    if (!moved.current) return;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [trail, done, started]);

  const id = trail[trail.length - 1];
  const step = stepFor(id, a);
  // Nothing changes until they answer the question about color and music; then it arrives over two screens.
  const asked = trail.indexOf('feel');
  const level = asked < 0 ? 0 : done ? 1 : (trail.length - 1 - asked) / 2;
  const { scene, tune } = useMemo(() => lookAt(a, level), [a, level]);
  const music = useTune(tune);
  const look = { '--ik-accent': tone('accent', scene.hue) } as CSSProperties;
  // One call: circles() is pure, and the figure and the cards must never disagree.
  const parts = circles(a);

  function answer(v: string) {
    const text = v.trim().slice(0, MAX_ANSWER);
    if (isCrisis(text)) { music.stop(); setPaused(true); countEvent(browserStore(), 'crisis_pause'); return; }
    if (id === 'feel' && !text) music.stop(); // the button goes with the answer, so the sound goes too
    if (trail.length === 1) countEvent(browserStore(), 'ikigai_started');
    const next = put(id, a, text);
    const to = nextStep(id, next);
    moved.current = true;
    setA(next);
    if (!to) { setStatement(workingStatement(next)); setDone(true); countEvent(browserStore(), 'ikigai_done'); return; }
    setTrail([...trail, to]);
    setDraft(typed(to, next));
  }
  function back() {
    moved.current = true;
    if (done) { setDone(false); return; }
    const t = trail.slice(0, -1);
    setTrail(t);
    setDraft(typed(t[t.length - 1], a));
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
    // Mark this page view, so Back lands on the plan. Next.js keeps its own router state on this call.
    if (keepPlan(tabStore(), { a, trail, statement })) window.history.replaceState(null, '', PLAN_HASH);
  }

  if (paused) return <CrisisPause onBack={() => setPaused(false)} />;

  if (!started) return <PaiLanding onStart={() => { moved.current = true; setFromLanding(true); setStarted(true); }} />;

  // No music, and no word of it, until they have answered the question about it.
  const musicButton = !answeredFeel(a) ? null : music.failed ? <p role="status" className="shrink-0 text-sm text-slate-400">No sound here</p> : (
    <button type="button" data-testid="music" aria-pressed={music.on} onClick={music.toggle} className="min-h-11 shrink-0 rounded-full border border-slate-600 bg-slate-950/70 px-4 text-sm text-slate-100 hover:border-[var(--ik-accent)]">
      {music.on ? 'Stop the music' : 'Play my music'}
    </button>
  );

  /* One header is enough: the site's own sits above this page, so Back is a plain button in the page. */
  const backButton = <button type="button" data-testid="bar-back" onClick={back} className="min-h-11 min-w-11 pr-3 text-left text-sm text-slate-300 underline-offset-4 hover:underline">← Back</button>;

  if (!done) {
    const first = trail.length === 1; const recalled = echo(id, a);
    return (
      <div className="relative isolate min-h-screen bg-slate-950 text-slate-100" style={look} data-hue={scene.hue}>
        <IkigaiScene scene={scene} className="fixed inset-0 -z-10 h-full w-full" />
        <main className={`mx-auto max-w-xl px-4 pb-12 ${first ? 'pt-6' : 'pt-2'}`}>
          {!first && backButton}
          {first && fromLanding && <button type="button" data-testid="to-landing" onClick={() => { moved.current = true; setFromLanding(false); setStarted(false); }} className="min-h-11 min-w-11 pr-3 text-left text-sm text-slate-300 underline-offset-4 hover:underline">← Back</button>}
          {!first && <IkigaiScene scene={scene} bright className="mb-3 mt-1 block h-12 w-full rounded-xl sm:h-24" />}{/* the same picture as the ending, growing one hill per answer */}
          {first && (
            <div className="mb-7" data-testid="ikigai-hero">
              {fromEvie && <p className="mb-2 text-sm font-medium text-[var(--ik-accent)]" data-testid="from-evie">You met Evie. Now it is your turn.</p>}
              <p className="mb-2 text-sm font-medium text-[var(--ik-accent)]">{TAGLINE}</p>
              <h1 className="text-3xl font-bold leading-tight text-white sm:text-4xl">What are you good at that someone would pay for?</h1>
              <p className="mt-3 text-slate-300">Find out in a few taps. Leave with one small step to try and your own AI helper.</p>
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-slate-400" data-testid="ikigai-count">Question {trail.length} of about {trail.length + stepsLeft(id, a)}. Your answers stay in this browser.</p>
            {musicButton}
          </div>
          <form key={id} data-testid={`q-${id}`} className="mt-3" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) answer(draft); }}>
            {recalled && <p id="q-echo" data-testid="echo" className="mb-2 text-slate-200">{recalled}</p>}
            <h2 ref={heading} tabIndex={-1} id="q" aria-describedby={recalled ? 'q-echo' : undefined} className="text-2xl font-semibold leading-snug text-white outline-none">{step.text}</h2>
            <p className="mt-2 text-sm text-slate-400" id="q-why">{step.ideas ? 'Tap one or write your own. ' : ''}{step.why}</p>
            {step.options ? (
              <div role="group" aria-labelledby="q" className="mt-4 flex flex-col gap-2">
                {step.options.map((o) => (
                  <button key={o.id} type="button" aria-pressed={held(id, a) === o.id} onClick={() => answer(o.id)}
                    className={`min-h-12 rounded-lg border px-4 py-3 text-left ${held(id, a) === o.id ? 'border-[var(--ik-accent)] bg-slate-900 text-white' : 'border-slate-600 bg-slate-950/70 text-slate-100 hover:border-[var(--ik-accent)]'}`}>{o.label}</button>
                ))}
                <textarea aria-label="Or write your own" rows={2} maxLength={MAX_ANSWER} value={draft} onChange={(e) => setDraft(e.target.value)} className={`${FIELD} mt-2`} placeholder="Or write your own" />
                <button type="submit" className={BTN_QUIET} disabled={!draft.trim()}>Use my words</button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {step.ideas && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Ideas to tap">
                    {step.ideas.map((t) => (
                      <button key={t} type="button" onClick={() => (draft.trim() ? setDraft((d) => (d.includes(t) ? d : `${d.trim()}, ${t}`).slice(0, MAX_ANSWER)) : answer(t))}
                        className="min-h-11 rounded-full border border-slate-600 bg-slate-950/70 px-4 text-sm text-slate-200 hover:border-[var(--ik-accent)]">{t}</button>
                    ))}
                  </div>
                )}
                <textarea aria-labelledby="q" aria-describedby="q-why" rows={2} maxLength={MAX_ANSWER} value={draft} onChange={(e) => setDraft(e.target.value)} className={FIELD} placeholder={step.placeholder} />
                <button type="submit" className={`${BTN_MAIN} transition-colors duration-700 motion-reduce:transition-none`} style={ACCENT} disabled={!draft.trim()}>Next</button>
              </div>
            )}
            <button type="button" data-testid="skip" className="mt-3 min-h-11 text-sm text-slate-400 underline" onClick={() => answer('')}>Skip this one</button>
          </form>
          {first && (
            <p className="mt-8 border-t border-slate-800 pt-4 text-sm text-slate-400">
              New here? <Link href="/what-is-trustshell" className="underline">See what TrustShell is</Link>. Do you write code? <Link href="/developers" data-testid="for-developers" className="underline">Go to the developer page</Link>.
            </p>
          )}
          {first && (
            <section data-testid="did-you-know" aria-labelledby="dyk-h" className="mt-8">
              <h2 id="dyk-h" className="mb-3 text-lg font-semibold text-white">Did you know</h2>
              <Facts facts={FACTS.slice(0, 2)} />
              <Link href="/did-you-know" className="inline-flex min-h-11 items-center text-sm text-slate-300 underline">More</Link>
            </section>
          )}
        </main>
      </div>
    );
  }

  const st = strength(a); const sn = snagOf(a); const path = paidPath(a);
  const said = (what: string) => copied === what && <span role="status" className="ml-2 text-sm text-emerald-300">Copied.</span>;
  return (
    <div className="relative isolate min-h-screen bg-slate-950 text-slate-100" style={look} data-hue={scene.hue}>
      <IkigaiScene scene={scene} className="fixed inset-0 -z-10 h-full w-full" />
      <main className="mx-auto max-w-xl space-y-5 px-4 pb-12 pt-6" data-testid="ikigai-result">
        <div>
          {backButton}
          <h1 ref={heading} tabIndex={-1} className="text-3xl font-bold text-white outline-none">Here is your honest start.</h1>
          <p className="mt-2 text-sm text-slate-300">Built from your answers with simple rules. No AI model read them. Treat it as an idea to test.</p>
        </div>

        <section className="rounded-xl border border-[var(--ik-accent)] bg-slate-950/90 p-4" data-testid="idea">
          <h2 className="text-sm font-semibold text-[var(--ik-accent)]">One side hustle to try</h2>
          <p className="mt-1 text-xl font-semibold leading-snug text-white">{idea(a)}</p>
          <p className="mt-3 text-slate-200"><span className="font-semibold text-white">First step:</span> {path.steps[0]}</p>
          <p className="mt-2 text-sm text-slate-400">The rest of this week is in your plan below.</p>
        </section>

        <section className={CARD} data-testid="made">
          <h2 className="text-lg font-semibold text-white">What your answers made</h2>
          <IkigaiScene scene={scene} bright className="mt-3 block aspect-[2/1] w-full rounded-lg" />
          {musicButton && <div className="mt-3">{musicButton}</div>}
        </section>

        <section className={CARD}>
          <h2 className="text-lg font-semibold text-white">The start of your ikigai</h2>
          <IkigaiVenn parts={parts} />
          <dl className="mt-3 grid gap-2 sm:grid-cols-2" data-testid="circles">
            {parts.map((c) => (
              <div key={c.name} className={`rounded-lg border p-3 ${c.known ? 'border-[var(--ik-accent)] bg-slate-900' : 'border-dashed border-slate-600'}`}>
                <dt className="text-sm font-semibold text-[var(--ik-accent)]">{c.name}</dt>
                <dd className={`mt-1 break-words ${c.known ? 'text-slate-100' : 'text-sm text-slate-300'}`}>{c.words}</dd>
              </div>
            ))}
          </dl>
          <label htmlFor="statement" className="mt-5 block font-semibold text-white">Your working statement</label>
          <p className="mt-1 text-sm text-slate-400">What you love, what you are good at, who needs it and what someone would pay for, in one place. Change any of it.</p>
          <textarea id="statement" data-testid="statement" rows={4} maxLength={400} value={statement} onChange={(e) => setStatement(e.target.value)} className={`${FIELD} mt-3`} placeholder="There was too little for a draft. Write one line of your own." />
        </section>

        <section className={CARD} data-testid="mirror">
          <h2 className="text-lg font-semibold text-white">What your answers suggest</h2>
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

        <section className={CARD} data-testid="main-gig">
          <h2 className="text-lg font-semibold text-white">From side hustle to main gig</h2>
          <p className="mt-2 text-slate-200">Keep your day job while you test it. In one U.S. study, people who started on the side and went full time later were about a third less likely to give it up than people who left a job to start.</p>
          <p className="mt-1 text-xs text-slate-400">Source (2014): <a className="underline" href={DAY_JOB_URL} target="_blank" rel="noopener noreferrer">Raffiee and Feng, as reported by Inc.</a></p>
          <p className="mt-4 font-medium text-white">How many people would it take?</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 sm:items-end">
            <label className="block text-sm text-slate-300">What you need each month
              <input inputMode="decimal" autoComplete="off" maxLength={12} value={need} onChange={(e) => setNeed(e.target.value)} className={`${FIELD} mt-1`} placeholder="Your number" />
            </label>
            <label className="block text-sm text-slate-300">What one person might pay you in a month
              <input inputMode="decimal" autoComplete="off" maxLength={12} value={each} onChange={(e) => setEach(e.target.value)} className={`${FIELD} mt-1`} placeholder="Your guess" />
            </label>
          </div>
          <p role="status" data-testid="gig-sum" className="mt-3 text-lg text-slate-100">{gigSum(need, each)}</p>
          <p className="mt-1 text-sm text-slate-400">This only divides your two numbers. It is not a forecast. They stay on this page and are gone when you close it.</p>
          <p className="mt-4 font-medium text-white">Three signs it is ready for more of your week</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-200">{MAIN_GIG_SIGNS.map((s) => <li key={s}>{s}</li>)}</ul>
          <p className="mt-2 text-sm text-slate-400">These are rules of thumb, not a promise. Your situation may need more.</p>
        </section>

        <section className="space-y-3 rounded-xl border border-[var(--ik-accent)] bg-slate-950/90 p-4">
          <h2 className="text-lg font-semibold text-white">Don&apos;t carry it in your head</h2>
          <p className="text-slate-300">Your own AI helper starts with these answers, so you never explain them again. You give it a name and choose what it remembers. It is free. Its memory is saved in this browser, where you can download or delete it.</p>
          <Link href="/my-pai" data-testid="to-pai" className={BTN_MAIN} style={ACCENT} onClick={keepForPai}>Make my own AI helper</Link>
          <button type="button" className={BTN_QUIET} data-testid="copy-plan" onClick={() => void copy('plan', planText(a, statement))}>Copy my whole plan</button>{said('plan')}
          {copied === 'blocked' && <p role="status" className="text-sm text-amber-300">This browser would not copy it. Select the words and copy them by hand.</p>}
          <p className="text-sm text-slate-400">If you do neither, these answers are gone when you close the page.</p>
        </section>

        <details className="group" data-testid="full-plan">
          <summary className={`${CARD} flex min-h-12 cursor-pointer list-none items-center justify-between font-semibold text-white`}>See my plan: this week, and later<span aria-hidden="true" className="transition-transform group-open:rotate-90">›</span></summary>
          <div className="mt-5 space-y-5">
            <section className={CARD} data-testid="paid-path">
              <h2 className="text-lg font-semibold text-white">This week: find out if someone will pay</h2>
              <p className="mt-2 font-medium text-slate-100">{path.title}</p>
              <ol className="mt-2 list-decimal space-y-2 pl-5 text-slate-200">{path.steps.map((s) => <li key={s}>{s}</li>)}</ol>
              <p className="mt-3 text-sm text-slate-300"><span className="font-semibold text-white">Your AI</span> {path.ai}</p>
              <p className="mt-1 text-sm text-slate-300"><span className="font-semibold text-white">You</span> {path.you}</p>
              <h3 className="mt-5 font-semibold text-white">{a.show === 'behind' ? 'Your first message' : 'Your first post'}, started for you</h3>
              <pre data-testid="first-post" className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-3 font-sans text-sm leading-relaxed text-slate-100">{firstPost(a)}</pre>
              <p className="mt-3 text-sm text-slate-400">Before you paste this into an AI, take out names and private details. The company that runs that AI receives it.</p>
              <button type="button" data-testid="copy-ai" className={`${BTN_QUIET} mt-3`} onClick={() => void copy('ai', aiPrompt(a))}>Copy it for ChatGPT, Claude or Gemini</button>{said('ai')}
              <p className="mt-3 text-sm text-slate-400">We can&apos;t tell you what you will earn. A first post may reach very few people. This week, one real reply is a win. If someone pays you to talk about their product, say so in the post.</p>
            </section>
            <section className={CARD} data-testid="later">
              <h2 className="text-lg font-semibold text-white">Later: something that can pay you again</h2>
              <dl className="mt-3 space-y-3">
                {laterPath(a).map((l) => <div key={l.when}><dt className="font-medium text-white">{l.when}</dt><dd className="mt-0.5 text-slate-200">{l.text}</dd></div>)}
              </dl>
              <p className="mt-4 text-sm text-slate-400">This takes months, not days, and some of these never sell. Do the paid work first, so you build something people already want.</p>
            </section>
          </div>
        </details>

        {hasBlanks(a) && <AskAi a={a} onCrisis={() => { music.stop(); setPaused(true); countEvent(browserStore(), 'crisis_pause'); }} />}

        <section className={CARD} data-testid="ikigai-join">
          <h2 className="text-lg font-semibold text-white">Don&apos;t do it alone</h2>
          {mail === 'saved' ? (
            <p role="status" data-testid="ikigai-saved" className="mt-2 text-emerald-100">
              Saved. Thank you, and welcome. Look for an email from us and press the button in it, so we know it is really you. Then come and share your first post in{' '}
              <a href={GROUP_URL} target="_blank" rel="noopener noreferrer" className="underline">Dreamers Into Doers on LinkedIn</a>.
            </p>
          ) : (
            <form className="mt-2 space-y-3" onSubmit={(e) => void join(e)}>
              <label htmlFor="ikigai-email" className="block text-slate-300">Leave your email and we will write when there is something worth your time.</label>
              <input id="ikigai-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} placeholder="you@example.com" />
              <button type="submit" className={BTN_QUIET} disabled={mail === 'sending'}>{mail === 'sending' ? 'Saving…' : 'Count me in'}</button>
              {mail === 'failed' && <p role="alert" data-testid="ikigai-failed" className="text-sm text-red-200">We could not save it. Please try again in a minute.</p>}
              <p className="text-xs text-slate-400">For adults, 18 or older. We store your email, not your answers. <a className="underline" href="/privacy.html#ikigai">What is sent and kept</a></p>
            </form>
          )}
        </section>

      </main>
    </div>
  );
}
