/**
 * The "More" under the tour's first screen. Each bullet was decided by running @hyperdag/trustshell
 * 1.9.3 on 18 Dec 2026: "(in development)" marks what did not run (cost routing, a paid tier).
 */
const MORE = [
  'It checks what your AI tells you against evidence, and says plainly when something was not checked.',
  'Your rules, notes and evidence stay with you when you change models.',
  'Goal: a lower AI bill. Routine work goes to free and low-cost models, and it asks before escalating to a more expensive one. You set the trade-off between cost, speed and quality. (in development)',
  'Free to start. Whether you need a paid tier depends on how much you use it. (in development)',
];

export function ChiefOfStaffMore() {
  return (
    <details data-testid="chief-of-staff" className="mt-2">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold text-foreground underline underline-offset-4">More</summary>
      <ul className="list-disc space-y-2 pl-5 text-muted">{MORE.map((m) => <li key={m}>{m}</li>)}</ul>
    </details>
  );
}
