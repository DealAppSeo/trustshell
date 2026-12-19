/**
 * A second wording of what TrustShell is, shown beside the tour so Sean can choose between them.
 * Each "More" bullet was decided by running @hyperdag/trustshell 1.9.3 on 18 Dec 2026: "(in
 * development)" marks what did not run (cost routing, a paid tier).
 */
const MORE = [
  'It checks what your AI tells you against evidence, and says plainly when something was not checked.',
  'Your rules, notes and evidence stay with you when you change models.',
  'Goal: a lower AI bill. Routine work goes to free and low-cost models, and it asks before escalating to a more expensive one. You set the trade-off between cost, speed and quality. (in development)',
  'Free to start. Whether you need a paid tier depends on how much you use it. (in development)',
];

export function ChiefOfStaffCopy() {
  return (
    <section data-testid="chief-of-staff" aria-labelledby="chief-of-staff-h" className="mt-10 border-t border-slate-800 pt-8">
      <h2 id="chief-of-staff-h" className="text-2xl font-bold leading-tight text-white">Your own AI Chief of Staff, on any model.</h2>
      <p className="mt-3 text-lg leading-relaxed text-slate-300">
        TrustShell is an open-source agent harness for building a Personal AI (PAI): a Chief of Staff that knows your goals and rules and works across ChatGPT, Claude, Grok and Gemini. No vendor lock-in. We recommend using more than one.
      </p>
      <details className="mt-2">
        <summary className="min-h-11 cursor-pointer py-3 text-amber-300 underline">More</summary>
        <ul className="list-disc space-y-2 pl-5 text-slate-300">{MORE.map((m) => <li key={m}>{m}</li>)}</ul>
      </details>
    </section>
  );
}
