'use client';

import { useState } from 'react';
import { BTN_MAIN, BTN_QUIET, FIELD } from '@/components/onboarding-bar';
import {
  MAX_CONTEXT, MAX_DRAFT, MAX_LESSON, VERDICT_WORD, checkDraft, lessonApplied, promptWithLessons, suggestLesson, DATES_LESSON,
  type Applied, type CheckResult, type Verdict,
} from '@/lib/pai-check';
import { addLog, type PaiProfile } from '@/lib/pai-profile';
import { VERIFIER_ON, verifyCorrection, type SignedReceipt, type Verified } from '@/lib/pai-receipt';

const TONE: Record<Verdict, string> = { pass: 'border-emerald-500/60 text-emerald-200', veto: 'border-red-500/60 text-red-200', 'not-checked': 'border-slate-600 text-slate-200' };

function Stamp({ id, verdict, summary, scope }: { id: string; verdict: Verdict; summary: string; scope?: string }) {
  return (
    <div data-testid={id} data-verdict={verdict} role="status" className={`rounded-lg border p-4 ${TONE[verdict]}`}>
      <p className="text-xl font-bold">{VERDICT_WORD[verdict]}</p>
      <p className="mt-1 text-sm text-slate-200">{summary}</p>
      {scope && <p className="mt-2 text-xs text-slate-400">What was checked: {scope}</p>}
      {verdict === 'not-checked' && <p className="mt-1 text-xs text-slate-400">Not checked is never a pass.</p>}
    </div>
  );
}

/**
 * Check one draft against the context the person pastes, keep a lesson if they approve it, carry
 * the lesson into a prompt they can read before copying, and check the answer they bring back.
 *
 * The check runs in this browser (lib/pai-check.ts) and sends nothing. Only the last button, drawn
 * when the outside checker is switched on, sends text anywhere, and it says so on its face.
 * Whatever fails, the two boxes keep what was typed.
 */
