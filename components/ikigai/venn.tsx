/**
 * The four ikigai parts, drawn, in the person's own words. Presentational only: it reads what
 * circles() already returns and adds nothing to it.
 *
 * IDENTITY IS POSITION AND A NAME, NEVER COLOUR -- see the measurement in lib/ikigai-venn.ts.
 * Four hues a quarter-turn apart fail colour-vision separation at 20 of this page's 24 hue
 * rotations (worst dE 1.3), and the failure is invisible to anyone with full colour vision. So every lobe wears
 * the page's one accent, sits in a fixed place, and carries its own name. An unanswered part is
 * drawn OPEN (dashed, unfilled) and shows the guidance circles() wrote for it.
 */
import { VIEW_H, VIEW_W, caption, lobes, middle, spoken } from '@/lib/ikigai-venn';
import type { Circle } from '@/lib/ikigai-path';

export function IkigaiVenn({ parts }: { parts: readonly Circle[] }) {
  const ring = lobes(parts);
  const mid = middle(parts);

  return (
    <figure className="mt-4" data-testid="venn-figure">
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className="mx-auto block w-full max-w-[34rem] text-slate-100"
        role="img"
        aria-label={spoken(parts)}
        data-testid="venn"
        data-found={mid.found ? 'yes' : 'no'}
      >
        <title>Your ikigai so far</title>

        {ring.map((l) => (
          <circle
            key={`o-${l.at}`}
            cx={l.cx}
            cy={l.cy}
            r={l.r}
            data-testid={`lobe-${l.at}`}
            data-known={l.known ? 'yes' : 'no'}
            fill={l.known ? 'var(--ik-accent)' : 'none'}
            fillOpacity={l.known ? 0.14 : 0}
            stroke="var(--ik-accent)"
            strokeWidth={2}
            strokeOpacity={l.known ? 0.95 : 0.5}
            // The dashes ARE the second encoding: open reads as open without colour or position.
            strokeDasharray={l.known ? undefined : '6 7'}
          />
        ))}

        {ring.map((l) => (
          <g key={`t-${l.at}`} textAnchor={l.anchor}>
            <text
              x={l.tx}
              y={l.ty - (l.lines.length * 16) / 2}
              fill="currentColor"
              fontSize={16}
              fontWeight={600}
              opacity={l.known ? 1 : 0.75}
            >
              {l.name}
            </text>
            {l.lines.map((line, i) => (
              <text
                key={i}
                x={l.tx}
                y={l.ty - (l.lines.length * 16) / 2 + 20 + i * 16}
                fill="currentColor"
                fontSize={13}
                opacity={l.known ? 0.85 : 0.55}
                fontStyle={l.known ? undefined : 'italic'}
              >
                {line}
              </text>
            ))}
          </g>
        ))}

        {/* The middle claims an ikigai ONLY when every part is answered. */}
        <g textAnchor="middle">
          <circle
            cx={VIEW_W / 2}
            cy={VIEW_H / 2}
            r={44}
            fill={mid.found ? 'var(--ik-accent)' : 'none'}
            stroke="var(--ik-accent)"
            strokeWidth={2}
            strokeDasharray={mid.found ? undefined : '6 7'}
            strokeOpacity={mid.found ? 1 : 0.5}
          />
          {mid.found ? (
            <text x={VIEW_W / 2} y={VIEW_H / 2 + 6} fontSize={17} fontWeight={700} className="fill-slate-950">
              {mid.label}
            </text>
          ) : (
            <text x={VIEW_W / 2} y={VIEW_H / 2 + 4} fontSize={12} fill="currentColor" opacity={0.75}>
              {mid.label}
            </text>
          )}
        </g>
      </svg>

      <figcaption className="mt-3 text-center text-sm text-slate-400" data-testid="venn-caption">
        {caption(parts)}
      </figcaption>
    </figure>
  );
}

export default IkigaiVenn;
