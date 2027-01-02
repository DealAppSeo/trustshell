'use client';

import Link from 'next/link';
import { useState } from 'react';

const MENU = [
  { href: '/what-is-trustshell', label: 'What is TrustShell' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/privacy.html', label: 'How my data is used' },
  { href: '/get-pai', label: 'Get my PAI' },
  { href: '/professional', label: 'Talk to a human' },
  { href: '/developers', label: 'For developers' },
];

/**
 * The one top bar of the plain-language path: name, back, where you are, menu. No forward button:
 * "Tell me more" is the way forward. Back is the browser's own history and is never intercepted.
 * In the new look the site header above already carries the menu, so this row is only Back and the step count.
 */
export function OnboardingBar({ step, of, onBack }: { step?: number; of?: number; onBack?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-10 border-b border-slate-800 bg-slate-950/95 paper:static paper:border-0 paper:bg-transparent">
      <div className="mx-auto flex max-w-xl items-center justify-between px-4 paper:w-[min(640px,89%)] paper:max-w-none paper:px-0">
        <button type="button" data-testid="bar-back" onClick={onBack ?? (() => window.history.back())} className="min-h-11 min-w-11 text-left text-sm text-slate-300 paper:text-base paper:text-foreground">
          ← Back
        </button>
        <Link href="/what-is-trustshell" className="font-semibold text-white paper:hidden">TrustShell</Link>
        <button type="button" data-testid="bar-menu" aria-expanded={open} aria-controls="onboarding-menu" onClick={() => setOpen((o) => !o)} className="min-h-11 min-w-11 text-right text-sm text-slate-300 paper:hidden">
          Menu
        </button>
      </div>
      {step && of ? (
        <div className="mx-auto max-w-xl px-4 pb-2 paper:w-[min(640px,89%)] paper:max-w-none paper:px-0 paper:pb-3" role="progressbar" aria-label={`Step ${step} of ${of}`} aria-valuemin={1} aria-valuemax={of} aria-valuenow={step}>
          <div className="h-1 rounded bg-slate-800 paper:bg-(--tint)"><div className="h-1 rounded bg-amber-500 paper:bg-(--button)" style={{ width: `${(step / of) * 100}%` }} /></div>
          <p className="mt-1 text-xs text-slate-500 paper:text-sm paper:text-muted">{step} of {of}</p>
        </div>
      ) : null}
      {open && (
        <nav id="onboarding-menu" aria-label="More" className="mx-auto max-w-xl border-t border-slate-800 px-4 py-2 paper:w-[min(640px,89%)] paper:max-w-none paper:border-border paper:px-0">
          <ul>
            {MENU.map((m) => (
              <li key={m.href}><a href={m.href} className="block min-h-11 py-3 text-slate-200 paper:text-foreground">{m.label}</a></li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  );
}

export const BTN_MAIN = 'block w-full min-h-12 rounded-lg bg-amber-500 px-5 py-3 text-center text-base font-semibold text-slate-950 disabled:opacity-50 paper:rounded-[40px] paper:bg-(--button) paper:text-(--button-ink) paper:hover:bg-(--button-hover)';
export const BTN_QUIET = 'block w-full min-h-12 rounded-lg border border-slate-600 px-5 py-3 text-center text-base font-medium text-slate-100 disabled:opacity-50 paper:rounded-[40px] paper:border-(--line-strong) paper:font-semibold paper:text-foreground paper:hover:bg-(--tint)';
export const FIELD = 'w-full min-h-11 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/60 paper:border-(--line-strong) paper:bg-card paper:text-foreground paper:placeholder:text-muted';
