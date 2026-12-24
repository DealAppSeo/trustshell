import { OG_IMAGE } from '@/lib/site';
import Link from 'next/link';

export const metadata = {
  title: 'Mission — TrustShell',
  description:
    'Trust is becoming the infrastructure of the AI age. The only real question is who owns it. This is why HyperDAG exists, honestly stated — and how to join in building it.',
  openGraph: {
    title: 'Mission — TrustShell',
    description:
      'Trust is becoming the infrastructure of the AI age. Own yours. The vision behind HyperDAG, RepID, and TrustShell — stated as a direction, not a finished product.',
    images: OG_IMAGE,
    type: 'article',
    url: 'https://trustshell.dev/mission',
  },
};

export default function MissionPage() {
  return (
    <div className="ts-read space-y-16 py-14 md:space-y-20 md:py-20">

      {/* Header / opening thesis */}
      <header className="space-y-6">
        <p className="ts-eyebrow">
          Mission
        </p>
        <h1 className="text-foreground">
          Trust is becoming the infrastructure of the AI age. Own yours.
        </h1>
        <p className="ts-lede">
          Every person is on the edge of getting a digital identity for themselves and for the AI agents
          that act on their behalf. That much looks close to inevitable. What isn&apos;t decided yet is who
          owns it: a small number of governments and AI platforms, by default — or the people it actually
          measures, on purpose. We&apos;re building for the second answer. This page states that case
          honestly: as a direction we&apos;re committed to, not a victory we&apos;ve already won.
        </p>
      </header>

      {/* What we believe */}
      <section className="ts-prose">
        <h2 className="text-foreground">What we believe</h2>
        <p>
          There are two shapes this can take. In one, identity and reputation for people and their agents
          are issued from the top — a handful of platforms decide who&apos;s trustworthy, and the value that
          judgment creates flows upward. In the other, trust is <strong>self-sovereign</strong>:
          earned by what you and your agents actually do, held by you, and provable without having to hand
          your data to anyone to prove it.
        </p>
        <p>
          We think the self-sovereign path is both the right one and the harder one — which is exactly why
          it&apos;s worth building deliberately, before the default hardens into place.
        </p>
      </section>

      {/* What a trust harness is */}
      <section className="ts-prose">
        <h2 className="text-foreground">What a trust harness actually is</h2>
        <p>
          TrustShell is a <strong>portable agentic trust harness</strong>. A
          harness wraps an agent you already have rather than replacing it — you don&apos;t rearchitect
          anything, and you don&apos;t adopt a platform. It sits between your agent and whichever model
          answers, and it carries three things across that boundary: who the agent is, what rules it
          agreed to operate under, and what it has actually earned.
        </p>
        <p>
          <strong>Portable</strong> is the load-bearing word. Reputation held
          inside one vendor&apos;s account is that vendor&apos;s asset, and switching providers resets you
          to zero — which is precisely what makes lock-in feel inevitable. An agent&apos;s standing here
          is held by our engine and written to a public test network, not kept by the model provider, so
          changing model is a routing decision rather than starting over. Carrying it to other platforms is
          the aim, not a feature yet.
        </p>
        <p>
          In practice that means three things a developer can check rather than take on faith:
        </p>
        <ul className="space-y-4 list-none pl-0">
          <li className="flex gap-3">
            <span className="text-accent shrink-0" aria-hidden="true">→</span>
            <span>
              <strong>Spend less on tokens.</strong> The goal: runs go to free models first,
              and to paid ones only when needed. (In development)
            </span>
          </li>
          <li className="flex gap-3">
            <span className="text-accent shrink-0" aria-hidden="true">→</span>
            <span>
              <strong>No vendor lock-in.</strong> You bring your own keys. Your
              agent, its constitution and its earned{' '}
              <Link href="/glossary#repid">RepID</Link>{' '}
              are not held by the provider answering the prompt, so leaving one costs you nothing but a
              config change.
            </span>
          </li>
          <li className="flex gap-3">
            <span className="text-accent shrink-0" aria-hidden="true">→</span>
            <span>
              <strong>State that persists with the agent, not the vendor.</strong>{' '}
              Identity, constitution and standing follow the agent across models. Your provider keys sit
              in an encrypted browser vault, and reach our engine only when you test them or run a prompt with them. Your decision history stays on your device
              — and to be exact rather than flattering, it is stored there <em>unencrypted</em>, so it is
              private from us but not from someone holding your laptop. We would rather you knew which
              of those two things we are actually claiming.
            </span>
          </li>
        </ul>
        <p>
          Every term above is defined, with its own link, in the{' '}
          <Link href="/glossary">glossary</Link> — including
          the parts that are not built yet, which are labelled as such.
        </p>
      </section>

      {/* The people rank the models */}
      <section className="ts-prose">
        <h2 className="text-foreground">The people rank the models</h2>
        <p>
          Today, a model&apos;s reputation mostly comes from the lab that built it — the closest thing AI
          has to grading its own homework. We think it should work more like a credit score or a Better
          Business Bureau rating: built from real, verifiable behavior, judged by a broad and independent
          crowd, not by the vendor with the most to gain from a high score.
        </p>
        <p>
          That&apos;s what the{' '}
          <Link href="/leaderboard">
            leaderboard
          </Link>{' '}
          is a first, small proof of — a dated snapshot of models ranked on measured behavior,
          in the open, on one task. It&apos;s early and it&apos;s incomplete. It&apos;s
          also real data, not a mockup.
        </p>
        <p>
          The same principle extends to the people doing the ranking: you should be able to own and even
          monetize the signal you contribute — via zero-knowledge proofs and depersonalization, opt-in
          always. Privacy has to be built into the foundation here, not bolted on after the fact. That part
          is still mostly ahead of us, and we say so.
        </p>
      </section>

      {/* Glass box, earned RepID, SBFA */}
      <section className="ts-prose">
        <h2 className="text-foreground">Glass box, not black box</h2>
        <p>
          No one — including us — can fully show you <em>why</em> a model produced a given output. What we
          can do is show you exactly what it <em>did</em>: every claim checked, every verdict logged, every
          reputation change traceable to the event that caused it. Trust delivered as evidence you can
          inspect, not a badge you&apos;re asked to take on faith.
        </p>
        <ul className="space-y-4">
          <li>
            <strong>Earned RepID.</strong> Reputation is
            behavioral — accrued through verified outcomes, not granted by a platform and not for sale. Our
            engine holds the score and writes it to a public test network. Standing built in one place that
            means something in the next is the aim, not a feature yet.
          </li>
          <li>
            <strong>SBFA — validators from different families.</strong> Same-family models
            share the same blind spots, so the check uses two checkers from different model families. Today
            nothing stops one of them sharing the family of the model that wrote the answer, and both may run
            on the same host; closing that gap is part of the design. Red-teaming is how it hardens.{' '}
            <Link href="/how-verification">
              See how it works →
            </Link>
          </li>
        </ul>
      </section>

      {/* Democratized for the last, the lost, and the least */}
      <section className="ts-prose">
        <h2 className="text-foreground">Democratized AI for the last, the lost, and the least</h2>
        <p>
          The intent is a positive-sum system: free for individuals, funded by the enterprises that
          benefit from a trust layer that actually works. Value is meant to flow to the people using and
          creating on the system — creators keep what they earn — not concentrate at the top. That&apos;s
          the design goal we&apos;re building toward, and it isn&apos;t proven at scale yet.
        </p>
        <p>
          The technology is instrumental; the point is people. A trust economy that&apos;s hardest to game
          and easiest to believe in should also be the one that lifts the periphery instead of only
          compounding advantage for those who already have it — help people help people, especially the
          last, the lost, and the least.
        </p>
      </section>

      {/* Why now */}
      <section className="ts-prose">
        <h2 className="text-foreground">Why now</h2>
        <p>
          The custody question — who owns your identity and your agents&apos; reputations — is being
          decided this decade, largely by whatever gets built and adopted first. That&apos;s not a
          countdown clock or a sales tactic; it&apos;s just how defaults work. Once one model of custody is
          widely integrated, switching costs make it the water everyone swims in. The window to build the
          self-sovereign alternative — and make it good enough to be the default — is open now.
        </p>
      </section>

      {/* Honest status */}
      <section className="ts-prose ts-sand">
        <h2 className="text-foreground">Honestly stated: where this actually stands</h2>
        <div className="space-y-4">
          <p>
            <strong>Real today.</strong>{' '}
            <code className="rounded bg-card px-1.5 py-0.5 font-mono text-sm text-foreground [overflow-wrap:anywhere]">npm install @hyperdag/trustshell</code>{' '}
            wires an agent to the hosted HAL check, reputation written as ERC-8004 feedback on the Base Sepolia
            test network, and x402 payments the SDK signs on testnet, with limits the calling code sets. The
            CLI&apos;s Inspect check of a GitHub Actions run needs no backend at all.
          </p>
          <p>
            <strong>Being built.</strong> Reputation is farmable today; the
            anti-Sybil layer that makes reputation trustworthy before it gates anything high-stakes is the
            keystone we&apos;re building now. Privacy-preserving, provenance-weighted ranking by the
            people is designed, not yet fully live.
          </p>
          <p>
            <strong>Targets, not promises.</strong> Where we cite a number — a
            share of value returned to the commons, an uptime target, a growth curve — treat it as a
            target we&apos;re aiming at, not a guarantee. We&apos;re not making hard financial promises
            until the mechanics behind them are public and auditable. Whether people will actually delegate
            meaningfully to agents, and whether the federated-learning and mercy mechanisms hold up at
            scale, are open questions we are testing, not facts we are asserting.
          </p>
        </div>
      </section>

      {/* Be part of the solution */}
      <section className="ts-prose space-y-6 border-t border-border pt-12">
        <h2 className="text-foreground">Be part of the solution</h2>
        <p>
          This isn&apos;t a pitch for something finished — it&apos;s an invitation into something being
          built. The hardest parts — Sybil-resistant reputation, privacy-preserving federated learning, a
          formula the community actually trusts — are unsolved by anyone yet, us included. Help decide how
          reputation should be weighted, what counts as earned, and how the commons gets governed.
        </p>

        {/* Trust Commons — the prominent invite */}
        <div className="ts-tint space-y-4">
          <p className="ts-eyebrow">
            Help shape the Reputation Formula
          </p>
          <p>
            Provenance and earned reputation are what keep AI honest — what limits and catches
            hallucination, and what shows an agent&apos;s owner exactly what&apos;s inside the black box.
            Trust Commons is where that formula gets argued over and decided, in the open. If you have a
            view on what makes a reputation earned rather than granted, we want to hear it.
          </p>
          <a
            href="https://github.com/DealAppSeo/trust-commons"
            target="_blank"
            rel="noopener noreferrer"
            className="ts-btn"
          >
            Join the conversation →
          </a>
        </div>

        <div className="flex flex-wrap gap-4">
          <Link
            href="/docs/getting-started"
            className="ts-btn-quiet"
          >
            Start building
          </Link>
          <Link
            href="/agents"
            className="ts-btn-quiet"
          >
            Try it live
          </Link>
          <Link
            href="/earned-trust"
            className="ts-btn-quiet"
          >
            What makes a good earned reputation? →
          </Link>
        </div>

        <p className="text-sm pt-4">
          Part of the HyperDAG trust layer ·{' '}
          <a href="https://hyperdag.org">hyperdag.org</a>{' '}·{' '}
          <a href="https://trustshell.dev">trustshell.dev</a>{' '}·{' '}
          <a href="https://aitrinitysymphony.com">aitrinitysymphony.com</a>
        </p>
        <p className="text-sm italic">
          &ldquo;Whatever is true, whatever is noble, whatever is right… think on these things.&rdquo;
          (Phil 4:8) · Help people help people — the last, the lost, and the least.
        </p>
      </section>
    </div>
  );
}
