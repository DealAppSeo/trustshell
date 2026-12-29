/** The shell from the front page (the pc-logo symbol in components/pai-landing/landing.tsx). */
export function ShellMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" stroke="currentColor" aria-hidden="true" focusable="false">
      <path strokeWidth="3" d="M23.9 44C16 41 4 32 4 19A10 10 0 0 1 14 9C20 1 28 1 34 9a10 10 0 0 1 10 10c0 13-12 22-20.1 25Z" />
      <path strokeWidth="2.2" d="M24 43Q2 13 14 9q7-2 10 33Q27 7 34 9q12 4-10 34ZM5 16q7-2 18 26m20-26q-7-2-18 26" />
    </svg>
  );
}
