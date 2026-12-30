'use client';

/**
 * Carry chosen context out of TrustShell, as a file you keep.
 *
 * WHERE THIS LIVES, AND WHY IT IS A COMPONENT. docs/MEMORY_AND_DATA_CHOICES.md section 2.8 puts
 * this surface on `/my-pai` and `/pai`, both of which are live product. A panel keeps the diff on
 * those pages to one import and one line, and mounting it on the second one later is another line.
 * It was briefly a standalone `/memory` page, which section 2.8 does not name; Sean moved it here
 * on 2026-12-30.
 *
 * WHAT IT IS NOT. The file it writes cannot enforce anything. It is a carrier. Every rule in this
 * system is enforced server-side -- the engine refuses to mint a host-paid offer while the
 * allowance is closed, refuses a redemption whose question hash does not match, and consumes an
 * approval on first use. A Markdown file cannot refuse. Do not describe the export as a control.
 *
 * WHAT IT IS FOR. The same context, in your hands, in a format any assistant reads, with nothing in
 * it you did not switch on. lib/memory-choice.ts holds the records in this tab's memory only: no
 * network, no localStorage, no disk until you press save.
 *
 * OFF UNLESS `NEXT_PUBLIC_MEMORY_CHOICE` IS "on", and it renders NOTHING when off -- not an
 * explanation, not an empty box. That is what makes mounting it on a live page safe, and it is also
 * why its copy is not yet a public claim: section 2.8 reserves each public sentence for Sean, one
 * item at a time, and nothing here is published until he turns the flag on.
 *
 * Every `data-testid` carries an `mc-` prefix. /my-pai already uses `note`, `download`, `delete-all`
 * and `memory`; an unprefixed name here would have collided with the first of those, and the next
 * name added on either side would have been a coin toss.
 */

import { useMemo, useState } from 'react';

import {
  createMemorySession,
  memoryChoiceEnabled,
  type AddResult,
  type Format,
  type MemoryKind,
} from '../lib/memory-choice';
import { FIELD } from './onboarding-bar';

const KINDS: { kind: MemoryKind; label: string; hint: string }[] = [
  { kind: 'input', label: 'What you told it', hint: 'your own words' },
  { kind: 'query', label: 'What it asked others', hint: 'the question sent on' },
  { kind: 'answer', label: 'What came back', hint: "another model's reply" },
  { kind: 'output', label: 'What it told you', hint: 'the reply you read' },
];

const WHY: Record<AddResult, string> = {
  kept: 'Kept.',
  off: 'This is switched off.',
  'switched-off': 'Not kept — that kind is switched off above.',
  crisis: 'Not kept. Some messages are never offered for saving.',
  refused: 'Not kept — it looked like a credential, so the whole entry was refused rather than trimmed.',
  empty: 'Not kept — nothing was left after scrubbing.',
};

