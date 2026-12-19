import type { Metadata } from 'next';

// The tour is the site's front door (`/` serves it, next.config.ts), so it carries its own title:
// the root layout's is written for developers. Every phrase here is also in lib/onboarding.ts.
const DESCRIPTION = 'A Personal AI is your own AI helper, built around your goals and your rules. It advises and drafts, tells you what it assumed, and does not touch your accounts. Free to start.';

export const metadata: Metadata = {
  title: 'TrustShell: an AI helper you stay in charge of',
  description: DESCRIPTION,
  openGraph: { title: 'TrustShell: an AI helper you stay in charge of', description: DESCRIPTION, type: 'website', url: 'https://trustshell.dev' },
};

export default function WelcomeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
