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
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-xl px-4 pb-12 pt-8">
        <Link href="/" className="text-sm text-slate-300 underline">← Home</Link>
        <h1 className="mt-4 text-3xl font-bold text-white">Did you know</h1>
        <p className="mt-2 mb-6 text-slate-300">Each one names its source, so you can check it in one click.</p>
        <Facts facts={FACTS} />
      </div>
    </main>
  );
}
