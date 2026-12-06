import type { Metadata } from 'next';

// The root layout's title is written for developers. This page is part of the plain-language
// path from the front door, so it names itself in plain words.
export const metadata: Metadata = { title: 'TrustShell: pick your starting point' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
