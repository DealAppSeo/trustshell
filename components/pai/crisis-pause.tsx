import { BTN_QUIET, OnboardingBar } from '@/components/onboarding-bar';

/** Shown instead of the page when an answer sounds like someone is in danger. Nothing is saved or sent first. */
export function CrisisPause({ onBack }: { onBack: () => void }) {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <OnboardingBar />
      <main className="mx-auto max-w-xl px-4 pt-6" data-testid="crisis-pause" role="alert">
        <h1 className="text-2xl font-bold text-white">Let&apos;s stop here for a moment.</h1>
        <p className="mt-3 text-lg text-slate-200">I&apos;m an AI, not a counsellor. If you are thinking about hurting yourself, please talk to a person now.</p>
        <p className="mt-3 text-lg text-slate-200">In the United States, call or text <a className="underline" href="tel:988">988</a> (Suicide and Crisis Lifeline), any time. Elsewhere, call your local emergency number.</p>
        <button type="button" className={`${BTN_QUIET} mt-6`} onClick={onBack}>I&apos;m okay, go back</button>
      </main>
    </div>
  );
}