export function DraftCheck({ profile, keep, agent, onReceipt }: {
  profile: PaiProfile;
  keep: (p: PaiProfile) => boolean;
  agent: { id: string; apiKey?: string } | null;
  onReceipt: (r: SignedReceipt) => void;
}) {
  const [draft, setDraft] = useState('');
  const [context, setContext] = useState('');
  const [result, setResult] = useState<CheckResult | null>(null);
  const [checked, setChecked] = useState({ draft: '', context: '' });
  const [lesson, setLesson] = useState('');
  const [offer, setOffer] = useState(false);
  const [task, setTask] = useState('');
  const [copied, setCopied] = useState('');
  const [revised, setRevised] = useState('');
  const [applied, setApplied] = useState<Applied | null>(null);
  const [outside, setOutside] = useState<Verified | null>(null);
  const [busy, setBusy] = useState(false);

  const dates = profile.lessons.find((l) => l.kind === 'dates');
  const preview = promptWithLessons(task, profile.lessons, checked.context);
  const ai = profile.ais.find((a) => a !== 'None yet' && a !== 'Other');

  function run() {
    const r = checkDraft(draft, context);
    setResult(r); setChecked({ draft, context }); setApplied(null); setOutside(null); setRevised(''); setCopied('');
    const s = suggestLesson(r);
    setOffer(!!s && !dates); setLesson(s ?? '');
    setTask(`Rewrite this draft. Use only what I know for sure.\n\nDraft:\n${draft.trim()}`);
    keep(addLog(profile, { kind: 'check', verdict: r.verdict, note: `Dates check on a draft: ${VERDICT_WORD[r.verdict]}.` }));
  }

  function saveLesson() {
    const text = lesson.trim().slice(0, MAX_LESSON);
    if (!text) return;
    // Edited words are still the dates lesson while they talk about dates; anything else is a note with no test.
    const kind = /\b(date|deadline|day|time|when)\b/i.test(text) ? 'dates' as const : 'note' as const;
    const p = { ...profile, lessons: [...profile.lessons, { text, kind, at: new Date().toISOString() }].slice(-10) };
    keep(addLog(p, { kind: 'lesson', verdict: '', note: `Lesson approved: ${text}` }));
    setOffer(false);
  }

  async function copy() {
    try { await navigator.clipboard.writeText(preview); setCopied('Copied. Paste it into ' + (ai ?? 'the AI you use') + ', then bring the answer back here.'); }
    catch { setCopied('This browser would not copy it. Select the text above and copy it by hand.'); }
  }

  function recheck() {
    if (!result) return;
    const a = lessonApplied({ kind: dates?.kind ?? 'dates' }, result, revised, checked.context);
    setApplied(a); setOutside(null);
    keep(addLog(profile, { kind: 'applied', verdict: a.verdict, note: `New draft checked against the lesson: ${VERDICT_WORD[a.verdict]}.` }));
  }

  async function askOutside() {
    if (!agent) return;
    setBusy(true);
    const v = await verifyCorrection(agent, checked.draft, revised, checked.context);
    setBusy(false); setOutside(v);
    if (v.state === 'receipt') onReceipt(v.signed);
  }

  return (
    <section data-testid="draft-check" className="space-y-4 rounded-lg border border-slate-700 p-4">
      <h2 className="text-lg font-semibold text-white">Check one draft</h2>
      <p className="text-sm text-slate-400">Paste something an AI wrote for you, and what you know for sure. I look for dates and deadlines the draft states that your facts do not. This runs in your browser. Nothing is sent.</p>
      <div>
        <label htmlFor="dc-draft" className="mb-1 block font-medium text-white">The draft</label>
        <textarea id="dc-draft" rows={4} maxLength={MAX_DRAFT} value={draft} onChange={(e) => setDraft(e.target.value)} className={FIELD} placeholder="For example: Thanks for the call. I will send the report by March 14." />
      </div>
      <div>
        <label htmlFor="dc-context" className="mb-1 block font-medium text-white">What you know for sure</label>
        <textarea id="dc-context" rows={3} maxLength={MAX_CONTEXT} value={context} onChange={(e) => setContext(e.target.value)} className={FIELD} placeholder="For example: We spoke on Tuesday. I promised a report. No date was agreed." />
      </div>
      <button type="button" className={BTN_MAIN} disabled={!draft.trim()} onClick={run}>Check it</button>

      {result && (
        <div className="space-y-4">
          <Stamp id="verdict" verdict={result.verdict} summary={result.summary} scope={result.scope} />
          {(result.unconfirmed.length > 0 || result.confirmed.length > 0 || result.flagged.length > 0) && (
            <ul data-testid="evidence" className="space-y-1 text-sm text-slate-300">
              {result.unconfirmed.map((h, i) => <li key={`u${i}`}><span className="text-red-300">Not in your facts:</span> &quot;{h.text}&quot;, in &quot;{h.sentence}&quot;</li>)}
              {result.flagged.map((h, i) => <li key={`f${i}`}><span className="text-amber-300">Marked unconfirmed:</span> &quot;{h.text}&quot;</li>)}
              {result.confirmed.map((h, i) => <li key={`c${i}`}><span className="text-emerald-300">In your facts:</span> &quot;{h.text}&quot;</li>)}
            </ul>
          )}

          {offer && (
            <div data-testid="lesson-offer" className="space-y-2 rounded-lg bg-slate-900 p-3">
              <label htmlFor="dc-lesson" className="block font-medium text-white">A rule to give your AI next time. Change the words if you like.</label>
              <textarea id="dc-lesson" rows={3} maxLength={MAX_LESSON} value={lesson} onChange={(e) => setLesson(e.target.value)} className={FIELD} />
              <button type="button" className={BTN_MAIN} disabled={!lesson.trim()} onClick={saveLesson}>Save this lesson</button>
              <button type="button" className={BTN_QUIET} onClick={() => setOffer(false)}>No thanks</button>
            </div>
          )}

          {result.verdict === 'veto' && !offer && (
            <div data-testid="reuse" className="space-y-3">
              <label htmlFor="dc-task" className="block font-medium text-white">Ask your AI again, with your lessons</label>
              <textarea id="dc-task" rows={3} maxLength={MAX_DRAFT + 200} value={task} onChange={(e) => setTask(e.target.value)} className={FIELD} />
              <p className="text-sm text-slate-400">This is exactly what will be copied. It holds your draft, your facts and {profile.lessons.length === 1 ? 'the 1 lesson' : `the ${profile.lessons.length} lessons`} you approved, and nothing else.</p>
              <pre data-testid="prompt-preview" className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-900 p-3 text-sm text-slate-100">{preview}</pre>
              <button type="button" className={BTN_MAIN} data-testid="copy-prompt" disabled={!task.trim()} onClick={() => void copy()}>Copy prompt with my lessons</button>
              {copied && <p role="status" data-testid="copied" className="text-sm text-slate-300">{copied}</p>}

              <label htmlFor="dc-revised" className="block font-medium text-white">Bring the new answer back</label>
              <textarea id="dc-revised" rows={4} maxLength={MAX_DRAFT} value={revised} onChange={(e) => setRevised(e.target.value)} className={FIELD} placeholder="Paste what your AI wrote this time." />
              <button type="button" className={BTN_MAIN} disabled={!revised.trim()} onClick={recheck}>Did it use the lesson?</button>
            </div>
          )}

          {applied && <Stamp id="applied" verdict={applied.verdict} summary={applied.summary} scope={result.scope} />}

          {applied?.verdict === 'pass' && (
            <div data-testid="outside" className="space-y-2 text-sm">
              {!VERIFIER_ON || !agent ? (
                <p className="text-slate-300" data-testid="private-only">Kept as private progress on this device. That check was your own browser&apos;s, so your public record did not change. Earned trust needs a checker you do not control{agent ? ', and that is not switched on yet.' : ', and your PAI has no public ID yet.'}</p>
              ) : !outside ? (
                <>
                  <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void askOutside()}>{busy ? 'Asking…' : 'Ask the outside checker'}</button>
                  <p className="text-slate-400">This sends both drafts and your facts to our engine, which repeats the check. It keeps fingerprints of them, not the words.</p>
                </>
              ) : outside.state === 'not-checked' ? (
                <Stamp id="outside-result" verdict="not-checked" summary={`${outside.reason} Your work is still here, and nothing was added to your public record.`} />
              ) : (
                <div data-testid="outside-result" data-verdict={outside.signed.receipt.outcome} className="rounded-lg border border-emerald-500/60 p-3 text-slate-200">
                  <p className="font-semibold text-white">{outside.signed.receipt.outcome === 'verified' ? 'The outside checker agrees: the new draft fixed it.' : 'The outside checker does not agree that the new draft fixed it.'}</p>
                  <p className="mt-1">{outside.score.applied ? `Your public record changed by ${outside.score.delta > 0 ? '+' : ''}${outside.score.delta}.` : `Your score did not change. ${outside.score.reason}`}</p>
                  <p className="mt-1 text-slate-400">The receipt is saved below{outside.signed.signed ? '' : ', unsigned: the engine had no signing key, so nobody else can verify it'}.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {!profile.lessons.length && !offer && !result && <p className="text-xs text-slate-500">A first lesson people often keep: &quot;{DATES_LESSON}&quot;</p>}
    </section>
  );
}
