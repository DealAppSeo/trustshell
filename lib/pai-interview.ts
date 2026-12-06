/**
 * The PAI interview: four questions, one at a time, one follow-up worded from an answer the person
 * actually gave, then a reflection, a working statement and one small experiment.
 *
 * IT IS A SCRIPT, NOT A MODEL, AND IT SENDS NOTHING. Every sentence below is built from the
 * person's own words by the functions in this file, in their browser. That is why the page can say
 * "nothing you answer here leaves this device" and have it be true, and why the interview still
 * works when the engine is down or out of free calls. (Same reasoning as lib/onboarding-talk.ts.)
 * A model is asked only later, for a plan, and only when the person presses the button for one.
 *
 * NO DIAGNOSIS, NO PROMISE. The reflection repeats what was said and names where two answers meet.
 * It never tells a person who they are. The statement is called a working statement and is theirs
 * to edit; the page keeps only what they tick.
 */
import type { Talk } from './pai-profile';

export type Slot = 'gives' | 'asked' | 'who' | 'change';
export interface Question { slot: Slot | 'follow'; text: string; why: string; placeholder: string }

export const QUESTIONS: readonly Question[] = [
  { slot: 'gives', text: 'What gives you energy?', why: 'So the first thing you try is something you would want to do again.', placeholder: 'For example: explaining things, fixing what is broken, being outdoors.' },
  { slot: 'asked', text: 'What do people already ask you for help with?', why: 'It is the clearest sign of what you are good at.', placeholder: 'For example: their resume, their computer, how to say something hard.' },
  { slot: 'who', text: 'Who would you most like to help?', why: 'So a next step has a real person in it.', placeholder: 'For example: new parents, my team, people starting over.' },
  { slot: 'change', text: 'What would you like to change in your own life?', why: 'So this is useful to you, not only to other people.', placeholder: 'For example: more time, less worry about money, a new kind of work.' },
];

