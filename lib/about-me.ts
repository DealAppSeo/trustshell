/**
 * /about-me — the no-install interview. Seven fixed questions become the SAME `.trustshell/profile.md`
 * that `trustshell init` writes (rendered by src/lib/profile.ts, so the two cannot drift), plus the
 * plain text a person pastes into any AI chat.
 *
 * PURE and browser-safe: no fetch, no storage, no node imports. The page's "nothing is sent" line rests on
 * that, and tests/about-me.test.ts fails if a network or storage call appears here or in the page.
 *
 * Fixed questions on purpose: PurposeHub generated its questions per user, so no two people answered the
 * same thing and nobody had checked the wording. The order is its good part: easy first, deep last.
 */
import { defaultProfile, renderProfile, type Profile } from '../src/lib/profile';

export interface AboutMeQuestion {
  id: 'story' | 'joy' | 'now' | 'values' | 'people' | 'style' | 'never';
  ask: string;
  /** Why the question is asked. Shown under it. */
  why: string;
  /** What a good answer looks like. */
  example: string;
  /** One line that teaches the person how an AI uses this answer. */
  tip: string;
  /** True when each line of the answer is its own entry. */
  list?: boolean;
}

export const ABOUT_ME_QUESTIONS: readonly AboutMeQuestion[] = [
  {
    id: 'story',
    ask: 'Who are you, and what have you spent your working life doing?',
    why: 'So an AI starts from your real experience instead of guessing.',
    example: 'I ran a print shop for 18 years and now teach small-business owners.',
    tip: 'An AI gives generic answers to a stranger. Two sentences about you is enough to change that.',
  },
  {
    id: 'joy',
    ask: 'What do you lose track of time doing?',
    why: 'What you enjoy is usually what you can keep doing long enough for it to pay.',
    example: 'Explaining pricing to people who are scared of it.',
    tip: 'Ask an AI for ideas "that use this" and it will stop suggesting things you would hate.',
  },
  {
    id: 'now',
    ask: 'What are you working on now, or want to start?',
    why: 'So every answer points at the thing in front of you.',
    example: 'A 30-day video series about turning what you know into side income.',
    tip: 'Change this line whenever your project changes. It is the one that goes stale first.',
  },
  {
    id: 'values',
    ask: 'What matters most to you? Up to three, most important first, one per line.',
    why: 'When two good options clash, this is how an AI should choose for you.',
    example: 'Plain words over jargon\nFamily time is not negotiable',
    tip: 'Order matters. An AI told what comes first can settle a trade-off without asking you.',
    list: true,
  },
  {
    id: 'people',
    ask: 'Who do you most want to help? One per line. Add "because ..." if you like.',
    why: 'Work is easier to sell, and to keep doing, when you know who it is for.',
    example: 'First-time founders over 40 because I was one',
    tip: 'Name a real kind of person. "Everyone" gives an AI nothing to aim at.',
    list: true,
  },
  {
    id: 'style',
    ask: 'How should an AI talk to you?',
    why: 'So you stop re-asking for "shorter" or "simpler" in every chat.',
    example: 'Direct, short, one example, one next step at a time',
    tip: 'This is the answer you will feel first: the very next reply changes.',
  },
  {
    id: 'never',
    ask: 'What must never happen? One per line.',
    why: 'These are your red lines. An AI should refuse rather than cross them.',
    example: 'Never share my client list\nDo not promise income results in anything you write for me',
    tip: 'Write them as rules. A chat AI will usually follow them, but it is not forced to: check its work.',
    list: true,
  },
] as const;

export type AboutMeAnswers = Partial<Record<AboutMeQuestion['id'], string>>;

/**
 * One safe line: no line breaks, and nothing the profile parser would read as a heading or a comment.
 * Angle brackets are dropped one character at a time: removing the "<!--" sequence leaves "<!<!----" able to
 * rebuild it (CodeQL, #753).
 */
const line = (s: string) => s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().replace(/^#+\s*/, '');
const lines = (s: string | undefined) => (s ?? '').split(/\r?\n/).map(line).filter(Boolean);

export function toProfile(a: AboutMeAnswers): Profile {
  const p = defaultProfile();
  p.identity = line(a.story ?? '');
  const joy = line(a.joy ?? '');
  p.context = [line(a.now ?? ''), joy && `What I lose track of time doing: ${joy}`].filter(Boolean).join(' ');
  p.values = lines(a.values);
  p.people = lines(a.people).map((l) => {
    const m = l.match(/^(.*?)\s+because\s+(.*)$/i);
    return m ? { who: m[1]!, why: m[2]! } : { who: l, why: '' };
  });
  const tone = line(a.style ?? '');
  if (tone) p.style = { tone };
  p.constraints = lines(a.never);
  return p;
}

/** The file. Same bytes `trustshell init` plus `profile add` would have produced for these answers. */
export const profileFile = (a: AboutMeAnswers): string => renderProfile(toProfile(a));

/**
 * The text to paste into any AI. Same section wording as `trustshell bundle context` (src/lib/bundle.ts
 * brainContext), which cannot be imported here because it pulls in node:crypto. The test pins the two together.
 * ponytail: no injection screen here, unlike brainContext. The text is the person's own, typed a minute ago,
 * going to their own chat. Add the screen if this page ever renders someone else's file.
 */
export function pasteText(a: AboutMeAnswers): string {
  const p = toProfile(a);
  const out: string[] = ['# About me (written by me, for any AI I use)'];
  if (p.identity) out.push('', 'Identity:', p.identity);
  if (p.context) out.push('', 'Standing context:', p.context);
  if (p.values.length) out.push('', 'Values, most important first:', ...p.values.map((v, i) => `${i + 1}. ${v}`));
  if (p.people.length) out.push('', 'People they help:', ...p.people.map((x) => `- ${x.who}${x.why ? ` (why: ${x.why})` : ''}`));
  if (p.style.tone) out.push('', `Style: tone: ${p.style.tone}`);
  if (p.constraints.length) out.push('', 'Constraints that must hold:', ...p.constraints.map((c, i) => `${i + 1}. ${c}`));
  return out.join('\n') + '\n';
}

export const hasAnswers = (a: AboutMeAnswers): boolean => Object.values(a).some((v) => v && line(v));

/**
 * The "ways you could earn" step. It is a question, not an answer: the page calls no model, so it hands the
 * person the question to ask whichever AI they paste into. Fixed wording, so two people's results can be
 * compared and the rules (no income promise, one risk each, stay inside my constraints) are always there.
 */
export const EARN_QUESTION = [
  'Using only what I told you above, suggest three ways I could earn money online with what I already know.',
  'For each one give me, in plain words:',
  '- what I would sell, and to whom (one line)',
  '- the first step I can do this week in under two hours',
  '- what it costs to start',
  '- the biggest reason it might not work',
  'Do not promise or estimate income. Stay inside my constraints.',
  'If one fact from me would change your answer, ask me that one question first.',
].join('\n');

export const earnPrompt = (a: AboutMeAnswers): string => [pasteText(a), EARN_QUESTION, ''].join('\n');
