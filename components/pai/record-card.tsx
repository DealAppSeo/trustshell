'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EVENT_WORDS, plainRecord, readPublicRecord, sortWork, type PublicRecord, type SignedReceipt } from '@/lib/pai-receipt';

const day = (iso: string) => iso.slice(0, 10);

/**
 * What this PAI has done that somebody else checked, who checked it, and what kind of work that
 * covers. The score and the history are read from the engine every time; nothing here is a stored
 * number. A new PAI says "No verified work yet" next to its starting number, because the number
 * alone would read as an achievement.
 */
export function RecordCard({ agentId, receipts, onRetry, retrying }: { agentId: string; receipts: SignedReceipt[]; onRetry: () => void; retrying: boolean }) {
  const [rec, setRec] = useState<PublicRecord | null>(null);
  useEffect(() => {
    if (!agentId) return;
    let live = true;
    void readPublicRecord(agentId).then((r) => { if (live) setRec(r); });
    return () => { live = false; };
  }, [agentId, receipts.length]);

  if (!agentId) {
    return (
      <section data-testid="record" className="rounded-lg border border-slate-700 p-4">
        <h2 className="text-lg font-semibold text-white">Public record</h2>
        <p data-testid="record-state" className="mt-1 text-slate-300">No public ID yet. Your PAI is saved in this browser, and everything else on this page works without one.</p>
        <button type="button" className="mt-2 min-h-11 underline" disabled={retrying} onClick={onRetry}>{retrying ? 'Asking the engine…' : 'Try to get one now'}</button>
      </section>
    );
  }
  // readPublicRecord returns no events for a history it could not read whole, so nothing below can be
  // claimed from half of one. Only event types with a known checker are listed as checked work.
  const { checked: work, other } = rec?.state === 'read' ? sortWork(rec.events) : { checked: [], other: 0 };
  const unread = rec?.state === 'read' && !rec.historyRead;
  const verified = receipts.filter((r) => r.receipt.outcome === 'verified');
  return (
    <section data-testid="record" className="rounded-lg border border-slate-700 p-4">
      <h2 className="text-lg font-semibold text-white">Public record</h2>
      {!rec ? <p className="mt-1 text-slate-400">Reading it from the engine…</p>
        : rec.state === 'not-checked' ? <p data-testid="record-state" className="mt-1 text-slate-300">Not read just now: {rec.reason} Nothing is assumed about the score.</p>
        : (
          <>
            {/* A new PAI: no big number and no tier word. "200 probationary" read as a grade to a
                first-time visitor (live walk, 2026-12-05) before they had done anything. */}
            {/* No checked work to list (a new PAI, an unread history, or only changes of an unknown kind):
                the words come from plainRecord, the same function the public page uses, so the two cannot
                disagree. No big number and no tier word: "200 probationary" read as a grade to a first-time
                visitor (live walk, 2026-12-05). Each of its details names the score once; it is wrapped here. */}
            {work.length === 0
              ? (() => {
                const s = plainRecord(rec);
                const [pre, ...post] = s.detail.split(String(rec.score));
                return (
                  <>
                    <p data-testid="record-state" className="mt-1 text-slate-300">{s.headline}</p>
                    <p className="mt-1 text-sm text-slate-400">{pre}{post.length > 0 && <span data-testid="record-score">{rec.score}</span>}{post.join(String(rec.score))}{/* said only for a clean new record: with an unread history or a change of unknown kind it would be a guess */}{s.headline === 'No verified work yet.' && ' It moves only when someone else checks its work.'} We call that score a RepID.</p>
                  </>
                );
              })()
              : (
                <>
                  <p className="mt-1 text-2xl font-bold text-white" data-testid="record-score">{rec.score}<span className="ml-2 text-sm font-normal text-slate-400">RepID score</span></p>
                  <p data-testid="record-state" className="mt-1 text-slate-300">{work.length} piece{work.length === 1 ? '' : 's'} of checked work on the public record.</p>
                </>
              )}
            {work.length > 0 && other > 0 && <p data-testid="record-other" className="mt-1 text-sm text-slate-400">The engine also recorded {other} other score change{other === 1 ? '' : 's'}. This page does not know who checked {other === 1 ? 'it' : 'them'}, so {other === 1 ? 'it is' : 'they are'} not listed as checked work.</p>}
            {work.length > 0 && (
              <ul data-testid="record-events" className="mt-2 space-y-2 text-sm text-slate-200">
                {work.map((e, i) => (
                  <li key={i} className="rounded bg-slate-900 p-2">
                    <span className="font-medium text-white">{EVENT_WORDS[e.type]?.category ?? e.type}</span> · {day(e.at)} · score {e.before} → {e.after}
                    <br /><span className="text-slate-400">Checked by: {EVENT_WORDS[e.type]?.verifier ?? 'not named by the engine'}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

      {receipts.length > 0 && (
        <div className="mt-3">
          <h3 className="font-medium text-white">Receipts from the outside checker</h3>
          <ul data-testid="receipts" className="mt-1 space-y-2 text-sm text-slate-200">
            {receipts.map((s) => (
              <li key={s.receipt.id} className="rounded bg-slate-900 p-2" data-outcome={s.receipt.outcome}>
                <span className="font-medium text-white">Draft correction</span> · {s.receipt.outcome === 'verified' ? 'fixed' : 'not fixed'} · {day(s.receipt.checked_at)}
                <br /><span className="text-slate-400">Checked by: {s.receipt.verifier.id} ({s.receipt.verifier.kind}){s.signed ? ', signed' : ', not signed'}</span>
                <br /><span className="text-slate-400">Evidence: {s.receipt.evidence.dates_caught} unconfirmed date{s.receipt.evidence.dates_caught === 1 ? '' : 's'} in the first draft, {s.receipt.evidence.dates_fixed} fixed in the new one. The receipt holds fingerprints of the texts, not the texts.</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-3 text-sm text-slate-400" data-testid="record-scope">
        What this record can tell someone: {unread && !verified.length ? 'nothing just now, because its history was not read.' : verified.length || work.length ? 'this PAI has corrected drafts that stated dates its person had not confirmed. It says nothing about any other kind of work.' : 'nothing yet. Saving a lesson, finishing the interview or checking a draft in your own browser is private progress and adds nothing here.'}
      </p>
      <p className="mt-2 text-sm text-slate-400">
        <Link className="underline" href={`/passport/${agentId}`} data-testid="record-public">The page other people and agents can check</Link>. It shows this ID, its score and its history. Your answers, drafts and lessons are not on it.
      </p>
      <p className="mt-1 break-all text-xs text-slate-500">ID: <span data-testid="record-id">{agentId}</span></p>
    </section>
  );
}
