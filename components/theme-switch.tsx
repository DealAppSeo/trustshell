'use client';

import { useSyncExternalStore } from 'react';
import { THEME_KEY, pickTheme, type Theme } from '@/lib/theme';

const CHANGED = 'ts-theme-change';
const device = () => window.matchMedia('(prefers-color-scheme: dark)');

function chosen(): string | null {
  try { return localStorage.getItem(THEME_KEY); } catch { return null; } // blocked storage: follow the device
}
function show(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme);
  window.dispatchEvent(new Event(CHANGED));
}
function subscribe(changed: () => void): () => void {
  const follow = () => show(pickTheme(chosen(), device().matches)); // the device changed, or another tab did
  const mq = device();
  mq.addEventListener('change', follow);
  window.addEventListener('storage', follow);
  window.addEventListener(CHANGED, changed);
  return () => {
    mq.removeEventListener('change', follow);
    window.removeEventListener('storage', follow);
    window.removeEventListener(CHANGED, changed);
  };
}
const current = (): Theme => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

/** What the page is showing. null while the server draws it, because only the browser knows. */
export const useTheme = (): Theme | null => useSyncExternalStore<Theme | null>(subscribe, current, () => null);

/** One button: the moon turns the page dark, the sun turns it light. CSS picks the icon, so it is right before any script runs. */
export function ThemeSwitch({ className = '' }: { className?: string }) {
  const theme = useTheme();
  const flip = () => {
    const next: Theme = current() === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch { /* blocked storage: it holds for this page only */ }
    show(next);
  };
  return (
    <button type="button" role="switch" aria-checked={theme === 'dark'} aria-label="Dark mode" title="Light or dark" data-testid="theme-switch" onClick={flip} className={`ts-theme ${className}`}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path className="moon" d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" />
        <path className="sun" d="M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9ZM12 1.8v2.4m0 15.6v2.4M1.8 12h2.4m15.6 0h2.4M4.8 4.8l1.7 1.7m11 11 1.7 1.7m0-14.4-1.7 1.7m-11 11-1.7 1.7" />
      </svg>
    </button>
  );
}
