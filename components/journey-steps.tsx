import Link from 'next/link';

/**
 * The whole arc, and where you are on it.
 *
 * THE PROBLEM THIS SOLVES. Each page of the journey — /agents, /bind, /wallet, /stake,
 * /spend — is legible on its own, but a stranger who lands midway cannot see how many steps
 * there are, which ones are behind them, or what comes next. The /agents page already carries
 * a step strip (app/agents/page.tsx), so this is the same idea extended to the later pages
 * that had no cross-journey marker at all.
 *
 * ONE SOURCE FOR THE ARC. The six stages live here once. A page names its own stage with
 * `current`; everything else — order, labels, links, the "you are here" marker — follows from
 * this list, so a page cannot drift from the shared story the way two hand-kept strips would.
 *
 * SERVER-SAFE BY DESIGN. No hooks, no 'use client' — just links. It renders identically inside
 * a server page (/bind) and a client page (/wallet, /stake, /spend). The stage names are a
 * narrative, not a claim about state: this says where you are in the walkthrough, never that a
 * step has been completed — that confirmation belongs to each page's own success cues.
 */

export type JourneyStage = 'create' | 'claim' | 'fund' | 'stake' | 'trade' | 'earn';

const STAGES: ReadonlyArray<{ id: JourneyStage; href: string; label: string; detail: string }> = [
  { id: 'create', href: '/agents', label: 'Create', detail: 'Make or choose an agent' },
  { id: 'claim', href: '/bind', label: 'Claim', detail: "Sign that it's yours" },
  { id: 'fund', href: '/faucet', label: 'Fund', detail: 'Get testnet ETH + USDC' },
  { id: 'stake', href: '/stake', label: 'Stake', detail: 'Stake on the test network' },
  { id: 'trade', href: '/spend', label: 'Trade', detail: 'Cap its test USDC spend' },
  { id: 'earn', href: '/leaderboard', label: 'Earn', detail: 'See the public board' },
];

export function JourneySteps({ current }: { current?: JourneyStage }) {
  // No `current` (e.g. the /demo map) renders the full arc with every stage a link and nothing
  // marked "you are here".
  //
  // There is deliberately no "done" marker. This strip used to print "· done" on every stage
  // before `current`, by POSITION alone, so a stranger who opened /spend cold was told they had
  // created, claimed, funded and staked an agent while the same page said "Create an agent
  // first". The strip cannot see state; only each page's own result can say a step worked.
  return (
    <nav aria-label="Where you are in the journey" className="min-w-0">
      <p className="mb-2 text-xs font-mono uppercase tracking-widest text-muted">Where you are</p>
      {/* One row of six at every width. On a phone each step is its number and name only: the old
          three-column, two-row version pushed the page's own first question down the screen
          (2026-12-28: on /pai the answer box started at 801px of 844). It was a sideways scroller below sm, and a scroller cuts the last cards off
          at the screen edge (UX audit 2026-10-16, the same fix /agents had). A grid divides the width
          it is given, so the count never overflows the page sideways. */}
      <ol className="grid grid-cols-6 gap-1 sm:gap-2">
        {STAGES.map((s, i) => {
          const isHere = s.id === current;
          const body = (
            <>
              <span
                className={`block text-xs font-mono ${isHere ? 'text-accent' : 'text-muted'}`}
              >
                {i + 1}
                {isHere && <span className="sr-only sm:not-sr-only"> · you are here</span>}
              </span>
              <span
                className={`mt-0.5 block text-xs font-medium sm:mt-1 sm:text-sm ${isHere ? 'text-foreground' : 'text-muted'}`}
              >
                {s.label}
              </span>
              <span className="mt-0.5 hidden text-xs leading-snug text-muted sm:block">{s.detail}</span>
            </>
          );
          const shell = `block h-full rounded-lg border border-border border-l-2 bg-card/50 px-1.5 py-1.5 sm:p-3 ${
            isHere ? 'border-l-accent' : 'border-l-border'
          }`;
          return (
            <li key={s.id} className="min-w-0">
              {isHere ? (
                // The current stage is not a link to itself; it is where you already are.
                <div className={shell} aria-current="step">
                  {body}
                </div>
              ) : (
                <Link
                  href={s.href}
                  className={`${shell} transition-colors hover:border-l-accent/60 hover:bg-card`}
                >
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
