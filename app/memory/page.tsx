'use client';

/**
 * Carry your own context out of TrustShell, as a file you keep.
 *
 * WHAT THIS PAGE IS NOT. The file it writes cannot enforce anything. It is a carrier. Every rule
 * in this system is enforced server-side -- the engine refuses to mint a host-paid offer while the
 * allowance is closed, refuses a redemption whose question hash does not match, and consumes an
 * approval on first use. A Markdown file cannot refuse. Do not describe the export as a control.
 *
 * WHAT IT IS FOR. The same context, in your hands, in a format any assistant reads, with nothing
 * in it you did not switch on. lib/memory-choice.ts holds the records in this tab's memory only:
 * no network, no localStorage, no disk until you press the download.
 *
 * Off unless NEXT_PUBLIC_MEMORY_CHOICE is "on". When the flag is off this page says so and does
 * nothing, so shipping it changes nothing in production.
 */

import { useMemo, useState } from 'react';
import {
  createMemorySession,
  memoryChoiceEnabled,
  type AddResult,
  type Format,
  type MemoryKind,
} from '../../lib/memory-choice';

const KINDS: { kind: MemoryKind; label: string; hint: string }[] = [
  { kind: 'input', label: 'What you told it', hint: 'your own words' },
  { kind: 'query', label: 'What it asked others', hint: 'the question sent on' },
  { kind: 'answer', label: 'What came back', hint: "another model's reply" },
  { kind: 'output', label: 'What it told you', hint: 'the reply you read' },
];

const WHY: Record<AddResult, string> = {
  kept: 'Kept.',
  off: 'This page is switched off.',
  'switched-off': 'Not kept — that kind is switched off above.',
  crisis: 'Not kept. Some messages are never offered for saving.',
  refused: 'Not kept — it looked like a credential, so the whole entry was refused rather than trimmed.',
  empty: 'Not kept — nothing was left after scrubbing.',
};

export default function MemoryPage() {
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

  if (!enabled) {
    return (
      <div className="min-h-screen bg-background">
        <main className="mx-auto max-w-2xl px-6 py-16" data-testid="memory-off">
          <h1 className="text-2xl font-semibold text-foreground">Not switched on</h1>
          <p className="mt-4 text-base text-muted">
            Carrying your context out is being built. This page does nothing until it is switched on.
          </p>
        </main>
      </div>
    );
  }

  // EVERY mutation of `session` must bump `tick`, and must clear the tick-box.
  // `session` is a stable object, so React cannot see inside it: the memoised
  // preview recomputes only when `tick` changes. Miss it once and the preview
  // shows the old set while download() returns the new one, so the saved file
  // disagrees with the preview the person confirmed -- the one thing this page
  // exists to prevent.
  //
  // Found 2026-12-30 by a reviewer, in toggle(): it called setSwitch and
  // cleared the tick-box but never bumped `tick`. Switching a kind ON left its
  // entries out of the preview and IN the file. Two of the three mutation sites
  // had remembered; one had not. Funnelling every mutation through here is why
  // the next handler cannot forget -- a call site that must remember a second
  // step is a defect waiting for its turn.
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
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-2xl px-6 py-16" data-testid="memory-page">
        <h1 className="text-2xl font-semibold text-foreground">Take your context with you</h1>
        <p className="mt-3 text-base text-muted">
          Nothing is kept unless you switch it on. Nothing leaves this tab until you press save —
          no server, no browser storage. Close the tab and it is gone.
        </p>
        <p className="mt-3 text-sm text-muted" data-testid="not-a-control">
          The file is a carrier, not a rule. It records what you chose to keep; it cannot stop an
          assistant doing anything. Rules are enforced by the engine, not by a file.
        </p>

        <h2 className="mt-10 text-lg font-semibold text-foreground">1. What may be kept</h2>
        <ul className="mt-3 space-y-2">
          {KINDS.map(({ kind: k, label, hint }) => (
            <li key={k}>
              <label className="flex items-center gap-3 text-base text-foreground">
                <input
                  type="checkbox"
                  checked={on[k]}
                  onChange={() => toggle(k)}
                  data-testid={`switch-${k}`}
                />
                <span>{label} <span className="text-muted">— {hint}</span></span>
              </label>
            </li>
          ))}
        </ul>

        <h2 className="mt-10 text-lg font-semibold text-foreground">2. Add something</h2>
        <div className="mt-3 space-y-3">
          <select
            className="rounded border border-border bg-background px-3 py-2 text-base text-foreground"
            value={kind}
            onChange={(e) => setKind(e.target.value as MemoryKind)}
            data-testid="kind"
          >
            {KINDS.map(({ kind: k, label }) => <option key={k} value={k}>{label}</option>)}
          </select>
          <textarea
            className="w-full rounded border border-border bg-background px-3 py-2 text-base text-foreground"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            data-testid="text"
          />
          <button
            className="rounded border border-border px-4 py-2 text-base text-foreground"
            onClick={keep}
            data-testid="keep"
          >
            Keep this
          </button>
          {note && <p className="text-sm text-muted" data-testid="note">{note}</p>}
        </div>

        <h2 className="mt-10 text-lg font-semibold text-foreground">
          3. Exactly what the file will say
        </h2>
        <p className="mt-2 text-sm text-muted">
          This is the file, not a summary of it. {kept.length} entr{kept.length === 1 ? 'y' : 'ies'}.
        </p>
        <div className="mt-3 flex gap-3">
          {(['markdown', 'json'] as Format[]).map((f) => (
            <label key={f} className="flex items-center gap-2 text-base text-foreground">
              <input
                type="radio"
                name="format"
                checked={format === f}
                onChange={() => { setFormat(f); setConfirmed(false); }}
                data-testid={`format-${f}`}
              />
              {f}
            </label>
          ))}
        </div>
        <pre
          className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded border border-border p-3 text-sm text-foreground"
          data-testid="preview"
        >
          {preview || 'Nothing switched on, or nothing kept yet.'}
        </pre>

        <h2 className="mt-10 text-lg font-semibold text-foreground">4. Save it, or drop it</h2>
        <label className="mt-3 flex items-start gap-3 text-base text-foreground">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={() => setConfirmed(!confirmed)}
            disabled={!preview}
            data-testid="confirm"
          />
          <span>I have read the text above and want it saved to my device.</span>
        </label>
        <div className="mt-4 flex gap-3">
          <button
            className="rounded border border-border px-4 py-2 text-base text-foreground disabled:opacity-50"
            onClick={save}
            disabled={!confirmed || !preview}
            data-testid="save"
          >
            Save to my device
          </button>
          <button
            className="rounded border border-border px-4 py-2 text-base text-foreground"
            onClick={() => mutate(() => session.forget())}
            data-testid="forget"
          >
            Forget everything
          </button>
        </div>
      </main>
    </div>
  );
}
