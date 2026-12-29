export type NavLink = { href: string; label: string };

/**
 * The menu on the plain-language pages. A person making a PAI was offered "Install, Docs, GitHub";
 * they get their own four links instead. Every other page keeps the list in components/top-nav.tsx.
 */
export const PLAIN_LINKS: readonly NavLink[] = [
  { href: '/how-it-works', label: 'How it works' },
  { href: '/my-pai', label: 'My PAI' },
  { href: '/privacy.html', label: 'Privacy' },
  { href: '/developers', label: 'Developers' },
];
const PLAIN_PAGES = ['/how-it-works', '/my-pai', '/get-pai', '/what-is-trustshell', '/professional'];

const OFF_LANDING = /TrustRepID|TrustChat|HyperDAG Protocol|ERC-8004|stake now|^stake$/i;

/** The landing nav drops product links and stake. Other routes keep the same list. */
export function linksForLanding(pathname: string, links: readonly NavLink[]): NavLink[] {
  if (PLAIN_PAGES.includes(pathname.replace(/\/$/, ''))) return PLAIN_LINKS.slice();
  if (pathname !== '/') return links.slice();
  return links.filter((link) => link.href !== '/stake' && !OFF_LANDING.test(link.label));
}
