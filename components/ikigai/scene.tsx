import { H, W, tone, type Scene } from '@/lib/ikigai-mood';

const SUN = { coffee: [170, 300, 60], lunch: [500, 130, 85], desk: [800, 230, 60], night: [790, 130, 55] } as const;
const MOVE = 'transition-[fill,d] duration-1000 motion-reduce:transition-none';

/**
 * The picture the answers make (lib/ikigai-mood.ts). Decoration only: it is hidden from screen
 * readers and takes no taps. Behind the questions it stays dim, because text sits on it. `bright`
 * is the finished picture on the result page, where no text does.
 */
export function IkigaiScene({ scene, bright = false, className }: { scene: Scene; bright?: boolean; className: string }) {
  const { hue, ridges, light } = scene; const n = ridges.length;
  const sun = bright && light ? SUN[light] : null;
  return (
    <svg aria-hidden="true" focusable="false" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={`pointer-events-none ${className}`}>
      <rect width={W} height={H} className={MOVE} style={{ fill: bright ? `oklch(${light === 'night' ? 0.2 : light === 'lunch' ? 0.5 : 0.38} 0.08 ${hue})` : tone('sky', hue) }} />
      {sun && <circle cx={sun[0]} cy={sun[1]} r={sun[2]} style={{ fill: light === 'night' ? 'oklch(0.9 0.02 95)' : 'oklch(0.86 0.14 80)' }} />}
      {ridges.map((r, i) => (
        <path key={r.name} d={r.d} className={`ik-rise ${MOVE}`}
          style={{ fill: bright ? tone('bright', r.hue, (i * 0.36) / Math.max(n, 1)) : tone('hill', r.hue, (i * 0.09) / Math.max(n, 1)) }} />
      ))}
    </svg>
  );
}
