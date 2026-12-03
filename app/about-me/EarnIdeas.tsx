'use client';

import { useState } from 'react';
import { REPID_ENGINE_URL, engineFetch } from '@/lib/repid-engine';
import { tokenHeader } from '@/lib/agent-gate';

/**
 * The ONE place /about-me sends anything, and only when the person presses the button below.
 * It posts the same text the "Copy with the earning question" button copies to the engine's
 * `/api/v1/llm/complete`, free tier only: no `user_paid_keys`, no agent, nothing registered.
 * Kept out of page.tsx on purpose, so the interview code itself still has no network call
 * (tests/about-me.test.ts holds both halves: none there, exactly one here, behind a click).
 *
 * The answer is shown as plain text in a <pre>. It is never rendered as HTML or Markdown.
 */
export function EarnIdeas({ prompt }: { prompt: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ answer: string; provider: string; model: string; sent: string } | null>(null);

  async function send() {
    // Without an engine address the request would go to this site's own origin. Send nothing instead.
    if (!REPID_ENGINE_URL) { setError('This copy of the site has no engine address, so nothing was sent. The Copy button above still works with any AI.'); return; }
    setBusy(true);
    setError('');
    try {
      const res = await engineFetch(`${REPID_ENGINE_URL}/api/v1/llm/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...tokenHeader() },
        body: JSON.stringify({ prompt, tier_preference: 'tier0_first' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.answer !== 'string' || !data.answer.trim()) {
        // No cause is named unless the engine gave one: it does not say why a provider failed.
        setError(
          data.error === 'daily_cap'
            ? data.message || "That's today's free runs used. It resets tomorrow."
            : data.error === 'verification_required'
              ? 'The free runs for unverified visitors are used up. The Copy button above still works with any AI.'
              : 'No ideas came back: the engine did not run it. Your answers were sent. The Copy button above still works with any AI.',
        );
      } else {
        setResult({ answer: data.answer, provider: String(data.provider ?? 'not named'), model: String(data.model_served ?? data.model ?? 'not named'), sent: prompt });
      }
    } catch {
      setError('Could not reach the engine, so nothing came back. The Copy button above still works with any AI.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-[#ff9f43]/50 p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[#a1a1a1]">Or have TrustShell ask a model for you</h2>
      <p className="mt-2 text-sm text-[#ff9f43]">This one sends your answers off this computer. Nothing above does.</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#a1a1a1]">
        <li>What is sent: the text in the first box plus the earning question. Nothing else, and no key of yours.</li>
        <li>Where: TrustShell&apos;s engine, which passes it to one outside AI model at no cost to you. The result names which one.</li>
        <li>Our engine keeps the first 500 characters you send, and the model&apos;s company can keep its own log. <a className="underline" href="/privacy.html#about-me">What happens to it</a>.</li>
        <li>What comes back is that model&apos;s ideas, unchecked: not advice and not a promise of income.</li>
      </ul>
      <button data-tour="earn-send" className="mt-4 rounded-md border border-[#ff9f43] px-5 py-2 text-sm font-medium disabled:opacity-50" disabled={busy} onClick={() => void send()}>
        {busy ? 'Sending…' : 'Send my answers and get ideas'}
      </button>
      {error && <p role="alert" className="mt-3 text-sm text-[#ff6b6b]">{error}</p>}
      {result && (
        <div className="mt-4">
          <p className="text-xs text-[#a1a1a1]">
            From {result.provider} · {result.model}.
            {result.sent !== prompt && ' You changed your answers since this was made.'}
          </p>
          <pre data-tour="earn-result" className="mt-2 max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-md bg-[#111] p-3 text-xs">{result.answer}</pre>
        </div>
      )}
    </div>
  );
}
