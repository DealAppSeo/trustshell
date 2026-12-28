import type { Metadata } from 'next';
import Link from 'next/link';
import { PolicyForm } from '@/components/policy/policy-form';

/**
 * Where an owner signs what an agent may do. Not in the nav, the sitemap or an index yet: the trust gate is a
 * developer preview, and tests/agent-policy.test.ts holds the page to saying so.
 */
export const metadata: Metadata = {
  title: 'Set the limits for your agent | TrustShell',
  description: 'Sign who your agent may pay, how much, and until when.',
  robots: { index: false, follow: true },
};

export default function AgentPolicyPage() {
  return (
    <main className="ts-read py-10 sm:py-14">
      <p className="ts-eyebrow">Developer preview, test network only</p>
      <h1 className="mt-4">Set the limits for your agent</h1>
      <p className="ts-lede mt-5">
        You decide what it may do, who it may pay, how much and until when. You sign that with your wallet, and the trust gate
        refuses anything outside it.
      </p>
      <div className="ts-sand ts-prose mt-8">
        <p><strong>Signing is free.</strong> It sends no money and makes no transaction.</p>
        <p>
          <strong>It only works where the gate is asked.</strong> Not every payment asks it yet, so keep your{' '}
          <Link href="/spend">spending cap</Link> set as well.
        </p>
        <p><strong>The gate can lose a policy when it restarts.</strong> It then refuses everything until you sign again.</p>
      </div>
      <PolicyForm />
    </main>
  );
}
