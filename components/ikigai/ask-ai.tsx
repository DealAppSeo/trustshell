'use client';

import { useState } from 'react';
import { FIELD, BTN_QUIET } from '@/components/onboarding-bar';
import { tokenHeader } from '@/lib/agent-gate';
import { stuckPrompt, type Answers } from '@/lib/ikigai-path';
import { isCrisis } from '@/lib/onboarding';
import { REPID_ENGINE_URL, engineFetch } from '@/lib/repid-engine';

/**
 * The only place the interview can send an answer anywhere, shown only to someone who left blanks
 * (hasBlanks), and only when they press the button. The free engine route /about-me already uses.
 * The reply is shown as plain text, never as HTML.
 */
export function AskAi({ a, onCrisis }: { a: Answers; onCrisis: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [got, setGot] = useState<{ answer: string; from: string } | null>(null);

  async function send() {
    if (isCrisis(note)) { onCrisis(); return; }
    if (!REPID_ENGINE_URL) { setError('This copy of the site has no engine address, so nothing was sent.'); return; }
    setBusy(true); setError('');
    try {
      const res = await engineFetch(`${REPID_ENGINE_URL}/api/v1/llm/complete`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...tokenHeader() },
        body: JSON.stringify({ prompt: stuckPrompt(a, note), tier_preference: 'tier0_first' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data.answer === 'string' && data.answer.trim()) setGot({ answer: data.answer.trim(), from: String(data.provider ?? 'not named') });
      else setError(data.error === 'daily_cap' ? "That's today's free help used. It resets tomorrow. Asking a friend works today." : 'No ideas came back. Your answers were sent, but nothing was returned. Asking a friend works too.');
    } catch { setError('Could not reach the engine, so nothing came back. Asking a friend works too.'); }
    finally { setBusy(false); }
  }

  return (
    <section className="rounded-xl border border-slate-700 bg-slate-950/90 p-4" data-testid="ask-ai">
      <h2 className="text-lg font-semibold text-white">You left a blank. Want ideas?</h2>
      <p className="mt-2 text-sm text-slate-300">This is the one part that uses an AI. It is optional.</p>
      <label htmlFor="stuck" className="mt-3 block text-slate-200">What are you stuck on?</label>
      <textarea id="stuck" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={`${FIELD} mt-2`} placeholder="For example: nobody asks me for anything." />
      <p className="mt-2 text-sm text-slate-400">Pressing the button sends this box and your typed answers to our engine, which passes them to one outside AI model. Our engine does not keep them, but that model&apos;s company can. <a className="underline" href="/privacy.html#ikigai">What happens to it</a></p>
      <button type="button" className={`${BTN_QUIET} mt-3`} disabled={busy} onClick={() => void send()}>{busy ? 'Asking…' : 'Ask an AI for ideas'}</button>
      {error && <p role="alert" className="mt-3 text-sm text-red-200">{error}</p>}
      {got && (
        <div className="mt-4" role="status">
          <p className="text-sm text-slate-400">From an AI model at {got.from}. Nobody has checked it, so keep only what is true.</p>
          <pre data-testid="ai-ideas" className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-3 font-sans text-sm leading-relaxed text-slate-100">{got.answer}</pre>
        </div>
      )}
    </section>
  );
}
