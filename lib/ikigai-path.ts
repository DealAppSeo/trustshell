/**
 * The short interview (/ikigai): what you like, what people ask you for, what usually
 * stops you, then one tiny habit and one small way to get paid, with a first post to finish.
 *
 * A SCRIPT, NOT A MODEL, like lib/pai-interview.ts, whose follow-up it reuses. It runs in the
 * visitor's browser and sends nothing. The next question depends on the answer before it, and later
 * questions come back to what was said earlier (echo). Colors and music: lib/ikigai-mood.ts.
 *
 * HONEST BY RULE. A strength is shown with its evidence ("someone has paid", "thanked, not paid yet",
 * "not tested yet"). A snag is the one the person picked, never one we inferred. Nothing here says
 * what anyone will earn: nobody has measured it, and the page says that too.
 */
import { followUp } from './pai-interview';
import type { Talk } from './pai-profile';

export type StepId = 'gives' | 'asked' | 'thanked' | 'follow' | 'paid' | 'who' | 'feel' | 'snag' | 'show' | 'anchor';
export type Paid = 'yes' | 'thanked' | 'no' | '';
export type Snag = 'finish' | 'time' | 'seen' | 'say' | 'judge' | 'money' | '';
export type Show = 'camera' | 'voice' | 'write' | 'behind' | '';
export type Anchor = 'coffee' | 'lunch' | 'desk' | 'night' | '';
/** The one question about the page's own color and tune. Until it is answered, neither changes. */
export type Feel = 'orange' | 'blue' | 'green' | 'pink' | 'purple' | '';
/** The questions with fixed choices. Each also takes the person's own words, kept in `own`. */
export type Choice = 'paid' | 'feel' | 'snag' | 'show' | 'anchor';
export const isChoice = (id: StepId): id is Choice => id === 'paid' || id === 'feel' || id === 'snag' || id === 'show' || id === 'anchor';
export interface Answers { talk: Talk; paid: Paid; snag: Snag; show: Show; anchor: Anchor; feel?: Feel; own?: Partial<Record<Choice, string>> }

export interface Step {
  id: StepId; text: string; why: string;
  /** Typed answers: an example, and ideas a person can tap instead of typing. */
  placeholder?: string; ideas?: readonly string[];
  /** Tapped answers. */
  options?: readonly { id: string; label: string }[];
}

