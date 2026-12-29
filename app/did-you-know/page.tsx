import type { Metadata } from 'next';
import Link from 'next/link';
import { Facts } from '@/components/did-you-know';
import { FACTS } from '@/lib/did-you-know';

export const metadata: Metadata = {
  title: 'Did you know: facts about AI, each with its source',
  description: 'Short facts about AI agents and answers, each with a named source, a year and a link you can check.',
};

export default function DidYouKnowPage() {
  return (
    <main className="min-h-screen">
      <div className="ts-read pb-12 pt-8">
        <Link href="/" className="ts-link inline-flex min-h-11 items-center text-base">← Home</Link>
        <h1 className="mt-6 text-foreground">Did you know</h1>
        <p className="ts-lede mb-10 mt-5">Each one names its source, so you can check it in one click.</p>
        <Facts facts={FACTS} />
      </div>
    </main>
  );
}
