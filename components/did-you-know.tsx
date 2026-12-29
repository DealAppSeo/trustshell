import type { Fact } from '@/lib/did-you-know';

/** Facts and their sources, nothing else: no sign-up and no ask. */
export function Facts({ facts }: { facts: readonly Fact[] }) {
  return (
    <ul className="space-y-3">
      {facts.map((f) => (
        <li key={f.url} data-testid="fact" className="rounded-lg border border-slate-800 bg-slate-950/90 p-4 paper:rounded-[20px] paper:border-border paper:bg-card paper:p-6">
          <p className="font-medium text-white paper:font-(family-name:--font-serif-paper) paper:text-[23px] paper:font-normal paper:leading-tight paper:tracking-[-0.025em] paper:text-foreground">{f.title}</p>
          <p className="mt-1 text-sm text-slate-300 paper:mt-3 paper:text-base paper:text-muted">{f.text}</p>
          {f.angle && <p className="mt-2 text-sm text-amber-300 paper:mt-3 paper:text-base paper:font-semibold paper:text-accent">In TrustShell: {f.angle}</p>}
          <p className="mt-2 text-xs text-slate-400 paper:mt-3 paper:text-sm paper:text-muted">
            Source ({f.year}): <a href={f.url} target="_blank" rel="noopener noreferrer" className="break-words underline">{f.source}</a>
          </p>
        </li>
      ))}
    </ul>
  );
}