export default function MemoryChoicePanel() {
  const enabled = memoryChoiceEnabled();
  const session = useMemo(() => createMemorySession({ enabled }), [enabled]);

  const [kind, setKind] = useState<MemoryKind>('input');
  const [text, setText] = useState('');
  const [format, setFormat] = useState<Format>('markdown');
  const [on, setOn] = useState<Record<MemoryKind, boolean>>({
    input: false, query: false, answer: false, output: false,
  });
  const [note, setNote] = useState('');
  const [tick, setTick] = useState(0);
  const [confirmed, setConfirmed] = useState(false);

  const preview = useMemo(() => session.preview(format), [session, format, tick]);
  const kept = useMemo(() => session.list(), [session, tick]);

  // After every hook, so the hook order never changes. Renders nothing at all when off.
  if (!enabled) return null;

  // EVERY mutation of `session` must bump `tick`, and must clear the tick-box.
  // `session` is a stable object, so React cannot see inside it: the memoised preview recomputes
  // only when `tick` changes. Miss it once and the preview shows the old set while download()
  // returns the new one, so the saved file disagrees with the preview the person confirmed -- the
  // one thing this panel exists to prevent.
  //
  // Found 2026-12-30 by a reviewer, in toggle(): it called setSwitch and cleared the tick-box but
  // never bumped `tick`. Switching a kind ON left its entries out of the preview and IN the file.
  // Two of the three mutation sites had remembered; one had not. Funnelling every mutation through
  // here is why the next handler cannot forget -- a call site that must remember a second step is a
  // defect waiting for its turn.
  const mutate = <T,>(fn: () => T): T => {
    const out = fn();
    setConfirmed(false);
    setTick((n) => n + 1);
    return out;
  };

  const toggle = (k: MemoryKind) => {
    const next = !on[k];
    setOn({ ...on, [k]: next });
    mutate(() => session.setSwitch(k, next));
  };

  const keep = () => {
    const r = mutate(() => session.add({ kind, text }));
    setNote(WHY[r]);
    if (r === 'kept') setText('');
  };

  const save = () => {
    const file = session.download(format);
    if (!file) return;
    const url = URL.createObjectURL(new Blob([file.content], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <details data-testid="mc-panel" className="rounded-lg border border-border p-4">
      <summary className="min-h-11 cursor-pointer font-medium text-foreground">
        Take chosen context to another assistant
      </summary>

      <p className="mt-1 text-xs text-muted" data-testid="mc-not-a-control">
        A carrier, not a rule. It records what you chose to keep; it cannot stop an assistant doing
        anything. Rules are enforced by the engine, not by a file.
      </p>
      <p className="mt-1 text-xs text-muted">
        Nothing is kept unless you switch it on, and nothing leaves this tab until you press save —
        no server, no browser storage. Close the tab and it is gone.
      </p>

      <ul className="mt-3 space-y-2">
        {KINDS.map(({ kind: k, label, hint }) => (
          <li key={k}>
            <label className="flex items-center gap-3 text-sm text-foreground">
              <input type="checkbox" checked={on[k]} onChange={() => toggle(k)} data-testid={`mc-switch-${k}`} />
              <span>{label} <span className="text-muted">— {hint}</span></span>
            </label>
          </li>
        ))}
      </ul>

      <div className="mt-3 space-y-2 text-sm">
        <select className={FIELD} value={kind} onChange={(e) => setKind(e.target.value as MemoryKind)} data-testid="mc-kind">
          {KINDS.map(({ kind: k, label }) => <option key={k} value={k}>{label}</option>)}
        </select>
        <textarea className={FIELD} rows={3} value={text} onChange={(e) => setText(e.target.value)} data-testid="mc-text" />
        <button type="button" className="min-h-11 underline" onClick={keep} data-testid="mc-keep">Keep this</button>
        {note && <p className="text-xs text-muted" data-testid="mc-note">{note}</p>}
      </div>

      <p className="mt-3 text-xs text-muted">
        Exactly what the file will say — this is the file, not a summary of it.{' '}
        {kept.length} entr{kept.length === 1 ? 'y' : 'ies'}.
      </p>
      <div className="mt-2 flex gap-3 text-sm">
        {(['markdown', 'json'] as Format[]).map((f) => (
          <label key={f} className="flex items-center gap-2 text-foreground">
            <input
              type="radio"
              name="mc-format"
              checked={format === f}
              onChange={() => { setFormat(f); setConfirmed(false); }}
              data-testid={`mc-format-${f}`}
            />
            {f}
          </label>
        ))}
      </div>
      <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded border border-border p-3 text-xs text-foreground" data-testid="mc-preview">
        {preview || 'Nothing switched on, or nothing kept yet.'}
      </pre>

      <label className="mt-3 flex items-start gap-3 text-sm text-foreground">
        <input type="checkbox" checked={confirmed} onChange={() => setConfirmed(!confirmed)} disabled={!preview} data-testid="mc-confirm" />
        <span>I have read the text above and want it saved to my device.</span>
      </label>
      <div className="mt-3 flex flex-wrap gap-4 text-sm">
        <button type="button" className="min-h-11 underline disabled:opacity-50" onClick={save} disabled={!confirmed || !preview} data-testid="mc-save">
          Save to my device
        </button>
        <button type="button" className="min-h-11 text-muted underline" onClick={() => mutate(() => session.forget())} data-testid="mc-forget">
          Forget everything
        </button>
      </div>
    </details>
  );
}
