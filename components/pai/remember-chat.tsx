'use client';

/** The one switch for a remembered chat (lib/pai-chat.ts). It says what the browser keeps, and nothing about what anyone else does. */
export function RememberChat({ on, failed, onChange }: { on: boolean; failed: boolean; onChange: (on: boolean) => void }) {
  return (
    <div data-testid="remember-chat" className="text-xs leading-relaxed text-[#94a3b8]">
      <label className="flex min-h-11 items-center gap-3 text-sm text-white">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5" /> Remember this chat on this device
      </label>
      <p>{on ? 'Saved in this browser, so you can come back and carry on. Untick to delete the saved copy.' : 'Off: this browser forgets the chat when you leave the page.'}</p>
      {failed && <p role="alert" className="text-amber-300">This browser would not save or delete the chat. Check its storage settings.</p>}
    </div>
  );
}
