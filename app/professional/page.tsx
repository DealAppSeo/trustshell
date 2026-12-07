'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BTN_MAIN, FIELD, OnboardingBar } from '@/components/onboarding-bar';
import { COMMONS_URL, SIGNUP_TABLE } from '@/components/gateway-join';
import { createClient } from '@/lib/supabase';
import { MAX_PRO_NOTE, PRO_MAIL_PATH, PRO_SENT_KEY, REF_KEY, ackWasSent, browserStore, countEvent, proLeadRow } from '@/lib/onboarding';
import { REPID_ENGINE_URL } from '@/lib/repid-engine';

type Status = 'idle' | 'sending' | 'saved' | 'failed';

/**
 * Professional enquiry: a name, a work email, one optional line. It is saved to the same signup
 * table /gateway uses (no triggers, so nothing is mailed by the database). There is no automatic
 * reply and no alert yet: both need a mail provider the owner has not chosen, so the page promises
 * neither and gives no reply time. A failure is never shown as saved.
 */
export default function ProfessionalPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [mailed, setMailed] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    let ref: string | null = null;
    let already = '';
    try { ref = localStorage.getItem(REF_KEY); already = localStorage.getItem(PRO_SENT_KEY) ?? ''; } catch { /* blocked storage */ }
    const row = proLeadRow({ name, email, note, ref });
    if (!row) return;
    // The same address from the same browser is one enquiry, however many times Send is pressed.
    if (already === row.email) { setStatus('saved'); return; }
    setStatus('sending');
    try {
      const { error } = await createClient().from(SIGNUP_TABLE).insert(row);
      if (error) throw new Error('refused');
      try { localStorage.setItem(PRO_SENT_KEY, row.email); } catch { /* blocked storage */ }
      countEvent(browserStore(), 'professional_lead_received');
      setStatus('saved');
      // The record above is what counts. The confirmation email is extra: if the engine is off, slow or
      // in test mode, the page keeps saying no email was sent, which is then true.
      if (REPID_ENGINE_URL) {
        try {
          const res = await fetch(`${REPID_ENGINE_URL}${PRO_MAIL_PATH}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
            body: JSON.stringify({ name: row.metadata.name, email: row.email, note: row.metadata.note ?? '', ref: row.metadata.ref ?? null }),
          });
          if (res.ok && ackWasSent(await res.json())) setMailed(true);
        } catch { /* no email went out; the page already says so */ }
      }
    } catch {
      countEvent(browserStore(), 'professional_lead_failed');
      setStatus('failed');
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <OnboardingBar />
      <main className="mx-auto max-w-xl px-4 pb-10 pt-6">
        <h1 className="text-3xl font-bold text-white">Tell us what you&apos;d like help with.</h1>
        <p className="mt-2 text-slate-300">Professional AI is set up with you. Sean Goodwin reads these himself.</p>
        {status === 'saved' ? (
          <div data-testid="pro-saved" role="status" className="mt-6 rounded-xl border border-emerald-700 bg-emerald-950/40 p-4 text-emerald-100">
            <p>Saved. Thank you, {name.trim() || 'and welcome'}.</p>
            {mailed
              ? <p data-testid="pro-mailed" className="mt-2 text-sm">If this is your first note today, a short confirmation email is on its way. If you do not see it, check your spam folder.</p>
              : <p data-testid="pro-not-mailed" className="mt-2 text-sm">No automatic email is sent yet, so do not wait for one. We will write to the address you gave.</p>}
            <Link href="/my-pai" className="mt-3 block underline">While you wait, try the free Personal AI</Link>
            <a href={COMMONS_URL} target="_blank" rel="noopener noreferrer" className="mt-2 block underline">Or help build it: ideas and pull requests are welcome at trust-commons on GitHub</a>
          </div>
        ) : (
          <form onSubmit={submit} data-testid="pro-form" className="mt-6 space-y-4">
            <div>
              <label htmlFor="pro-name" className="mb-1 block text-sm font-medium text-white">Your name</label>
              <input id="pro-name" required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />
            </div>
            <div>
              <label htmlFor="pro-email" className="mb-1 block text-sm font-medium text-white">Work email</label>
              <input id="pro-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} placeholder="you@company.com" />
            </div>
            <div>
              <label htmlFor="pro-note" className="mb-1 block text-sm font-medium text-white">What&apos;s the first thing you&apos;d hand off? (optional)</label>
              <input id="pro-note" maxLength={MAX_PRO_NOTE} value={note} onChange={(e) => setNote(e.target.value)} className={FIELD} />
            </div>
            <p className="text-sm text-slate-400">We store what you send here and use it only to write to you about TrustShell. Don&apos;t include anything private.</p>
            <button type="submit" className={BTN_MAIN} disabled={status === 'sending'}>{status === 'sending' ? 'Sending…' : 'Send'}</button>
            {status === 'failed' && (
              <p data-testid="pro-failed" role="alert" className="text-sm text-red-300">Not saved. Nothing reached us. Please try again in a minute.</p>
            )}
          </form>
        )}
      </main>
    </div>
  );
}
