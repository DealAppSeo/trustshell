/**
 * Client side of the T0.5 agent gate (engine: /api/v1/agent-gate/*).
 *
 * Anonymous visitors get a small free daily taste of hosted HAL-scored
 * runs; verifying an email (6-digit code) raises the cap and becomes the
 * "save your progress" identity. The token is a 30-day JWT stored locally;
 * we attach it to hosted runs via the x-agent-gate-token header.
 */

import { saveAccount, clearAccount } from './account';

export const ENGINE_URL =
  process.env.NEXT_PUBLIC_REPID_ENGINE_URL ??
  'https://repid-engine-production.up.railway.app';

const TOKEN_KEY = 'trustshell_gate_token';
const EMAIL_KEY = 'trustshell_gate_email';

// A browser can refuse storage (cookies blocked, some private modes). That visitor simply has no
// saved token: it must never throw, because tokenHeader() runs inside every plan request and a
// throw there was reported to the visitor as "Could not reach the engine".
// Returning null here grants nothing: a request with no token is an anonymous visitor to the engine,
// which gives it the smaller daily allowance and decides that itself.
function read(key: string): string | null {
  try { return typeof window === 'undefined' ? null : window.localStorage.getItem(key); } catch { return null; }
}

export function getGateToken(): string | null { return read(TOKEN_KEY); }

export function getGateEmail(): string | null { return read(EMAIL_KEY); }

export function clearGate(): void {
  // Not guarded, on purpose: if a token could not be removed, sign-out did not happen and the
  // caller must hear about it. A browser that refuses storage never held a token to sign out of.
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(EMAIL_KEY);
  // Signing out of the inbox signs you out of the account it earned. Leaving a
  // live login token behind after a visible "sign out" is the kind of thing
  // people are right to be angry about.
  clearAccount();
}

export interface GateStatus {
  enabled: boolean;
  verified: boolean;
  remaining: number;
  limit: number;
}

export async function fetchGateStatus(): Promise<GateStatus | null> {
  try {
    const res = await fetch(`${ENGINE_URL}/api/v1/agent-gate/status`, {
      headers: tokenHeader(),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    return (await res.json()) as GateStatus;
  } catch {
    return null;
  }
}

export function tokenHeader(): Record<string, string> {
  const token = getGateToken();
  return token ? { 'x-agent-gate-token': token } : {};
}

export async function requestCode(email: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${ENGINE_URL}/api/v1/agent-gate/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true } : { ok: false, error: data.error || 'request_failed' };
  } catch {
    return { ok: false, error: 'network' };
  }
}

export async function verifyCode(
  email: string,
  code: string,
): Promise<{ ok: boolean; error?: string; gotAccount?: boolean; accountCreated?: boolean }> {
  try {
    const res = await fetch(`${ENGINE_URL}/api/v1/agent-gate/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code }),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.token) {
      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(EMAIL_KEY, email.toLowerCase());

      // The same code may also have earned an account (engine-side flag
      // GATE_PROVISIONS_ACCOUNT). Feature-detected: its absence is the normal
      // older-deployment case, not a failure, and never blocks the verified
      // session the person just earned.
      let gotAccount = false;
      if (data.login_token && data.builder_id && data.builder_address) {
        saveAccount(data.login_token, {
          builder_id: data.builder_id,
          builder_address: data.builder_address,
          email: email.toLowerCase(),
        });
        gotAccount = true;
      }
      return { ok: true, gotAccount, accountCreated: data.account_created === true };
    }
    return { ok: false, error: data.error || 'verify_failed' };
  } catch {
    return { ok: false, error: 'network' };
  }
}
