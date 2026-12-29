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
 * lives in the address (?s=2), so a screen is still shareable and survives a reload.
 *
 * STEPPING USES replaceState, NOT pushState, AND THAT IS THE POINT [changed 2026-12-29].
 * This said the screen number was in the address "so the browser's own Back button works and is
 * never intercepted", and pushState delivered exactly that: one history entry per screen. Measured
 * in Chromium against a production build -- advance through all five screens and it takes FIVE
 * Back presses to leave the page. A visitor who reads to the end and reaches for Back to go back
 * where they came from instead walks the tour again, one screen at a time. On the page that is a
 * stranger's first impression, that reads as a broken Back button, and the browser's own control
 * was the trap rather than the escape.
 *
 * So Back now leaves the tour in one press, and `back()` below is the step-back it replaces --
 * because the browser button was the ONLY way back a screen and removing it without a visible
 * control would have been a worse regression than the trap. Deep links (?s=3) and reload still
 * work: replaceState updates the address, it just does not stack an entry.
 *
 * The popstate listener stays: with no in-page entries it no longer fires inside the tour, but it
 * is what re-reads ?s when the visitor leaves for another page and comes back, where Next may
 * restore this component from the router cache instead of remounting it.
 *
 * Do NOT restore pushState to make the browser Back button step screens. Pinned by
 * tests/e2e/backnav-walk.mjs, which fails if leaving the tour costs more than one press.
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
    // replaceState, never pushState: see the note at the top of this file. Five screens of
    // pushState cost five Back presses to leave, on the page a stranger meets first.
    window.history.replaceState(null, '', `?s=${i + 2}`);
    setI(i + 1);
    window.scrollTo(0, 0);
  };
  const back = () => {
    countEvent(browserStore(), 'tour_back');
    window.history.replaceState(null, '', `?s=${i}`);
    setI(i - 1);
    window.scrollTo(0, 0);
  };

  return (
    <div className="min-h-screen">
      <OnboardingBar step={i + 1} of={TOUR.length} />
      <main className="mx-auto w-[min(640px,89%)] pb-10 pt-8 sm:pt-12" data-testid={`tour-${screen.id}`}>
        {i === 0 && <p className="ts-eyebrow ts-eyebrow-plain">{TAGLINE}</p>}
        <h1 className="mt-5 text-foreground sm:text-[56px]">{screen.hero}</h1>
        {screen.question && <h2 className="mt-8 text-[26px] text-foreground">{screen.question}</h2>}
        <p className="ts-lede mt-4">{screen.answer}</p>
        {i === 0 && <ChiefOfStaffMore />}
        <ul className="mt-6 space-y-3">
          {screen.proof.map((p) => (
            <li key={p.text} className="ts-card p-5 text-base text-muted">
              {p.text}{' '}
              {p.href && <a className="ts-link" href={p.href}>{p.source ?? 'Read it'}</a>}
            </li>
          ))}
        </ul>
        <div className="mt-8 space-y-3">
          <Link href="/get-pai" className={BTN_MAIN} data-testid="get-pai" onClick={() => countEvent(browserStore(), 'tour_get_pai')}>Get my PAI</Link>
          {!last && <button type="button" className={BTN_QUIET} data-testid="tell-me-more" onClick={more}>Tell me more</button>}
        </div>
        {/* The step-back the browser's Back button used to be. Quiet, and absent on screen 1 where
            there is nothing to go back to -- from there Back leaves the tour, which is the point. */}
        {i > 0 && (
          <div className="mt-4">
            <button
              type="button"
              data-testid="tour-back"
              className="min-h-11 text-base text-muted underline underline-offset-4 hover:text-accent"
              onClick={back}
            >
              Back
            </button>
          </div>
        )}
        <p className="mt-6 text-center text-base text-muted">
          Do you write code? <Link href="/developers" data-testid="for-developers" className="ts-link">Go to the developer page</Link>.
        </p>
        <div className="mt-2 text-center">
          {!asking && !thanked && (
            <button type="button" data-testid="not-for-me" className="min-h-11 text-base text-muted underline underline-offset-4" onClick={() => setAsking(true)}>Not for me?</button>
          )}
          {asking && (
            <div data-testid="leaving-card" className="ts-card text-left">
              <p className="font-semibold text-foreground">What stopped you?</p>
              <p className="text-sm text-muted">One tap. We count the answer and nothing else.</p>
              <ul className="mt-2">
                {LEAVING_REASONS.map((r) => (
                  <li key={r.id}>
                    <button type="button" className="min-h-11 w-full text-left text-foreground hover:text-accent" onClick={() => { countEvent(browserStore(), `exit_${r.id}`); setAsking(false); setThanked(true); }}>{r.label}</button>
                  </li>
                ))}
              </ul>
              <button type="button" className="mt-1 min-h-11 text-base text-muted underline underline-offset-4" onClick={() => setAsking(false)}>Close</button>
            </div>
          )}
          {thanked && <p role="status" data-testid="leaving-thanks" className="text-base text-muted">Thank you. That helps us fix it.</p>}
        </div>
      </main>
    </div>
  );
}
