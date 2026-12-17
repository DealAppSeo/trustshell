import type { Metadata } from 'next';

// `/` serves this page (next.config.ts), so it carries the front door's title and can be indexed.
// It is still reached at /ikigai by the links in videos and on aideaguy.dev; the canonical address is `/`.
const TITLE = 'TrustShell: find what you are good at, and one small way to get paid for it';
const DESCRIPTION = 'A short, honest interview. Leave with your strengths, what gets in your way, one tiny habit and a first post to finish. Free, and your answers stay in your browser.';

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
