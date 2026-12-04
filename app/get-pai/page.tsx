'use client';

import Link from 'next/link';
import { BTN_MAIN, BTN_QUIET, OnboardingBar } from '@/components/onboarding-bar';
import { browserStore, countEvent } from '@/lib/onboarding';

/** Two starting points and no third decision. Personal is the filled button: it fits most people. */
export default function GetPaiPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <OnboardingBar />
      <main className="mx-auto max-w-xl px-4 pb-10 pt-6">
        <h1 className="text-3xl font-bold text-white">Pick your starting point.</h1>
        <section className="mt-6 rounded-xl border border-amber-500/60 p-5" data-testid="choice-personal">
          <h2 className="text-xl font-semibold text-white">Personal AI</h2>
          <p className="mt-2 text-slate-300">Free to start. For you, your small business or your startup. Tell it one thing you want help with and see a first plan in a few minutes.</p>
          <Link href="/my-pai" className={`${BTN_MAIN} mt-4`} onClick={() => countEvent(browserStore(), 'choice_personal')}>Start my Personal AI</Link>
        </section>
        <section className="mt-4 rounded-xl border border-slate-700 p-5" data-testid="choice-professional">
          <h2 className="text-xl font-semibold text-white">Professional AI</h2>
          <p className="mt-2 text-slate-300">For leaders who need speed, security and control. A Chief of Staff AI, set up with you. Paid, custom.</p>
          <Link href="/professional" className={`${BTN_QUIET} mt-4`} onClick={() => countEvent(browserStore(), 'choice_professional')}>Talk to us</Link>
        </section>
        <p className="mt-4 text-sm text-slate-400">Personal fits most people.</p>
        <p className="mt-6 text-sm text-slate-500">
          Do you write code? <Link href="/pai" className="underline">Build an agent with its own rules and public record</Link>.
        </p>
      </main>
    </div>
  );
}
