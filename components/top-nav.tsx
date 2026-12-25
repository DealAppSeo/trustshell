'use client';

import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { ShellMark } from '@/components/shell-mark';
import { ThemeSwitch, useTheme } from '@/components/theme-switch';
import { linksForLanding } from '@/lib/landing-nav';
import { BROWSER_BAR, lookFor } from '@/lib/look';

/**
 * The stranger nav, by job (UX copy, 2026-10-16): Check, Add to your AI, Your agent, Docs. Four links,
 * on every page including home. tests/nav-fit.test.ts trips if the count changes: four links fit at md,
 * and the row stays hidden below that.
 *
 * YOUR AGENT [2026-10-16]: until now a first-time visitor could not reach /pai or /bind from the nav,
 * the home page, /start, /docs or /check. "Your agent" leads to /pai, and is marked current on every
 * page of the agent path (the six steps in components/journey-steps.tsx). /start, /bind, /faucet,
 * /stake, /spend and /leaderboard stay at their URLs; leaderboard, market and stake stay off this list.
 */
// Install-first (Sean, 2026-10-24): every link serves the one job, running and installing TrustShell.
// The sentence check, the agent path and the vision stay at their URLs, off the nav.
const NAV_LINKS: { href: string; label: string }[] = [
  { href: '/developers#how', label: 'How it works' },
  { href: '/developers#install', label: 'Install' },
  { href: '/docs', label: 'Docs' },
  { href: 'https://github.com/DealAppSeo/trustshell', label: 'GitHub' },
];

/** The pages of the agent path: "Your agent" is current on each of them. */
const AGENT_PATH = ['/pai', '/agents', '/bind', '/wallet', '/faucet', '/stake', '/spend', '/leaderboard'];

/** Claiming an agent is one decision, and so is the interview. The same menu stays one tap away. */
const FOCUSED_ROUTES = ['/bind', '/ikigai'];

export function TopNav() {
  const pathname = usePathname() || '/';
  const [open, setOpen] = useState(false);

  const focused = FOCUSED_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const isActive = (href: string) => !href.includes('#') && (under(href) || (href === '/pai' && AGENT_PATH.some(under)));
  const links = linksForLanding(pathname, NAV_LINKS);
  const look = lookFor(pathname);
  const theme = useTheme();

  return (
    <>
    {/* React moves this into <head>, so the phone's browser bar matches the page. */}
    {look === 'dark' ? (
      <meta name="theme-color" content={BROWSER_BAR.dark} />
    ) : (
      <>
        <meta name="theme-color" media="(prefers-color-scheme: light)" content={theme === 'dark' ? BROWSER_BAR.night : BROWSER_BAR.paper} />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content={theme === 'light' ? BROWSER_BAR.paper : BROWSER_BAR.night} />
      </>
    )}
    {/* data-look is what app/paper.css reads: it decides the look of the whole page, not only of this bar. */}
    <header data-look={look} className="sticky top-0 z-40 border-b border-[#1e293b] bg-[#0a0f1a]/90 backdrop-blur supports-[backdrop-filter]:bg-[#0a0f1a]/70 paper:border-border paper:bg-background/95">
      <nav className="max-w-6xl mx-auto flex items-center justify-between px-4 h-14 paper:h-16 paper:md:h-[76px]">
        <a href="/" className="flex min-h-11 items-center gap-2 font-bold text-white shrink-0 paper:font-(family-name:--font-serif-paper) paper:text-[26px] paper:tracking-[-0.05em] paper:text-foreground">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-500 paper:hidden" />
          <ShellMark className="hidden h-8 w-8 paper:block" />
          TrustShell
        </a>

        <div className="flex items-center gap-1">
        <div className={focused ? 'hidden' : 'hidden md:flex items-center gap-1'}>
          {links.map((l) => (
            <NavLink key={l.href} href={l.href} label={l.label} active={isActive(l.href)} />
          ))}
        </div>

        {look === 'paper' && <ThemeSwitch className="text-foreground" />}
        <button
          type="button"
          aria-label="Toggle navigation"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className={`${focused ? 'inline-flex' : 'md:hidden inline-flex'} items-center justify-center w-11 h-11 rounded border border-[#1e293b] text-[#94a3b8] hover:text-white paper:border-transparent paper:text-foreground paper:hover:text-accent`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            {open ? <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" /> : <path d="M3 6h18M3 12h18M3 18h18" strokeLinecap="round" />}
          </svg>
        </button>
        </div>
      </nav>

      {open && (
        <div className={`${focused ? '' : 'md:hidden '}border-t border-[#1e293b] bg-[#0a0f1a] paper:border-border paper:bg-background`}>
          <div className="max-w-6xl mx-auto px-4 py-2 space-y-1">
            {links.map((l) => (
              <NavLink
                key={l.href}
                href={l.href}
                label={l.label}
                active={isActive(l.href)}
                block
                onClick={() => setOpen(false)}
              />
            ))}
          </div>
        </div>
      )}
    </header>
    </>
  );
}

function NavLink({
  href,
  label,
  active,
  block,
  onClick,
}: {
  href: string;
  label: string;
  active: boolean;
  block?: boolean;
  onClick?: () => void;
}) {
  const className = `${block ? 'flex min-h-11 items-center px-3' : 'inline-flex min-h-11 items-center px-3'} rounded text-sm font-medium transition-colors paper:text-base paper:font-semibold ${
    active ? 'bg-amber-600/15 text-amber-400 paper:bg-transparent paper:text-foreground paper:underline paper:underline-offset-8' : 'text-[#94a3b8] hover:text-white hover:bg-[#1e293b] paper:text-foreground paper:hover:bg-transparent paper:hover:text-accent paper:hover:underline paper:hover:underline-offset-8'
  }`;
  return (
    <a href={href} onClick={onClick} className={className} aria-current={active ? 'page' : undefined}>
      {label}
    </a>
  );
}