/** What sort of thing they enjoy, from plain word rules. '' when no rule fits: then nothing is assumed. */
export type Kind = 'make' | 'fix' | 'teach' | 'care' | 'order' | 'move' | '';
const KINDS: readonly [Exclude<Kind, ''>, RegExp][] = [
  ['fix', /\b(fix|repair|mend|build|bike|car\b|cars\b|engine|computer|phone|cod(e|ing)\b|program|tool|wood|diy\b|solv|puzzle)/i],
  ['care', /\b(listen|car(e|es|ing)\b|comfort|nurs|bab(y|ies)\b|kid|child|parent|dog|cats?\b|pets?\b|animal|friend|counsel|pray)/i],
  ['teach', /\b(teach|explain|coach|train|tutor|mentor|speak|talk|read|learn|writ|stor(y|ies)\b|language|history)/i],
  ['make', /\b(draw|paint|cook|bak(e|ing)|design|photo|music|sing(ing)?\b|guitar|piano|sew|knit|craft|garden|decorat|look good|film|video|art\b|danc|making)/i],
  ['order', /\b(organi[sz]|plan(s|ning)?\b|budget|tidy|clean|spreadsheet|lists?\b|schedul|number|account|sort)/i],
  ['move', /\b(run\b|running|gym|fit\b|fitness|sport|hik|walk|swim|yoga|outdoor|football|soccer|surf|fishing|climb)/i],
];
/** The rule that matches earliest in what they enjoy, or else in what people ask them for. PURE. */
export function kindOf(a: Answers): Kind {
  for (const text of [a.talk.gives, a.talk.asked]) {
    const hits = KINDS.map(([k, re]) => [k, text.search(re)] as const).filter(([, i]) => i >= 0).sort((x, y) => x[1] - y[1]);
    if (hits.length) return hits[0][0];
  }
  return '';
}
const ASKED_IDEAS: Record<Kind, readonly string[]> = {
  '': ['their phone or computer', 'how to use AI', 'hard conversations', 'budgets', 'getting fit', 'their kids', 'writing something'],
  fix: ['their phone or computer', 'something broken at home', 'their car or bike', 'setting up something new', 'how to use AI'],
  care: ['hard conversations', 'their kids', 'a bad day', 'looking after a parent'],
  teach: ['how to use AI', 'homework', 'a letter they do not understand', 'writing something', 'hard conversations'],
  make: ['photos', 'food for a party', 'how something should look', 'a gift idea'],
  order: ['budgets', 'planning a trip', 'their resume', 'a messy room'],
  move: ['getting fit', 'where to walk or hike', 'a plan to start', 'getting out of the house'],
};
const WHO_IDEAS: Record<Kind, readonly string[]> = {
  '': ['new parents', 'small shop owners', 'students', 'people starting over', 'people with a side hustle', 'older people'],
  fix: ['older people', 'small shop owners', 'single parents', 'students'],
  care: ['new parents', 'older people', 'people looking after someone', 'people starting over'],
  teach: ['students', 'people new to the country', 'people going back to work', 'people with a side hustle', 'new parents'],
  make: ['small shop owners', 'couples planning a wedding', 'new parents', 'local groups'],
  order: ['small shop owners', 'people with a side hustle', 'busy parents', 'students', 'people starting over'],
  move: ['people over 60', 'new parents', 'people who hate gyms', 'people who sit all day'],
};

const SHOWS = [
  { id: 'camera', label: 'On camera, talking' },
  { id: 'voice', label: 'My voice, not my face' },
  { id: 'write', label: 'In writing' },
  { id: 'behind', label: 'Behind the scenes, for someone else' },
] as const;