const clean = (s: string | undefined, n = 80) => {
  const t = String(s ?? '').trim().replace(/\s+/g, ' ').replace(/[.!?,;:]+$/, '');
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
/** "explaining AI to beginners" from "I love explaining AI to beginners." Lower-cases only a leading capital. */
const phrase = (s: string, n = 80) => {
  const t = clean(s, n).replace(/^(i (really )?(love|like|enjoy)|i'?m good at|helping( people)?( with)?|people ask me (for|about|to)|mostly|usually|probably)\s+/i, '');
  return /^[A-Z][a-z]/.test(t) && !/^I\b/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
};

/**
 * The one follow-up, about an answer that was really given. PURE. null when everything was skipped:
 * there is nothing to follow up on, and a made-up question would pretend there was.
 * The order is what a first experiment most needs: something concrete people ask for, then who, then
 * what gives energy, then what they want to change.
 */
export function followUp(t: Talk): Question | null {
  const why = 'One more, about something you said.';
  if (t.asked.trim()) return { slot: 'follow', why, placeholder: 'One real question is plenty.', text: `You said people ask you about "${clean(t.asked, 70)}". What is one question you get again and again?` };
  if (t.who.trim()) return { slot: 'follow', why, placeholder: 'A sentence is plenty.', text: `You said you would like to help "${clean(t.who, 70)}". What is one thing they struggle with that you could make easier?` };
  if (t.gives.trim()) return { slot: 'follow', why, placeholder: 'A sentence is plenty.', text: `You said "${clean(t.gives, 70)}" gives you energy. When did you last get to do that, and what made it possible?` };
  if (t.change.trim()) return { slot: 'follow', why, placeholder: 'A sentence is plenty.', text: `You said you would like to change "${clean(t.change, 70)}". What is the smallest sign that it had started to change?` };
  return null;
}

/** What it heard, in the person's words, and nothing they did not say. PURE. */
export function reflect(t: Talk): string {
  const bits = [
    t.gives.trim() && `"${clean(t.gives)}" gives you energy`,
    t.asked.trim() && `people come to you about "${clean(t.asked)}"`,
    t.followA.trim() && `when I asked more, you said "${clean(t.followA, 110)}"`,
    t.who.trim() && `you would like to help "${clean(t.who)}"`,
    t.change.trim() && `in your own life you would like to change "${clean(t.change)}"`,
  ].filter(Boolean);
  if (!bits.length) return 'You skipped every question, which is fine. I kept nothing, and there is nothing for me to reflect back.';
  const meet = t.gives.trim() && t.asked.trim() ? ' The first two are worth a second look: one is what you like doing, the other is what people already trust you with.' : '';
  return `Here is what I heard, in your words: ${bits.join('; ')}.${meet} Tell me which parts feel true.`;
}

/**
 * A first draft of a working statement, for the person to rewrite. PURE. '' when there is too little
 * to build one from; the page then shows an empty box and says so.
 */
export function ikigaiDraft(t: Talk): string {
  const good = phrase(t.asked || t.gives);
  if (!good) return '';
  const who = t.who.trim() ? ` for ${phrase(t.who)}` : '';
  const energy = t.gives.trim() && t.asked.trim() ? `, because ${phrase(t.gives)} gives me energy` : '';
  const change = t.change.trim() ? `, in a way that moves me toward ${phrase(t.change)}` : '';
  return `I want to use what people already come to me for (${good})${who}${energy}${change}.`;
}

/** One small thing to try this week, sized to twenty minutes. PURE. '' when every question was skipped. */
export function experiment(t: Talk): string {
  const who = t.who.trim() ? phrase(t.who, 60) : 'one person you already know';
  if (t.followA.trim() && t.asked.trim()) return `This week, take twenty minutes and answer this once, in one take, for ${who}: "${clean(t.followA, 110)}". Send it to one person and ask what was unclear.`;
  if (t.asked.trim()) return `This week, take twenty minutes and write down the three things you say most often about ${phrase(t.asked, 60)}. Show them to ${who} and ask which one helped.`;
  if (t.gives.trim()) return `This week, put twenty minutes in your calendar for ${phrase(t.gives, 60)}, and do it for ${who}. Afterwards, note one thing that went better than you expected.`;
  if (t.change.trim()) return `This week, take twenty minutes and write the smallest first step toward ${phrase(t.change, 60)}. Tell ${who} what it is, so someone else knows.`;
  if (t.who.trim()) return `This week, ask ${who} one question: what is the hardest part of your week? Write down the answer and nothing else.`;
  return '';
}

/**
 * Outcomes to choose from, most concrete first, built from what was kept. The page adds "something else". PURE.
 *
 * The label IS what is sent for a plan, and nothing else from the interview goes with it. So each
 * label carries the words a plan needs: on 2026-12-05 a person who said people ask them about
 * letters to a landlord picked "Help one of: Older people on my street" and got a plan about
 * groceries, because the label was all the model saw. The person reads the label before they tap it.
 */
export function outcomeChoices(t: Talk, kept: { experiment: string }): string[] {
  const about = t.asked.trim() ? ` with ${phrase(t.asked, 70)}` : '';
  return [
    kept.experiment.trim() && `Try my small experiment: ${clean(kept.experiment, 230)}`,
    t.change.trim() && `Make a start on: ${clean(t.change, 60)}`,
    t.who.trim() && `Help ${phrase(t.who, 60)}${about}`,
  ].filter((x): x is string => !!x);
}

/**
 * The next step and the prompt when no model answered (the engine is down, or today's free plans
 * are used). Built from the person's own outcome, so the walk never dead-ends. PURE.
 */
export function scriptedStep(outcome: string, progress: string, experimentText: string): { step: string; prompt: string } {
  const goal = clean(outcome, 120) || 'the thing I told you about';
  const sign = progress.trim() ? ` I will count it as progress when: ${clean(progress, 120)}.` : '';
  return {
    step: experimentText.trim() && /experiment/i.test(outcome) ? experimentText.trim() : `Spend twenty minutes today on the first small piece of this: ${goal}. Stop when the time is up and write one line about what happened.`,
    prompt: `I want to: ${goal}.${sign} Ask me up to three short questions, one at a time, then give me one first step I can finish in twenty minutes. If you are not sure about a fact, say so instead of guessing.`,
  };
}
