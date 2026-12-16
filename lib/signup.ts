import { createClient } from '@/lib/supabase';
import { REPID_ENGINE_URL } from '@/lib/repid-engine';

/**
 * Save an email address, then add it to the mailing list: the same two writes /gateway makes, for
 * the reasons written in components/gateway-join.tsx. `trustshell_v15_waitlist`, NEVER `waitlist`,
 * whose trigger mails a TrustTrader promotion. Only the address and the page name are sent. true
 * means the row was saved; the mailing-list call is extra and its failure changes nothing on screen.
 */
export async function saveEmail(email: string, source: string): Promise<boolean> {
  try {
    const { error } = await createClient().from('trustshell_v15_waitlist').insert({ email, source });
    if (error) return false;
  } catch { return false; } // no key in this build, or the request never left
  if (REPID_ENGINE_URL) {
    fetch(`${REPID_ENGINE_URL}/api/v1/subscribe`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ email, source: 'trustshell', ref_code: source }),
    }).catch(() => {});
  }
  return true;
}
