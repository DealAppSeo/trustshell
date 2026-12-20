import type { Metadata } from 'next';

// `/` serves this page (next.config.ts), so it carries the front door's title and can be indexed.
// It is still reached at /ikigai by the links in videos and on aideaguy.dev; the canonical address is `/`.
const TITLE = 'Meet your Personal AI | TrustShell';
const DESCRIPTION = "An AI that's on your side. Choose a goal and try a first step today. TrustShell helps you check your AI’s work and decide what to trust.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: { title: TITLE, description: DESCRIPTION, type: 'website', url: 'https://trustshell.dev' },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

export default function IkigaiLayout({ children }: { children: React.ReactNode }) {
  return children;
}
