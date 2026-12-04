'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { BTN_MAIN, BTN_QUIET, FIELD, OnboardingBar } from '@/components/onboarding-bar';
import { requestCode, tokenHeader, verifyCode } from '@/lib/agent-gate';
import {
  AI_CHOICES, EMAIL_RE, MAX_JOB, NAME_IDEAS, NEVER_CHOICES, countEvent, firstResultPrompt, isCrisis, newRefId, refRetry, refSink, shareLink, shareText, GIFT_URL, giftLink, MY_REF_KEY, forgetOnboarding,
  type FirstAsk,
} from '@/lib/onboarding';
import {
  FIELDS, calledName, deleteAll, deleteField, emptyProfile, exportProfile, loadProfile, parseProfile, saveProfile,
  type Field, type PaiProfile,
} from '@/lib/pai-profile';
import { REPID_ENGINE_URL, engineFetch } from '@/lib/repid-engine';

type Phase = 'load' | 'intro' | 'ask' | 'result' | 'name' | 'home';
const LABEL: Record<Field, string> = {
  paiName: "Your PAI's name", first: 'Your first name', nick: 'What it calls you', ais: 'AI tools you use', firstJob: 'First thing you wanted help with',
  never: 'Rules you set', superpower: 'Your one-line strength', habits: 'Habits', energy: 'What gives you energy',
};
const shown = (p: PaiProfile, f: Field): string => {
  const v = p[f];
  if (f === 'habits') return p.habits.map((h) => `${h.kind}: ${h.text}`).join('; ');
  return Array.isArray(v) ? v.join('; ') : String(v);
};
const store = (): Storage | null => { try { return window.localStorage; } catch { return null; } };
const gift = giftLink(GIFT_URL, null);

/**
 * The Personal AI interview: one thing you want help with, a first plan, a chance to correct it,
 * then a name. Nothing is asked for before the first plan is on screen. What the PAI keeps is saved
 * in this browser only (lib/pai-profile.ts); the words of a request go to the engine and one
 * outside model, which the page says before the first question. Every answer is plain text.
 */
