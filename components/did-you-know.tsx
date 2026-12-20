import type { Fact } from '@/lib/did-you-know';

/** Facts and their sources, nothing else: no sign-up and no ask. */
export function Facts({ facts }: { facts: readonly Fact[] }) {
  return (
    <ul className="space-y-3">
      {facts.map((f) => (
        <li key={f.url} data-testid="fact" className="rounded-lg border border-slate-800 bg-slate-950/90 p-4">
          <p className="font-medium text-white">{f.title}</p>
          <p className="mt-1 text-sm text-slate-300">{f.text}</p>
          {f.angle && <p className="mt-2 text-sm text-amber-300">In TrustShell: {f.angle}</p>}
          <p className="mt-2 text-xs text-slate-400">
            Source ({f.year}): <a href={f.url} target="_blank" rel="noopener noreferrer" className="break-words underline">{f.source}</a>
          </p>
        </li>
      ))}
    </ul>
  );
}
