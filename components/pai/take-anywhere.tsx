'use client';

import { useState } from 'react';
import { BTN_MAIN, BTN_QUIET, FIELD } from '@/components/onboarding-bar';
import { countEvent } from '@/lib/onboarding';
import { DEFAULT_PARTS, MAX_LESSONS, PARTS, filledParts, paiBrief, readLessons, type Part } from '@/lib/pai-anywhere';
import { addLog, type PaiProfile } from '@/lib/pai-profile';

/**
 * Take the PAI to any AI, and bring back what that AI learned. Both halves run in this browser: the
 * person reads the whole note before copying it, and approves each lesson before it is saved.
 */
export function TakeAnywhere({ profile, keep, store }: { profile: PaiProfile; keep: (p: PaiProfile) => boolean; store: Storage | null }) {
  const [parts, setParts] = useState<Part[]>(DEFAULT_PARTS);
  const [copied, setCopied] = useState('');
  const [back, setBack] = useState('');
  const [found, setFound] = useState<string[] | null>(null);
  const [note, setNote] = useState('');
  const filled = filledParts(profile);
  const brief = paiBrief(profile, parts);
  const full = profile.lessons.length >= MAX_LESSONS;

  async function copy() {
    try { await navigator.clipboard.writeText(brief); setCopied('Copied. Paste it as the first message in a new chat.'); countEvent(store, 'prompt_copied'); }
    catch { setCopied('This browser would not copy it. Select the words above and copy them by hand.'); }
  }
  function save() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([brief], { type: 'text/markdown' }));
    a.download = 'my-pai.md';
    a.click();
    URL.revokeObjectURL(a.href);
    countEvent(store, 'export_click');
  }
  function keepLesson(text: string) {
    const p = { ...profile, lessons: [...profile.lessons, { text, kind: 'note' as const, at: new Date().toISOString() }] };
    const ok = keep(addLog(p, { kind: 'lesson', verdict: '', note: `Lesson approved: ${text}` }));
    setNote(ok ? 'Kept. It is in your note from now on.' : 'This browser would not save it. Download a backup before you leave.');
    setFound((f) => f && f.filter((x) => x !== text));
    countEvent(store, 'lesson_saved');
  }

  return (
    <section data-testid="take-anywhere" className="space-y-4 rounded-lg border border-slate-700 p-4">
      <h2 className="text-lg font-semibold text-white">Use {profile.paiName} in any AI</h2>
      <p className="text-sm text-slate-400">This note tells an AI who you are and how you want to be helped. It works in ChatGPT, Claude, Gemini or an open-source model on your own computer. It is made here and we never receive it. The AI you paste it into will.</p>
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-white">What goes in the note</legend>
        {PARTS.filter((x) => filled.includes(x.id)).map((x) => (
          <label key={x.id} className="flex min-h-11 items-center gap-3 text-sm text-slate-200">
            <input type="checkbox" className="h-5 w-5" checked={parts.includes(x.id)} onChange={(e) => { setCopied(''); setParts(e.target.checked ? [...parts, x.id] : parts.filter((y) => y !== x.id)); }} /> {x.label}
          </label>
        ))}
      </fieldset>
      <pre data-testid="brief" tabIndex={0} aria-label="Your note" className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-3 text-sm text-slate-100">{brief}</pre>
      <button type="button" className={BTN_MAIN} data-testid="copy-brief" onClick={() => void copy()}>Copy the note</button>
      <button type="button" className={BTN_QUIET} data-testid="save-brief" onClick={save}>Save it as a file</button>
      {copied && <p role="status" className="text-sm text-slate-300">{copied}</p>}
      <p className="text-xs text-slate-500">For a coding agent, name the file AGENTS.md or CLAUDE.md. The key for your public ID is never in it.</p>

      <form className="space-y-3 border-t border-slate-700 pt-4" onSubmit={(e) => { e.preventDefault(); setNote(''); setFound(readLessons(back, profile.lessons)); }}>
        <label htmlFor="ta-back" className="block font-medium text-white">Bring back what it learned</label>
        <p className="text-sm text-slate-400">At the end of a chat, ask: What did you learn? Paste the answer here. It stays in this browser, and nothing is saved until you keep it.</p>
        <textarea id="ta-back" rows={3} maxLength={5000} value={back} onChange={(e) => setBack(e.target.value)} className={FIELD} placeholder="LESSON: Ask me for the deadline before you write a plan." />
        <button type="submit" className={BTN_QUIET} disabled={!back.trim()}>Find the lessons</button>
      </form>
      {found && (found.length > 0 ? (
        <ul data-testid="found-lessons" className="space-y-3 text-sm">
          {found.map((text) => (
            <li key={text} className="rounded-lg bg-slate-900 p-3">
              <p className="break-words text-slate-100">{text}</p>
              <div className="flex gap-6">
                <button type="button" className="min-h-11 underline disabled:opacity-50" aria-label={`Keep: ${text}`} disabled={full} onClick={() => keepLesson(text)}>Keep</button>
                <button type="button" className="min-h-11 text-slate-400 underline" aria-label={`Skip: ${text}`} onClick={() => setFound(found.filter((x) => x !== text))}>Skip</button>
              </div>
            </li>
          ))}
        </ul>
      ) : !note && <p role="status" className="text-sm text-slate-300">No new lessons there. I look for lines that start with LESSON: and leave out ones you already have.</p>)}
      {full && <p data-testid="lessons-full" className="text-sm text-amber-200">You have {MAX_LESSONS} lessons, which is the most I can hold. Remove one below to make room.</p>}
      {note && <p role="status" className="text-sm text-slate-300">{note}</p>}
    </section>
  );
}