export default function MyPaiPage() {
  const [phase, setPhase] = useState<Phase>('load');
  const [profile, setProfile] = useState<PaiProfile>(() => emptyProfile());
  const [saved, setSaved] = useState(true);
  const [adult, setAdult] = useState(false);
  const [job, setJob] = useState('');
  const [ais, setAis] = useState<string[]>([]);
  const [never, setNever] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState('');
  const [model, setModel] = useState('');
  const [fixing, setFixing] = useState(false);
  const [fix, setFix] = useState('');
  const [paused, setPaused] = useState(false);
  const [note, setNote] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [mail, setMail] = useState<'idle' | 'sent' | 'done' | 'failed'>('idle');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // After the first paint, as /pai does: storage is read in the browser only.
    void Promise.resolve().then(() => {
      refRetry(store(), REPID_ENGINE_URL); // a count whose request failed last time
      const p = loadProfile(store());
      if (p && p.paiName) {
        setProfile(p);
        setPhase('home');
        countEvent(store(), 'return_resumed');
      } else setPhase('intro');
    });
  }, []);

  const keep = (p: PaiProfile) => { setProfile(p); const ok = saveProfile(store(), { ...p, lastVisit: new Date().toISOString() }); setSaved(ok); return ok; };

  async function run(ask: FirstAsk, corrected = false) {
    if ([ask.job, ask.correction ?? ''].some(isCrisis)) { setPaused(true); countEvent(store(), 'crisis_pause'); return; }
    if (!REPID_ENGINE_URL) { setError('This copy of the site has no engine address, so nothing was sent.'); return; }
    setBusy(true); setError('');
    try {
      const res = await engineFetch(`${REPID_ENGINE_URL}/api/v1/llm/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...tokenHeader() },
        body: JSON.stringify({ prompt: firstResultPrompt(ask), tier_preference: 'tier0_first' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.answer !== 'string' || !data.answer.trim()) {
        setError(
          data.error === 'daily_cap' ? "That's today's free plans used. It resets tomorrow."
            : data.error === 'verification_required' ? 'The free plans for visitors without an email are used up for today. Add your email below, or come back tomorrow.'
              : 'No plan came back: the engine did not run it. Your words were sent. Try again in a minute.',
        );
        return;
      }
      setAnswer(data.answer.trim());
      setModel([data.provider, data.model_served ?? data.model].filter(Boolean).join(' · '));
      setFixing(false); setFix('');
      countEvent(store(), corrected ? 'first_result_corrected' : 'first_result_shown', phase === 'ask' ? refSink(store(), REPID_ENGINE_URL) : undefined); // a later plan from the home screen is not a first plan on the ledger
      if (phase === 'ask') setPhase('result');
    } catch {
      setError('Could not reach the engine, so no plan came back. Try again in a minute.');
    } finally { setBusy(false); }
  }

  const asked = (): FirstAsk => ({ job: job || profile.firstJob, ais: ais.length ? ais : profile.ais, never: never.length ? never : profile.never, called: calledName(profile) || undefined });
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function share() {
    let ref = '';
    try { ref = localStorage.getItem(MY_REF_KEY) || newRefId(); localStorage.setItem(MY_REF_KEY, ref); } catch { ref = newRefId(); }
    const link = shareLink(window.location.origin, ref);
    countEvent(store(), 'share_tap');
    try {
      if (navigator.share) await navigator.share({ text: shareText(link) });
      else { await navigator.clipboard.writeText(shareText(link)); setNote('Copied. Paste it into a message to a friend.'); }
    } catch { setNote(`Copy this link: ${link}`); }
  }

  function download() {
    countEvent(store(), 'export_click');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportProfile(profile)], { type: 'application/json' }));
    a.download = `my-pai-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function load(file: File | undefined) {
    if (!file) return;
    const parsed = parseProfile(await file.text());
    if (!parsed.ok) { setNote(parsed.error); return; }
    keep(parsed.profile); setNote('Loaded your backup.'); setPhase('home');
  }

  const title = phase === 'home' ? `${profile.paiName}` : 'Your Personal AI';
  const hello = calledName(profile);

  if (paused) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100">
        <OnboardingBar />
        <main className="mx-auto max-w-xl px-4 pt-6" data-testid="crisis-pause" role="alert">
          <h1 className="text-2xl font-bold text-white">Let&apos;s stop here for a moment.</h1>
          <p className="mt-3 text-lg text-slate-200">I&apos;m an AI, not a counsellor. If you are thinking about hurting yourself, please talk to a person now.</p>
          <p className="mt-3 text-lg text-slate-200">In the United States, call or text <a className="underline" href="tel:988">988</a> (Suicide and Crisis Lifeline), any time. Elsewhere, call your local emergency number.</p>
          <button type="button" className={`${BTN_QUIET} mt-6`} onClick={() => setPaused(false)}>I&apos;m okay, go back</button>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <OnboardingBar />
      <main className="mx-auto max-w-xl px-4 pb-12 pt-6">
        <h1 className="text-3xl font-bold text-white" data-testid="pai-title">{title}</h1>
        {!saved && <p role="alert" data-testid="not-saved" className="mt-2 text-sm text-amber-300">This browser is blocking storage, so nothing is saved here. Download a backup before you leave.</p>}

        {phase === 'intro' && (
          <section data-testid="intro" className="mt-4 space-y-4">
            <p className="text-lg text-slate-300">Tell me one thing you want help with. You get a first plan, then you can correct me. Free. No payment details. Stop any time.</p>
            <p className="text-sm text-slate-400">Your words are sent to our engine and one outside AI model to write the plan. What I remember is saved in this browser only. <a className="underline" href="/privacy.html">What is sent and kept</a>.</p>
            <label className="flex min-h-11 items-center gap-3 text-slate-200"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} className="h-5 w-5" /> I&apos;m 18 or older</label>
            <button type="button" className={BTN_MAIN} disabled={!adult} onClick={() => { countEvent(store(), 'interview_started'); setPhase('ask'); }}>Start</button>
            <button type="button" className="min-h-11 text-sm text-slate-400 underline" onClick={() => fileRef.current?.click()}>I have a backup to load</button>
          </section>
        )}

        {phase === 'ask' && (
          <form data-testid="ask" className="mt-4 space-y-5" onSubmit={(e) => { e.preventDefault(); if (job.trim()) void run({ job, ais, never }); }}>
            <div>
              <label htmlFor="job" className="mb-1 block font-medium text-white">1. What&apos;s the first thing you&apos;d like help with?</label>
              <textarea id="job" required rows={3} maxLength={MAX_JOB} value={job} onChange={(e) => setJob(e.target.value)} className={FIELD} placeholder="For example: plan my week, or write a hard email." />
            </div>
            <fieldset>
              <legend className="mb-1 font-medium text-white">2. Which AI tools do you use today?</legend>
              <div className="flex flex-wrap gap-2">
                {AI_CHOICES.map((c) => (
                  <button key={c} type="button" aria-pressed={ais.includes(c)} onClick={() => toggle(ais, setAis, c)} className={`min-h-11 rounded-full border px-4 text-sm ${ais.includes(c) ? 'border-amber-500 bg-amber-500/20 text-white' : 'border-slate-600 text-slate-300'}`}>{c}</button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1 font-medium text-white">3. What should I never do?</legend>
              <div className="flex flex-col gap-2">
                {NEVER_CHOICES.map((c) => (
                  <button key={c} type="button" aria-pressed={never.includes(c)} onClick={() => toggle(never, setNever, c)} className={`min-h-11 rounded-lg border px-4 text-left text-sm ${never.includes(c) ? 'border-amber-500 bg-amber-500/20 text-white' : 'border-slate-600 text-slate-300'}`}>{c}</button>
                ))}
              </div>
            </fieldset>
            <button type="submit" className={BTN_MAIN} disabled={busy || !job.trim()}>{busy ? 'Writing your plan…' : 'Show my first plan'}</button>
          </form>
        )}

        {(phase === 'result' || (phase === 'home' && answer)) && (
          <section data-testid="result" className="mt-4">
            <p className="text-sm text-slate-400">A first plan from {model || 'an AI model'}. It is a draft, not advice, and nobody has checked it.</p>
            <pre data-testid="plan" className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-900 p-4 text-sm leading-relaxed text-slate-100">{answer}</pre>
            {phase === 'result' && !fixing && (
              <div className="mt-4 space-y-3">
                <p className="font-medium text-white">Did I get that right?</p>
                <button type="button" className={BTN_MAIN} onClick={() => setPhase('name')}>Yes, that&apos;s right</button>
                <button type="button" className={BTN_QUIET} onClick={() => setFixing(true)}>Not quite</button>
              </div>
            )}
            {fixing && (
              <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); if (fix.trim()) void run({ ...asked(), correction: fix, before: answer }, true); }}>
                <label htmlFor="fix" className="block font-medium text-white">What did I get wrong?</label>
                <input id="fix" maxLength={MAX_JOB} value={fix} onChange={(e) => setFix(e.target.value)} className={FIELD} />
                <button type="submit" className={BTN_MAIN} disabled={busy || !fix.trim()}>{busy ? 'Fixing it…' : 'Fix my plan'}</button>
              </form>
            )}
          </section>
        )}

        {phase === 'name' && (
          <form data-testid="name" className="mt-6 space-y-4" onSubmit={(e) => {
            e.preventDefault();
            const p = { ...profile, paiName: profile.paiName.trim().slice(0, 30), first: profile.first.trim(), nick: profile.nick.trim(), firstJob: job.trim().slice(0, MAX_JOB), ais, never };
            if (!p.paiName) return;
            const kept = keep(p); countEvent(store(), 'profile_saved', kept ? refSink(store(), REPID_ENGINE_URL) : undefined); setPhase('home'); // a save that failed is not a saved PAI on the ledger
          }}>
            <p className="text-lg text-slate-200">Rule 1 is written: I advise and draft, and I never act for you. Now make me yours.</p>
            <div>
              <label htmlFor="pai-name" className="mb-1 block font-medium text-white">What would you like to call me?</label>
              <div className="mb-2 flex gap-2">
                {NAME_IDEAS.map((n) => <button key={n} type="button" className="min-h-11 rounded-full border border-slate-600 px-4 text-sm text-slate-200" onClick={() => setProfile({ ...profile, paiName: n })}>{n}</button>)}
              </div>
              <input id="pai-name" required maxLength={30} value={profile.paiName} onChange={(e) => setProfile({ ...profile, paiName: e.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor="first" className="mb-1 block font-medium text-white">Your first name</label>
              <input id="first" maxLength={80} autoComplete="given-name" value={profile.first} onChange={(e) => setProfile({ ...profile, first: e.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor="nick" className="mb-1 block font-medium text-white">A nickname you&apos;d rather I use (optional)</label>
              <input id="nick" maxLength={80} value={profile.nick} onChange={(e) => setProfile({ ...profile, nick: e.target.value })} className={FIELD} />
            </div>
            <button type="submit" className={BTN_MAIN}>Save my PAI in this browser</button>
          </form>
        )}

        {phase === 'home' && (
          <section data-testid="home" className="mt-4 space-y-6">
            <p className="text-lg text-slate-200" data-testid="greeting">{hello ? `Good to see you, ${hello}.` : 'Good to see you.'} I&apos;m {profile.paiName}. {saved ? 'What you told me is saved in this browser.' : ''}</p>

            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (job.trim()) void run({ ...asked(), job }); }}>
              <label htmlFor="next-job" className="block font-medium text-white">What would you like help with now?</label>
              <textarea id="next-job" rows={2} maxLength={MAX_JOB} value={job} onChange={(e) => setJob(e.target.value)} className={FIELD} />
              <button type="submit" className={BTN_MAIN} disabled={busy || !job.trim()}>{busy ? 'Writing your plan…' : 'Show a plan'}</button>
            </form>

            <details data-testid="memory" className="rounded-lg border border-slate-700 p-4">
              <summary className="min-h-11 cursor-pointer font-medium text-white">See what I know about you</summary>
              <ul className="mt-2 space-y-2">
                {FIELDS.filter((f) => shown(profile, f)).map((f) => (
                  <li key={f} className="flex items-start justify-between gap-3 text-sm">
                    <span><span className="text-slate-400">{LABEL[f]}:</span> <span className="text-slate-100">{shown(profile, f)}</span></span>
                    {f !== 'paiName' && <button type="button" className="min-h-11 shrink-0 text-slate-400 underline" onClick={() => { countEvent(store(), 'delete_click'); keep(deleteField(profile, f)); }}>Forget</button>}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-4 text-sm">
                <button type="button" className="min-h-11 underline" onClick={download}>Download a backup</button>
                <button type="button" className="min-h-11 underline" onClick={() => fileRef.current?.click()}>Load a backup</button>
                <button type="button" data-testid="delete-all" className="min-h-11 text-red-300 underline" onClick={() => { deleteAll(store()); forgetOnboarding(store()); setProfile(emptyProfile()); setAnswer(''); setJob(''); setPhase('intro'); }}>Delete everything</button>
              </div>
              <p className="mt-2 text-xs text-slate-500">Saved in this browser only. Another phone or computer will not have it, and some browsers clear it after a week away. A backup keeps it safe.</p>
            </details>

            <div className="space-y-3">
              <button type="button" className={BTN_QUIET} data-testid="share" onClick={() => void share()}>Send this to someone you thought of</button>
              <p className="text-xs text-slate-500">The message carries a link and none of your answers.</p>
            </div>

            {gift && (
              <div className="rounded-lg border border-slate-700 p-4" data-testid="gift">
                <p className="font-medium text-white">Know someone who would like a guide?</p>
                <p className="mt-1 text-sm text-slate-400">Build Your Own AI Assistant is a live four-week class you can give as a gift. It is sold by AIdeaGuy, a separate site.</p>
                <a href={gift} rel="noopener" className="mt-2 inline-block min-h-11 underline" onClick={() => countEvent(store(), 'gift_tap')}>See the class</a>
              </div>
            )}

            <details className="rounded-lg border border-slate-700 p-4" data-testid="email">
              <summary className="min-h-11 cursor-pointer font-medium text-white">Add your email (optional)</summary>
              <p className="mt-1 text-sm text-slate-400">We send a 6-digit code to check the address is yours. It lets you keep making plans after the free ones for visitors run out. It does not move your PAI to another device yet.</p>
              {mail !== 'done' ? (
                <div className="mt-3 space-y-3">
                  <input aria-label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} placeholder="you@example.com" />
                  <button type="button" className={BTN_QUIET} disabled={!EMAIL_RE.test(email.trim())} onClick={async () => { const r = await requestCode(email.trim()); setMail(r.ok ? 'sent' : 'failed'); if (r.ok) countEvent(store(), 'email_code_sent'); }}>Send me a code</button>
                  {mail === 'sent' && (
                    <>
                      <input aria-label="Code from the email" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} className={FIELD} placeholder="6-digit code" />
                      <button type="button" className={BTN_MAIN} disabled={!code.trim()} onClick={async () => { const r = await verifyCode(email.trim(), code.trim()); if (r.ok) { setMail('done'); countEvent(store(), 'email_verified'); } else setMail('failed'); }}>Check the code</button>
                    </>
                  )}
                  {mail === 'failed' && <p role="alert" data-testid="email-failed" className="text-sm text-red-300">That did not work. Nothing was changed. Check the address or the code and try again.</p>}
                </div>
              ) : <p role="status" data-testid="email-done" className="mt-3 text-emerald-200">Your email is checked.</p>}
            </details>

            <p className="text-sm text-slate-500">Want it to act for you one day? <Link href="/pai" className="underline">Give an agent its own rules and a public record</Link>.</p>
          </section>
        )}

        {error && <p role="alert" data-testid="error" className="mt-4 text-sm text-red-300">{error}</p>}
        {note && <p role="status" data-testid="note" className="mt-4 text-sm text-slate-300">{note}</p>}
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => void load(e.target.files?.[0])} />
      </main>
    </div>
  );
}
