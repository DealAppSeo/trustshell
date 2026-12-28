/**
 * A PAI a person can use in ANY AI: their rules, goals and lessons as one plain Markdown note, and
 * the way back, which turns what that AI learned into lessons the person approves one at a time.
 *
 * Nothing here opens a socket or names a vendor. The note is text: paste it into a chat, or save it
 * as the instructions file a coding agent or a model on your own computer reads. It takes a profile
 * and nothing else, so the key for the public ID cannot be in it, and the public ID and the private
 * progress log are left out on purpose.
 */
import { calledName, type PaiProfile } from './pai-profile';

/** The parts of the memory, in the order the note lists them. `on` is what is ticked to begin with: the more personal parts start off. */
export const PARTS = [
  { id: 'rules', label: 'Rules you set', on: true },
  { id: 'goals', label: 'What you are working on', on: true },
  { id: 'lessons', label: 'Lessons you approved', on: true },
  { id: 'about', label: 'About you, from your interview', on: false },
  { id: 'recent', label: 'Your check-ins', on: false },
] as const;
export type Part = (typeof PARTS)[number]['id'];
export const DEFAULT_PARTS: Part[] = PARTS.filter((p) => p.on).map((p) => p.id);

export const MAX_LESSONS = 10; // ponytail: the profile format refuses more than 10; raising it needs a new profile version, or older pages refuse the backup
const MAX_LESSON_CHARS = 300;

/** One line of text: a typed answer cannot start a heading or a list of its own in the note. */
const one = (s: string) => s.replace(/\s+/g, ' ').trim();
const bullets = (items: string[]) => items.map(one).filter(Boolean).map((s) => `- ${s}`).join('\n');
const said = (label: string, s: string) => (one(s) ? `${label}: ${one(s)}` : '');

const BODY: Record<Part, { title: string; text: (p: PaiProfile) => string }> = {
  rules: { title: 'Rules you must follow', text: (p) => bullets(['Advise and draft. Never say you did something you did not do.', ...p.never]) },
  goals: { title: 'What I am working on', text: (p) => bullets([said('Outcome', p.outcome || p.firstJob), said('What counts as progress', p.progress), said('This week', p.experiment), said('My working statement', p.ikigai)]) },
  lessons: { title: 'Lessons I approved', text: (p) => bullets(p.lessons.map((l) => l.text)) },
  about: {
    title: 'About me',
    text: (p) => bullets([
      said('What I bring', p.talk.gives), said('What people ask me for', p.talk.asked), said('Who I want to help', p.talk.who), said('What I want to change', p.talk.change),
      said(one(p.talk.followQ) || 'Also', p.talk.followA), said('My strength', p.superpower),
      ...p.habits.map((h) => said(h.kind === 'start' ? 'A habit I am starting' : 'A habit I am stopping', h.text)),
    ]),
  },
  recent: { title: 'What I tried lately', text: (p) => bullets(p.checkins.map((c) => [`${c.at.slice(0, 10)}, I tried: ${one(c.tried)}`, said('What happened', c.happened), said('What I want to change', c.change)].filter(Boolean).join('. '))) },
};

/** Which parts have something in them, so the page offers no empty box. Rules always do. */
export const filledParts = (p: PaiProfile): Part[] => PARTS.map((x) => x.id).filter((id) => BODY[id].text(p));

/** The note. Only the parts asked for, and only those that hold something. */
export function paiBrief(p: PaiProfile, parts: readonly Part[]): string {
  const called = one(calledName(p));
  const intro = `You are ${one(p.paiName) || 'my PAI'}, my personal AI helper and chief of staff.${called ? ` Call me ${called}.` : ''} Help me decide what to do next, in plain words.`;
  const sections = PARTS.filter((x) => parts.includes(x.id)).flatMap(({ id }) => {
    const text = BODY[id].text(p);
    return text ? [`## ${BODY[id].title}\n${text}`] : [];
  });
  const learn = '## How we learn\nWhen I ask "What did you learn?", answer with at most three lines. Start each line with LESSON: and write one short rule that would have made your help better. Use only what happened in this chat. If there is nothing, say so.';
  return [`# ${one(p.paiName) || 'My PAI'}`, intro, ...sections, learn].join('\n\n') + '\n';
}

const same = (s: string) => one(s).toLowerCase().replace(/[.!]+$/, '');

/**
 * The LESSON: lines in an answer the person brings back. Suggestions only: the page shows each as
 * plain text and saves none until the person presses Keep on it. Ones already saved are left out.
 */
export function readLessons(answer: string, have: readonly { text: string }[]): string[] {
  const seen = new Set(have.map((l) => same(l.text)));
  const out: string[] = [];
  for (const line of answer.split(/\r?\n/)) {
    const m = /^[\s>*_-]*(?:\d+[.)]\s*)?[*_]*lesson(?: ?\d+)?[*_]*:[*_]*(.+)$/i.exec(line.slice(0, 2000));
    const text = m ? one(m[1].replace(/\*\*/g, '')).slice(0, MAX_LESSON_CHARS) : '';
    if (!text || seen.has(same(text))) continue;
    seen.add(same(text));
    out.push(text);
  }
  return out.slice(0, MAX_LESSONS);
}