/** Their words in quotes, cut to fit inside a sentence. */
const said = (s: string) => { const t = s.trim().replace(/\s+/g, ' ').replace(/[.!,;:]+$/, '').replace(/"/g, "'"); return `"${t.length > 70 ? `${t.slice(0, 69).trimEnd()}…` : t}"`; };

/** The step's words. They change with the answers so far. PURE. */
export function stepFor(id: StepId, a: Answers): Step {
  switch (id) {
    case 'gives': return { id, text: 'What makes time fly for you?', why: 'Two hours pass and you did not notice.', placeholder: 'For example: fixing old bikes.', ideas: ['explaining things', 'fixing things', 'cooking', 'making things look good', 'listening to people', 'organizing', 'walking or sport'] };
    case 'asked': return { id, text: 'What do people already ask you for help with?', why: 'Other people often see your strengths before you do.', placeholder: 'For example: their resume.', ideas: ASKED_IDEAS[kindOf(a)] };
    case 'thanked': return { id, text: 'Then try this one: what did someone last thank you for?', why: 'It can be small. Small and real beats big and vague.', placeholder: 'For example: filling in a form for my neighbor.' };
    case 'follow': return { id, text: followUp(a.talk)?.text ?? '', why: 'Your answer becomes your first post.', placeholder: 'For example: how do I explain the gap?' };
    case 'paid': return { id, text: a.talk.asked.trim() ? `Honestly: has anyone paid you for help with ${said(a.talk.asked)}?` : 'Honestly: has anyone paid you for that?', why: 'Any answer is fine. It decides where you start.', options: [{ id: 'yes', label: 'Yes, at least once' }, { id: 'thanked', label: 'Thanked, but not paid' }, { id: 'no', label: 'Not yet' }] };
    case 'who': return { id, text: 'Who would you most like to help?', why: 'A real person makes every next step easier.', placeholder: 'For example: people going back to work.', ideas: WHO_IDEAS[kindOf(a)] };
    case 'feel': return { id, text: 'Just for fun: which color and kind of music feel like you?', why: 'There is no wrong answer, and you can skip it.', options: [{ id: 'orange', label: 'Orange and warm' }, { id: 'blue', label: 'Blue and calm' }, { id: 'green', label: 'Green and lively' }, { id: 'pink', label: 'Pink and bright' }, { id: 'purple', label: 'Purple and dreamy' }] };
    case 'snag': return {
      id, text: 'What usually stops you?', why: 'Be straight about it. The plan works around it instead of pretending it is not there.', options: [
        { id: 'finish', label: "I start things and don't finish" }, { id: 'time', label: 'I never find the time' }, { id: 'seen', label: 'I hate being seen or heard' },
        { id: 'say', label: "I don't know what to say" }, { id: 'judge', label: 'I worry what people will think' }, { id: 'money', label: 'I feel bad asking for money' },
      ],
    };
    case 'show': return a.snag === 'seen'
      ? { id, text: 'Which of these feels fine?', why: 'You never have to show your face.', options: SHOWS.filter((s) => s.id === 'write' || s.id === 'behind') }
      : { id, text: a.talk.who.trim() ? `Picture one of them: ${said(a.talk.who)}. How would you rather show up?` : 'How would you rather show up?', why: 'Pick the one you would still do on a bad day.', options: SHOWS };
    case 'anchor': return { id, text: 'What do you already do every day, without fail?', why: 'Pick the one you never miss. Your new habit goes right after it.', options: [{ id: 'coffee', label: 'Pour my morning drink' }, { id: 'lunch', label: 'Eat lunch' }, { id: 'desk', label: 'Sit down at my desk' }, { id: 'night', label: 'Brush my teeth at night' }] };
  }
}

/**
 * The line above a question: what they said a moment ago, or several questions ago, brought back.
 * It quotes them and never judges them. '' when there is nothing of theirs to bring back. PURE.
 */
export function echo(id: StepId, a: Answers): string {
  const gives = a.talk.gives.trim() && said(a.talk.gives); const asked = a.talk.asked.trim() && said(a.talk.asked);
  const who = a.talk.who.trim() && said(a.talk.who); const ask = a.talk.followA.trim() && said(a.talk.followA);
  const own = (c: Choice) => (a.own?.[c]?.trim() ? said(a.own[c]) : '');
  if (id === 'who' && own('paid')) return `About being paid, you wrote ${own('paid')}. Now think about who comes next.`;
  if (id === 'show' && own('snag')) return `You wrote ${own('snag')}. How you show up should work around that.`;
  if (id === 'anchor' && own('show')) return `Last one. You wrote ${own('show')}${who ? `, about showing up for ${who}` : ''}.`;
  if (id === 'snag' && own('feel')) return `You wrote ${own('feel')}. Now, the honest one.`;
  switch (id) {
    case 'gives': case 'thanked': case 'feel': return '';
    case 'asked': return gives ? `You said ${gives}.` : '';
    case 'follow': return gives && asked ? `So you enjoy ${gives}, and people come to you.` : '';
    case 'paid': return ask ? `${ask} is a real question from a real person. It becomes your first post.` : '';
    case 'who': return a.paid === 'yes' ? 'Someone has already paid you. Now think about who comes next.'
      : a.paid === 'thanked' ? 'Being thanked counts. It means the help was real.'
        : a.paid === 'no' ? 'Not yet is fine. You start with one person, not with a price.'
          : gives ? `Keep ${gives} in mind for this one.` : '';
    case 'snag': return gives && who ? `Back at the start you said ${gives}. Now you have someone to do it for: ${who}. So what gets in the way?`
      : who ? `You have someone in mind: ${who}. So what gets in the way?` : gives ? `You already enjoy ${gives}. So what gets in the way?` : '';
    case 'show': return a.snag === 'finish' ? 'Then your first step has to be too small to leave half done.'
      : a.snag === 'time' ? 'Then your new habit has to fit in thirty seconds.'
        : a.snag === 'say' ? (ask ? `You already have something to say. People keep asking you ${ask}.` : 'Then you will only answer questions people really ask.')
          : a.snag === 'judge' ? 'Then one person you trust sees it first.'
            : a.snag === 'money' ? 'Then you practice the price alone, before anyone hears it.' : '';
    case 'anchor': return `Last one.${a.show && who ? ` This is for ${who}.` : ''}`;
  }
}

/** What comes after this step, given the answers. null is the end. PURE. */
export function nextStep(id: StepId, a: Answers): StepId | null {
  const asked = !!a.talk.asked.trim();
  switch (id) {
    case 'gives': return 'asked';
    case 'asked': return asked ? 'follow' : 'thanked';
    case 'thanked': return asked ? 'follow' : 'who';
    case 'follow': return 'paid';
    case 'paid': return 'who';
    case 'who': return 'feel';
    case 'feel': return 'snag';
    case 'snag': return 'show';
    case 'show': return 'anchor';
    case 'anchor': return null;
  }
}

/** Steps still to come if this one is answered. A typed step not answered yet counts as answered. PURE. */
export function stepsLeft(id: StepId, a: Answers): number {
  const likely: Answers = a.talk.asked.trim() || !['gives', 'asked', 'thanked'].includes(id) ? a : { ...a, talk: { ...a.talk, asked: 'x' } };
  let n = 0;
  for (let s = nextStep(id, likely); s; s = nextStep(s, likely)) n += 1;
  return n;
}

const short = (s: string, n = 110) => { const t = s.trim().replace(/\s+/g, ' ').replace(/[.!?,;:]+$/, ''); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
/** Lower-case a leading capital mid-sentence, but leave "I", "AI" and "CVs" alone. */
const mid = (s: string, n?: number) => { const t = short(s, n); return /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t; };

/** A first line to rewrite, from their own words. '' when there is too little. PURE. */
export function workingStatement(a: Answers): string {
  const who = mid(a.talk.who, 80); const gives = mid(a.talk.gives, 80);
  if (a.talk.asked.trim()) return `I want to help ${who || 'people'} with this: ${mid(a.talk.asked, 80)}.${gives ? ` I lose track of time when I am doing this: ${gives}.` : ''}`;
  return gives ? `I want to do more of this: ${gives}.${who ? ` And I want it to help ${who}.` : ''}` : '';
}

/** The strength and how well it has been tested. PURE. null when they named nothing. */
export function strength(a: Answers): { text: string; evidence: string } | null {
  if (!a.talk.asked.trim()) {
    return a.talk.gives.trim() ? { text: `You enjoy this: ${mid(a.talk.gives, 80)}.`, evidence: 'Not tested yet. Enjoying it is a good start, but you have not said that anyone asks you for it.' } : null;
  }
  return {
    text: `People come to you for this: ${mid(a.talk.asked, 80)}.`,
    evidence: a.own?.paid?.trim() ? `About money you wrote ${said(a.own.paid)}. We have not checked it, so treat it as a good guess.`
      : a.paid === 'yes' ? 'Strong evidence. Someone has paid for it.'
      : a.paid === 'thanked' ? 'Promising. People thank you for it, but nobody has tested it with money yet.'
        : 'Early. Nobody has paid for it that you have told us, so treat it as a good guess.',
  };
}

const SNAGS: Record<Exclude<Snag, ''>, { text: string; plan: string; tiny: string }> = {
  finish: { text: "You start things and don't finish.", plan: 'So the first step has to be too small to leave half done.', tiny: 'write one sentence of my post, then stop' },
  time: { text: 'You never find the time.', plan: 'So we borrow thirty seconds from something you already do.', tiny: 'type one idea into my phone' },
  seen: { text: 'You hate being seen or heard.', plan: 'So nothing here needs your face or your voice.', tiny: 'write down one question someone asked me' },
  say: { text: "You don't know what to say.", plan: 'So you only answer questions people really ask you.', tiny: 'write down one question someone asked me' },
  judge: { text: 'You worry what people will think.', plan: 'So the first version goes to one person you trust, not to everyone.', tiny: 'send one line of my post to one person I trust' },
  money: { text: 'You feel bad asking for money.', plan: 'So you practice the price alone before anyone hears it.', tiny: 'say my price out loud once, alone' },
};
export const snagOf = (a: Answers) => a.own?.snag?.trim()
  ? { text: `In your words: ${said(a.own.snag)}.`, plan: 'So keep the first step small enough to get past that.', tiny: 'write down one question someone asked me' }
  : a.snag ? SNAGS[a.snag] : null;

const ANCHORS: Record<Exclude<Anchor, ''>, string> = { coffee: 'I pour my morning drink', lunch: 'I eat lunch', desk: 'I sit down at my desk', night: 'I brush my teeth at night' };
/** One habit in the shape BJ Fogg teaches in Tiny Habits: after something you already do, something tiny, then a small celebration. PURE. */
export function tinyHabit(a: Answers): string {
  const cue = a.own?.anchor?.trim() ? `My cue is ${said(a.own.anchor)}. Right after it,` : `After ${a.anchor ? ANCHORS[a.anchor] : 'something I already do every day'},`;
  return `${cue} I will ${snagOf(a)?.tiny ?? 'write down one question someone asked me'}. Then I will smile and say "that counts".`;
}

/** The idea in one line, in their own words. The first thing the ending says. */
export function idea(a: Answers): string {
  const who = mid(a.talk.who, 60), asked = mid(a.talk.asked, 60);
  return a.show === 'behind' || !who || !asked ? `${paidPath(a).title}.` : `Help ${who} with this: ${asked}.`;
}

export interface PaidPath { title: string; steps: string[]; ai: string; you: string }
/** One small, real way to get paid with social media and an AI helper. No sum, no promise. PURE. */
export function paidPath(a: Answers): PaidPath {
  if (a.show === 'behind') {
    return {
      title: 'Write the posts for someone who hates posting',
      steps: [
        'Pick one small business or busy person you already know.',
        'Make them three sample posts from what they already tell their customers.',
        a.paid === 'yes' ? 'Show them the three posts and name your price for a week of them.' : 'Give them those three free. If they want more, agree on a weekly price.',
      ],
      ai: 'turns their words into drafts, captions and a week of ideas.', you: 'check every fact with them and get a yes before anything goes out.',
    };
  }
  const make = a.own?.show?.trim() ? `Answer it the way you wrote you would: ${said(a.own.show)}.`
    : a.show === 'camera' ? 'Film yourself answering it in under 45 seconds. One take.'
    : a.show === 'voice' ? 'Record your answer in under 45 seconds, over one simple picture or clip, with captions.'
      : 'Write your answer in under 120 words.';
  const take = !a.talk.asked.trim() ? 'Pick one question a beginner would ask about what you enjoy.' : a.talk.followA.trim() ? 'Take the question people keep asking you.' : 'Pick one question people ask you.';
  const judge = a.snag === 'judge' ? 'Show it to one person you trust. Then post' : 'Post';
  return {
    title: 'Answer one real question in public',
    steps: [
      `${take} ${make}`,
      `${judge} it where ${mid(a.talk.who, 60) || 'the people you want to help'} already spend time. Ask anyone stuck on the same thing to reply.`,
      a.own?.paid?.trim() ? `Offer the first person who replies one short session. You wrote ${said(a.own.paid)} about being paid, so set your first price from that.`
        : a.paid === 'yes' ? 'Offer the first person who replies the same help you were already paid for, at that price.'
        : a.paid === 'thanked' ? 'Offer the first person who replies one short paid session. Pick a price you can say without wincing.'
          : 'Help the first person who replies for free. Then ask what it was worth to them. That answer points to your first price.',
    ],
    ai: 'gives you opening lines, captions and follow-up ideas.', you: 'give the true answer, check the facts and press Post.',
  };
}

const KEEPS: Record<Kind, string> = {
  '': 'a short guide, a checklist or a template',
  fix: 'a checklist or a short how-to video',
  care: 'a small paid group that meets each month',
  teach: 'a short guide or one recorded lesson',
  make: 'a template, a print or a set of designs',
  order: 'a template they can fill in, or a monthly tidy-up',
  move: 'a four-week plan they can follow',
};
/** Where the first paid job can lead: repeat it, hand the repeats to an AI, then make one thing that sells again. No sum, no promise. PURE. */
export function laterPath(a: Answers): { when: string; text: string }[] {
  const who = mid(a.talk.who, 60) || 'the people you want to help';
  return [
    { when: 'This month', text: 'Do it three times for three real people. Write down each step as you go. That list is your method.' },
    { when: 'After that', text: 'Give the repeat parts to your AI: first drafts, reminders and follow-ups. The free AI tools are enough to start. You still check what goes out.' },
    { when: 'Later', text: `Turn the help you repeat most into ${KEEPS[kindOf(a)]} for ${who}. You make it once, and it can sell again without you starting over.` },
    { when: 'Then pass it on', text: 'Show one other person how you did it. Teaching it is how you keep it, and it may be the part you enjoy most.' },
  ];
}

export interface Circle { name: string; words: string; known: boolean }
/** The four parts people draw as an ikigai, each in their own words, or plainly left open. PURE. */
export function circles(a: Answers): Circle[] {
  const part = (name: string, words: string, open: string): Circle => (words ? { name, words, known: true } : { name, words: open, known: false });
  const paid = a.own?.paid?.trim() ? `You wrote ${said(a.own.paid)}.` : a.paid === 'yes' ? 'Someone has paid you for this at least once.' : '';
  const open = a.paid === 'thanked' ? 'Still open. People have thanked you, and nobody has paid yet.' : a.paid === 'no' ? 'Still open. Nobody has paid yet, so this is the part to test first.' : 'Still open. This is the part to test first.';
  return [
    part('What you love', short(a.talk.gives, 80), 'Still open. Notice what makes two hours pass this week.'),
    part('What you are good at', a.talk.asked.trim() ? `People come to you for this: ${short(a.talk.asked, 80)}` : '', 'Still open. Ask two people what they would come to you for.'),
    part('Who needs it', short(a.talk.who, 80), 'Still open. Think of one real person you would like to help.'),
    part('What someone would pay for', paid, open),
  ];
}

/** Three plain signs that a side hustle can carry more weight. Rules of thumb, and the page calls them that. */
export const MAIN_GIG_SIGNS = [
  'Three people who are not friends or family have paid you.',
  'Some of them came back, or sent someone else.',
  'It has covered what you need for three months in a row.',
] as const;

/** A number someone typed, such as "3,000" or "$45.50". null when it is not one above zero. PURE. */
export function amount(typed: string): number | null {
  const t = typed.trim().replace(/^[$€£]\s*/, '');
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(t)) return null;
  const n = Number(t.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}
/** Our own cutoff, not a measured one: above it the page suggests helping people in groups. */
const MANY = 30;
/** Both numbers are theirs and this only divides them: no forecast, no suggested price. '' until both are there. PURE. */
export function gigSum(need: string, each: string): string {
  const n = amount(need); const e = amount(each);
  if (n === null || e === null) return '';
  const people = Math.ceil(n / e - 1e-9);
  if (people === 1) return 'That is 1 person paying you each month. Start by helping one for real.';
  const many = people > MANY ? ' That is a lot for one person to look after. Helping a small group at once, or making one thing many people can use, can take fewer hours.' : '';
  return `That is ${people.toLocaleString('en-US')} people paying you each month.${many} Start with one.`;
}

/** A first post with the person's own words in it. The answer is theirs to write, so it is left blank. PURE. */
export function firstPost(a: Answers): string {
  const who = mid(a.talk.who, 60);
  if (a.show === 'behind') {
    return `Hi [name]. I like what you do, and I noticed you don't post much.\n\nI made you three short posts from things you already tell your customers. They are free, and nothing goes out without your yes.\n\nCan I send them over?`;
  }
  const q = short(a.talk.followA, 140) + (a.talk.followA.trim().endsWith('?') ? '?' : ''); const topic = mid(a.talk.asked || a.talk.gives, 80);
  const hook = q ? `People keep asking me: "${q}"` : topic ? `One thing I wish more people knew about this: ${topic}.` : 'One question I get again and again: [the question]';
  return `${hook}\n\nHere is my short answer:\n[say it the way you would to a friend]\n\n${who ? `This one is for ${who}. ` : ''}Stuck on the same thing? Reply "help" and tell me where.`;
}

/** Words to paste into any AI tool to finish the post. PURE. */
export function aiPrompt(a: Answers): string {
  const kind = a.show === 'camera' ? 'short video script' : a.show === 'voice' ? 'voice-over script' : a.show === 'behind' ? 'message' : 'post';
  return [
    `Help me finish this ${kind}. First ask me, one question at a time, for anything in [brackets]. Do not invent it.`,
    '', firstPost(a), '',
    'Then give me three different opening lines I can say in under three seconds. Keep my words and keep it plain. Do not add facts, results or promises I did not give you.',
  ].join('\n');
}

/** A check no script can do. They send it to two people. */
export const ASK_A_FRIEND = "I'm working out what I'm really good at, and I want the honest version. What would you come to me for before anyone else? And where do I let people down?";

/** Everything on the result page, as text to keep. PURE. */
export function planText(a: Answers, statement: string): string {
  const st = strength(a); const sn = snagOf(a); const p = paidPath(a);
  const blocks = [
    'MY PLAN (from trustshell.dev)',
    statement.trim() && `Working statement: ${statement.trim()}`,
    st && `Strength: ${st.text} ${st.evidence}`,
    sn && `What gets in the way: ${sn.text} ${sn.plan}`,
    `Tiny habit: ${tinyHabit(a)}`,
    [`One small way to get paid: ${p.title}`, ...p.steps.map((s, i) => `${i + 1}. ${s}`)].join('\n'),
    ['Where it can go from there:', ...laterPath(a).map((l) => `${l.when}: ${l.text}`)].join('\n'),
    ['Signs it could be your main gig (rules of thumb):', ...MAIN_GIG_SIGNS.map((s) => `- ${s}`)].join('\n'),
    `${a.show === 'behind' ? 'First message' : 'First post'}:\n${firstPost(a)}`,
    `Ask two people:\n${ASK_A_FRIEND}`,
  ];
  return blocks.filter(Boolean).join('\n\n');
}

/** The first post still has a blank in it: they named no strength, or no question people ask. Only then is an AI offered. PURE. */
export const hasBlanks = (a: Answers) => a.show !== 'behind' && !(a.talk.asked.trim() && a.talk.followA.trim());

/** What is sent when someone with blanks presses Ask an AI, and nothing else is. Shown to them first. PURE. */
export function stuckPrompt(a: Answers, note: string): string {
  const t = a.talk;
  return [
    'Someone did a short interview about what they are good at and got stuck. Help them fill the blanks.',
    t.gives.trim() && `They lose track of time when: ${t.gives.trim()}`,
    t.asked.trim() && `People ask them for help with: ${t.asked.trim()}`,
    t.who.trim() && `They would like to help: ${t.who.trim()}`,
    note.trim() && `What they say they are stuck on: ${note.trim()}`,
    'Give them two short lists, in plain words a 12-year-old could read. First: three things people might already ask someone like this for help with. Second: three questions a beginner might ask them.',
    'Use only what they said. Do not tell them who they are. Do not mention money they could make. No introduction and no closing line.',
  ].filter(Boolean).join('\n');
}
