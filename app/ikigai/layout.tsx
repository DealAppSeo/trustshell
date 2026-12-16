import type { Metadata } from 'next';

// The home page still serves the tour. This page is reached by a link (videos, aideaguy.dev) and stays out
// of search results until it becomes the front door; then `/` points here and `robots` goes.
const TITLE = 'TrustShell: find what you are good at, and one small way to get paid for it';
const DESCRIPTION = 'A short, honest interview. Leave with your strengths, what gets in your way, one tiny habit and a first post to finish. Free, and your answers stay in your browser.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/ikigai' },
  robots: { index: false },
  openGraph: { title: TITLE, description: DESCRIPTION, type: 'website', url: 'https://trustshell.dev/ikigai' },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

export default function IkigaiLayout({ children }: { children: React.ReactNode }) {
  return children;
}
