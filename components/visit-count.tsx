'use client';

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';

/**
 * Anonymous page counts (Vercel Web Analytics: no cookies). Everything after the page address is cut
 * before a count leaves the browser: this site puts share tags after "?" and saved plans after "#".
 * What is counted is stated at public/privacy.html#visits; change both together.
 */
export function pageOnly(event: BeforeSendEvent): BeforeSendEvent {
  const { origin, pathname } = new URL(event.url);
  return { ...event, url: origin + pathname };
}

export function VisitCount() {
  return <Analytics beforeSend={pageOnly} />;
}
