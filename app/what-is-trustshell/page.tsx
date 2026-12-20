'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ChiefOfStaffMore } from '@/components/chief-of-staff-copy';
import { BTN_MAIN, BTN_QUIET, OnboardingBar } from '@/components/onboarding-bar';
import { LEAVING_REASONS, REF_KEY, TAGLINE, TOUR, browserStore, countEvent, readRef, refRetry, refSink } from '@/lib/onboarding';
import { REPID_ENGINE_URL } from '@/lib/repid-engine';

/**
 * The short tour: one question and one answer per screen, two buttons, nothing else to decide.
 * "Get my PAI" is on every screen, so nobody has to finish the tour to start. The screen number
 * lives in the address (?s=2), so the browser's own Back button works and is never intercepted.
 */
export default function WelcomePage() {
  const [i, setI] = useState(0);
  const [asking, setAsking] = useState(false);
  const [thanked, setThanked] = useState(false);

  useEffect(() => {
    const read = () => {
      const s = Number(new URLSearchParams(window.location.search).get('s'));
      setI(Number.isInteger(s) && s >= 1 && s <= TOUR.length ? s - 1 : 0);
    };
    read();
    const ref = readRef(window.location.search);
    try { if (ref) localStorage.setItem(REF_KEY, ref); } catch { /* blocked storage: the visit still works */ }
    refRetry(browserStore(), REPID_ENGINE_URL);
    countEvent(browserStore(), 'tour_view', refSink(browserStore(), REPID_ENGINE_URL));
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);

  const screen = TOUR[i];
  const last = i === TOUR.length - 1;
  const more = () => {
    countEvent(browserStore(), 'tour_more');
    window.history.pushState(null, '', `?s=${i + 2}`);
    setI(i + 1);
    window.scrollTo(0, 0);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <OnboardingBar step={i + 1} of={TOUR.length} />
      <main className="mx-auto max-w-xl px-4 pb-10 pt-6" data-testid={`tour-${screen.id}`}>
        {i === 0 && <p className="text-sm text-amber-400">{TAGLINE}</p>}
        <h1 className="mt-2 text-3xl font-bold leading-tight text-white">{screen.hero}</h1>
        {screen.question && <h2 className="mt-6 text-lg font-semibold text-slate-200">{screen.question}</h2>}
        <p className="mt-2 text-lg leading-relaxed text-slate-300">{screen.answer}</p>
        {i === 0 && <ChiefOfStaffMore />}
        <ul className="mt-6 space-y-3">
          {screen.proof.map((p) => (
            <li key={p.text} className="rounded-lg border border-slate-800 p-3 text-sm text-slate-300">
              {p.text}{' '}
              {p.href && <a className="underline" href={p.href}>{p.source ?? 'Read it'}</a>}
            </li>
          ))}
        </ul>
        <div className="mt-8 space-y-3">
          <Link href="/get-pai" className={BTN_MAIN} data-testid="get-pai" onClick={() => countEvent(browserStore(), 'tour_get_pai')}>Get my PAI</Link>
          {!last && <button type="button" className={BTN_QUIET} data-testid="tell-me-more" onClick={more}>Tell me more</button>}
        </div>
        <p className="mt-6 text-center text-sm text-slate-400">
          Do you write code? <Link href="/developers" data-testid="for-developers" className="underline">Go to the developer page</Link>.
        </p>
        <div className="mt-2 text-center">
          {!asking && !thanked && (
            <button type="button" data-testid="not-for-me" className="min-h-11 text-sm text-slate-500 underline" onClick={() => setAsking(true)}>Not for me?</button>
          )}
          {asking && (
            <div data-testid="leaving-card" className="rounded-lg border border-slate-700 p-4 text-left">
              <p className="font-medium text-white">What stopped you?</p>
              <p className="text-xs text-slate-500">One tap. We count the answer and nothing else.</p>
              <ul className="mt-2">
                {LEAVING_REASONS.map((r) => (
                  <li key={r.id}>
                    <button type="button" className="min-h-11 w-full text-left text-slate-200" onClick={() => { countEvent(browserStore(), `exit_${r.id}`); setAsking(false); setThanked(true); }}>{r.label}</button>
                  </li>
                ))}
              </ul>
              <button type="button" className="mt-1 min-h-11 text-sm text-slate-500 underline" onClick={() => setAsking(false)}>Close</button>
            </div>
          )}
          {thanked && <p role="status" data-testid="leaving-thanks" className="text-sm text-slate-400">Thank you. That helps us fix it.</p>}
        </div>
      </main>
    </div>
  );
}
