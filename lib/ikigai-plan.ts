/**
 * The finished plan on /ikigai, kept so that Back from /my-pai shows it again.
 *
 * The page holds the interview in memory only, so leaving for /my-pai dropped it, and Back started
 * the interview over. "Make my own AI helper" now also saves what the ending is drawn from.
 *
 * It goes in sessionStorage: this tab only, gone when the tab closes, never sent. The name starts
 * with `trustshell`, so "Delete everything" (lib/wipe-browser.ts) clears it too. PLAN_HASH marks the
 * one page view to go back to: opening the site afresh still starts a fresh interview.
 */
import { isChoice, stepFor, type Answers, type Choice, type StepId } from './ikigai-path';
import { EMPTY_TALK, MAX_ANSWER, type Store } from './pai-profile';

export const PLAN_KEY = 'trustshell.ikigai-plan.v1';
export const PLAN_HASH = '#plan';
export interface KeptPlan { a: Answers; trail: StepId[]; statement: string }

const STEPS: readonly StepId[] = ['gives', 'asked', 'thanked', 'follow', 'paid', 'who', 'feel', 'snag', 'show', 'anchor'];
const CHOICES = STEPS.filter(isChoice);
const BLANK: Answers = { talk: { ...EMPTY_TALK }, paid: '', snag: '', show: '', anchor: '' };
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isText = (x: unknown, max: number = MAX_ANSWER): x is string => typeof x === 'string' && x.length <= max;
const isChosen = (c: Choice, x: unknown) => x === '' || !!stepFor(c, BLANK).options?.some((o) => o.id === x);

/** false means it was NOT kept (storage blocked or full), and Back works as it did before. */
export function keepPlan(store: Store | null | undefined, p: KeptPlan): boolean {
  try { if (!store) return false; store.setItem(PLAN_KEY, JSON.stringify(p)); return true; } catch { return false; }
}

/** The kept plan, or null. Refuses rather than repairs: a half-read plan would show words nobody said. */
export function readPlan(store: Store | null | undefined): KeptPlan | null {
  try {
    const p: unknown = JSON.parse(store?.getItem(PLAN_KEY) ?? 'null');
    if (!isObj(p) || !isText(p.statement, 400) || !isObj(p.a) || !Array.isArray(p.trail)) return null;
    const { a, trail } = p; const { talk, own } = a;
    const whole = trail[0] === 'gives' && trail[trail.length - 1] === 'anchor' && new Set(trail).size === trail.length && trail.every((s) => STEPS.includes(s));
    if (!whole || !isObj(talk) || !Object.keys(EMPTY_TALK).every((k) => isText(talk[k]))) return null;
    // `feel` and `own` are absent until they are answered.
    if (!CHOICES.every((c) => (c === 'feel' && a[c] === undefined) || isChosen(c, a[c]))) return null;
    if (own !== undefined && !(isObj(own) && Object.entries(own).every(([k, v]) => (CHOICES as string[]).includes(k) && isText(v)))) return null;
    return { a: a as unknown as Answers, trail: trail as StepId[], statement: p.statement };
  } catch { return null; }
}

export function dropPlan(store: Store | null | undefined): void {
  try { store?.removeItem(PLAN_KEY); } catch { /* blocked storage: nothing was kept in it */ }
}

/** This tab's storage. null when the browser blocks it. */
export function tabStore(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; }
}
