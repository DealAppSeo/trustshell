'use client';

import Link from 'next/link';
import { BTN_MAIN, BTN_QUIET, OnboardingBar } from '@/components/onboarding-bar';
import { browserStore, countEvent } from '@/lib/onboarding';

/** Two starting points and no third decision. Personal is the filled button: it fits most people. */
export default function GetPaiPage() {
  return (
    <div className="min-h-screen">
      <OnboardingBar />
      <main className="mx-auto w-[min(640px,89%)] pb-10 pt-8 sm:pt-12">
        <h1 className="text-[clamp(38px,6vw,56px)]">Pick your starting point.</h1>
        <section className="ts-card mt-8 border-(--button)" data-testid="choice-personal">
          <h2 className="text-[28px]">Personal AI</h2>
          <p className="mt-2 text-muted">Free to start. For you, your small business or your startup. Tell it one thing you want help with and see a first plan in a few minutes.</p>
          <Link href="/my-pai" className={`${BTN_MAIN} mt-4`} onClick={() => countEvent(browserStore(), 'choice_personal')}>Start my Personal AI</Link>
        </section>
        <section className="ts-card mt-4" data-testid="choice-professional">
          <h2 className="text-[28px]">Professional AI</h2>
          <p className="mt-2 text-muted">For leaders who need speed, security and control. A Chief of Staff AI, set up with you. Paid, custom.</p>
          <Link href="/professional" className={`${BTN_QUIET} mt-4`} onClick={() => countEvent(browserStore(), 'choice_professional')}>Talk to us</Link>
        </section>
        <p className="mt-4 text-sm text-muted">Personal fits most people.</p>
        <p className="mt-6 text-sm text-muted">
          Do you write code? <Link href="/pai" className="ts-link">Build an agent with its own rules and public record</Link>.
        </p>
      </main>
    </div>
  );
}
