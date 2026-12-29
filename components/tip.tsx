'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { PLAIN, type PlainWord } from '@/lib/plain-words';

/**
 * A word with a short plain explanation behind it. A mouse opens it by resting on the word, a finger
 * or a keyboard by pressing it; Escape, moving away or tapping elsewhere closes it. The live region reads it out. The words are in lib/plain-words.ts.
 * On a phone it sits at the bottom of the screen, so it never runs off the side.
 */
export function Tip({ word, children }: { word: PlainWord; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const mouse = useRef(false); // Safari's click does not say what made it, so remember the pointer that came in
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    // iPhone buttons take no focus, so blur alone would leave the note open.
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  return (
    <span
      ref={box}
      className="sm:relative"
      onPointerEnter={(e) => { mouse.current = e.pointerType === 'mouse'; if (mouse.current) setOpen(true); }}
      onPointerLeave={() => { if (mouse.current) setOpen(false); mouse.current = false; }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
    >
      <button type="button" className="cursor-help underline decoration-dotted decoration-2 underline-offset-4" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => mouse.current || !o)}>
        {children}
      </button>
      <span role="status">{open && (
        <span id={id} data-testid={`tip-${word}`}
          className="fixed inset-x-4 bottom-4 z-50 block rounded-2xl border border-(--line-strong) bg-card p-4 text-left text-base font-normal leading-normal tracking-normal text-foreground shadow-lg sm:absolute sm:inset-x-auto sm:bottom-full sm:left-0 sm:w-72">
          {PLAIN[word]}
        </span>
      )}</span>
    </span>
  );
}
