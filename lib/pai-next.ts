/**
 * The one thing to do next, picked from what the person saved. Simple rules, in this browser: no
 * model reads the profile and nothing is sent. Every suggestion says why, in the person's own words
 * where there are some, so it can be judged and ignored.
 */
import type { PaiProfile } from './pai-profile';

export type NextKind = 'talk' | 'outcome' | 'checkin' | 'ask' | 'rules' | 'draft';
export interface NextThing { kind: NextKind; title: string; why: string; button: string; /** Words to put in the help box, for 'ask'. */ job?: string }

const DAY = 86_400_000;
const quote = (s: string) => { const t = s.trim().replace(/\s+/g, ' '); return `"${t.length > 90 ? `${t.slice(0, 89).trimEnd()}…` : t}"`; };

export function nextThing(p: PaiProfile, now: Date = new Date()): NextThing {
  const last = p.checkins[0];
  const since = last ? now.getTime() - Date.parse(last.at) : now.getTime() - Date.parse(p.created);
  const doing = p.outcome || p.experiment;
  if (!doing && !Object.values(p.talk).some((v) => v.trim())) return { kind: 'talk', title: 'Tell me a little about you', why: 'I have no answers from you yet, so my help would be general.', button: 'Answer a few questions' };
  if (!doing) return { kind: 'outcome', title: 'Pick one thing to work on', why: 'I know a little about you, but not what you want first.', button: 'Pick an outcome' };
  if (last?.change.trim() && since < 7 * DAY) return { kind: 'ask', title: 'Work on what you want to change', why: `Last time you said you want to change ${quote(last.change)}.`, button: 'Put this in the plan box', job: last.change.trim() };
  if (since >= (last ? 7 : 1) * DAY) return { kind: 'checkin', title: 'Tell me how it went', why: `You are working on ${quote(doing)}. What happened helps me suggest the next step.`, button: 'Check in' };
  if (!p.never.length) return { kind: 'rules', title: 'Set a rule for me', why: 'You have not told me what I should never do.', button: 'Choose my rules' };
  return { kind: 'draft', title: 'Check a draft before you send it', why: p.lessons.length ? `You have taught me ${p.lessons.length} lesson${p.lessons.length === 1 ? '' : 's'}. Checking a draft can show another.` : 'When you catch a mistake, I can keep the lesson for next time.', button: 'Check a draft' };
}
