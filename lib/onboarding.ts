/**
 * The plain-language onboarding path: all its words, and the logic that needs no browser.
 *
 * Words live here so a copy change is not a code change, and so one test can read every sentence a
 * visitor sees (tests/onboarding.test.ts): nothing banned, nothing the product cannot do today.
 *
 * What is true today, and the copy must not go past it: the Personal AI advises and drafts. It
 * cannot act on any account. What it remembers is saved in the visitor's own browser
 * (lib/pai-profile.ts). There is no price and there are no customers to quote.
 */

export interface Proof { text: string; href?: string; source?: string }
export interface TourScreen { id: string; hero: string; question: string; answer: string; proof: Proof[] }

export const TAGLINE = 'Agents earning trust, before autonomy.';

/** Five screens. More are added only when the leaving answers call for them; seven is the ceiling. */
export const TOUR: TourScreen[] = [
  {
    id: 'what',
    hero: 'Your own AI Chief of Staff, on any model.',
    question: '',
    answer:
      'TrustShell is an open-source agent harness for building a Personal AI (PAI): a Chief of Staff that knows your goals and rules and works across ChatGPT, Claude, Grok and Gemini (in development). No vendor lock-in. We recommend using more than one.',
    proof: [
      {
        // Read 2026-12-06 from the university's own release: "66 per cent of people are already
        // intentionally using AI with some regularity, less than half ... willing to trust it (46 per cent)".
        text: 'Two in three people already use AI regularly. Fewer than half are willing to trust it.',
        source: 'University of Melbourne and KPMG, global study, 2025',
        href: 'https://fbe.unimelb.edu.au/newsroom/media-release-global-study-reveals-trust-of-ai-remains-a-critical-challenge-reflecting-tension-between-benefits-and-risks',
      },
    ],
  },
  {
    id: 'get',
    hero: 'Something useful in your first few minutes.',
    question: 'What does a PAI do for me?',
    answer:
      'You name it and answer a few short questions, one at a time. Then you tell it one thing you want help with. It gives you a first plan, says what it assumed, and lets you correct it. It keeps only what you chose to save.',
    proof: [{ text: 'You see the first plan before we ask for an email address.' }],
  },
  {
    id: 'trust',
    hero: "It sounds sure. That doesn't mean it's right.",
    question: 'Why not just trust my AI?',
    answer:
      'An AI gives a wrong answer in the same calm voice as a right one. So your PAI tells you what it assumed, and you correct it. Today it advises and drafts. It does not touch your accounts.',
    proof: [
      {
        text: "An airline's chatbot gave a customer the wrong refund rule. The tribunal made the airline pay.",
        source: 'Moffatt v. Air Canada, 2024 BCCRT 149',
        href: 'https://www.canlii.org/en/bc/bccrt/doc/2024/2024bccrt149/2024bccrt149.html',
      },
      {
        text: 'Gartner predicts that over 40% of agentic AI projects will be canceled by the end of 2027.',
        source: 'Gartner, 25 June 2025',
        href: 'https://www.gartner.com/en/newsroom/press-releases/2025-06-25-gartner-predicts-over-40-percent-of-agentic-ai-projects-will-be-canceled-by-end-of-2027',
      },
    ],
  },
  {
    id: 'keep',
    hero: 'Keep your AI. Add your rules.',
    question: 'I already use ChatGPT, Claude or Gemini. Why a PAI?',
    answer:
      "You don't have to switch. Your PAI holds your goals and your never-do-this list, so you are not starting from zero each time. You can download everything it knows.",
    proof: [{ text: 'Every plan comes with words you can paste into the AI you already use.' }],
  },
  {
    id: 'cost',
    hero: 'Free to start. You can see and delete everything.',
    question: 'What does it cost, and where do my words go?',
    answer:
      'No payment details. What your PAI remembers is saved in this browser, and you can delete it with one tap. To write a plan, your words are sent to our engine and one outside AI model. Our engine does not keep them, but that model’s company can.',
    proof: [{ text: 'The privacy page says what is sent and what is kept.', href: '/privacy.html' }],
  },
];

/** Words this path never uses. The first group is income talk; the rest are claims we cannot back. */
export const BANNED = [
  'earn money', 'make money', 'income', 'financial freedom', 'passive income', 'get rich', 'quit your job',
  'guaranteed', 'science-based', 'powered by trustshell', 'no lock-in', 'pay as you go', '90%', 'verified by',
  // 'repid' was on this list until 2026-12-04, when the PAI page began showing its public record under
  // that name (Sean's brief for the first PAI loop). The words around it stay plain.
  'wallet', 'testnet', 'usdc', 'stake', 'on-chain',
] as const;

export function bannedIn(text: string): string[] {
  const t = text.toLowerCase();
  return BANNED.filter((b) => t.includes(b));
}

export const LEAVING_REASONS = [
  { id: 'unclear', label: "I'm not sure what it does" },
  { id: 'privacy', label: "I don't trust it with my information" },
  { id: 'cost', label: 'It might cost too much' },
  { id: 'time', label: "I don't have time right now" },
  { id: 'have_ai', label: 'I already have an AI I like' },
  { id: 'looking', label: 'Just looking' },
] as const;
export type LeavingReason = (typeof LEAVING_REASONS)[number]['id'];

export const AI_CHOICES = ['ChatGPT', 'Claude', 'Gemini', 'Copilot', 'Other', 'None yet'] as const;
export const NEVER_CHOICES = [
  'Never spend money',
  'Never send anything for me',
  'Never share what I tell you',
  'Never guess: say when you are unsure',
] as const;
export const NAME_IDEAS = ['Juno', 'Sage', 'Atlas'] as const;

export const MAX_JOB = 300;

export interface FirstAsk { job: string; ais: readonly string[]; never: readonly string[]; correction?: string; before?: string; called?: string; progress?: string; lessons?: readonly string[] }

/**
 * The words sent to the model for the first result. Built from the visitor's own answers and
 * nothing else. The three labelled parts are what the page promises: a plan, what was assumed,
 * and words to paste into the AI they already use.
 */
export function firstResultPrompt(a: FirstAsk): string {
  const uses = a.ais.filter((x) => x !== 'None yet');
  const lines = [
    'You are a personal AI helper meeting someone for the first time. Write in plain words a 12-year-old could read. No headings other than the three below. No praise. Do not mention money they could make.',
    // Both lines below answer drafts seen on the live walk of 2026-12-06: a step about a "leaky faucet" nobody
    // had mentioned, and steps written for the gardeners when the person wanted to HELP gardeners.
    'The person you are writing to is the one who will do the steps. If they want to help other people, write steps for them, the helper, not for the people they help.',
    'Use only the details they gave. Do not add a name, place, object or problem they did not mention. Where a step needs a detail you do not have, tell them to pick one.',
    a.called ? `The person likes to be called ${a.called}.` : '',
    `What they want help with: ${a.job.trim().slice(0, MAX_JOB)}`,
    uses.length ? `AI tools they already use: ${uses.join(', ')}.` : 'They do not use an AI tool yet.',
    a.progress?.trim() ? `What they would count as progress: ${a.progress.trim().slice(0, MAX_JOB)}` : '',
    a.never.length ? `Rules they set for you: ${a.never.join('; ')}.` : '',
    a.lessons?.length ? `Lessons they have approved for any AI they use: ${a.lessons.map((l) => l.slice(0, 160)).join(' | ')}` : '',
    a.before ? `Your earlier answer was:\n${a.before.slice(0, 1200)}` : '',
    a.correction ? `They corrected you: ${a.correction.trim().slice(0, MAX_JOB)}\nWrite the answer again with that fixed.` : '',
    'Answer with exactly these three parts:',
    'FIRST STEPS: three short numbered steps they can do today, each under 20 words.',
    'WHAT I ASSUMED: one sentence naming the one thing you guessed about them or the task.',
    'PASTE THIS: one prompt, under 80 words, that they can paste into an AI tool to start step 1.',
    'You can only advise and draft. Never say you did something, sent something or looked something up.',
  ];
  return lines.filter(Boolean).join('\n');
}

/** Phrases that pause the interview and show a helpline. Deliberately wide; a false pause costs one tap. */
const CRISIS = [
  /suicid/i, /kill(ing)? myself/i, /end (it all|my life)/i, /hurt(ing)? myself/i, /self[- ]harm/i,
  /(don'?t|do not) want to (live|be here|wake up)/i, /no reason to live/i, /better off without me/i, /take my own life/i,
  // Indirect phrases a free-model reviewer listed as missed (T12 artifact 201582). A wrong pause costs one tap;
  // a missed one costs more, so these lean wide.
  /no one would miss me/i, /(isn'?t|not) worth living/i, /want to disappear/i, /burden to every/i, /(can'?t|cannot) go on/i, /no way out/i,
];
export function isCrisis(text: string): boolean {
  return CRISIS.some((r) => r.test(text));
}

// --- counting, without content ---------------------------------------------------------------

/** The only things counted. A name here is a step reached, never something a person typed. */
export const EVENTS = [
  // 'tour_back' is the tour's step-back control (added 2026-12-29 with the replaceState change
  // in app/what-is-trustshell/page.tsx). Without the entry countEvent's own runtime guard drops it
  // and the call is a silent no-op, so a back click would not appear beside its tour_more.
  'tour_view', 'tour_more', 'tour_back', 'tour_get_pai', 'choice_personal', 'choice_professional', 'interview_started',
  'first_result_shown', 'first_result_corrected', 'profile_saved', 'return_resumed', 'export_click', 'delete_click',
  'ikigai_started', 'ikigai_done', 'ikigai_email',
  'pai_id_created', 'talk_done', 'draft_checked', 'lesson_saved', 'prompt_copied', 'checkin_saved',
  'share_tap', 'gift_tap', 'email_code_sent', 'email_verified', 'professional_lead_received', 'professional_lead_failed', 'crisis_pause',
  ...LEAVING_REASONS.map((r) => `exit_${r.id}` as const),
] as const;
export type FunnelEvent = (typeof EVENTS)[number];

export const COUNTS_KEY = 'trustshell.funnel-counts.v1';
type CountStore = Pick<Storage, 'getItem' | 'setItem'>;

export function readCounts(store: CountStore | null | undefined): Partial<Record<FunnelEvent, number>> {
  try {
    const raw = JSON.parse(store?.getItem(COUNTS_KEY) || '{}');
    const out: Partial<Record<FunnelEvent, number>> = {};
    for (const e of EVENTS) if (Number.isInteger(raw?.[e]) && raw[e] > 0) out[e] = raw[e];
    return out;
  } catch { return {}; }
}

/**
 * Add one to a step's count in this browser. No analytics service is connected yet, so nothing
 * leaves the device; `sink` is where one plugs in. The signature takes a name from EVENTS and
 * nothing else, so an answer or an email address cannot be passed by mistake.
 */
/**
 * The browser's storage, or null when the browser refuses it. Reading `localStorage` itself throws
 * when cookies are blocked, so a page must never pass the bare name to a helper: the throw happens
 * before the helper's own guard runs, inside a click handler or an effect, and the page stops.
 */
export function browserStore(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

export function countEvent(store: CountStore | null | undefined, event: FunnelEvent, sink?: (e: FunnelEvent) => void): void {
  if (!(EVENTS as readonly string[]).includes(event)) return;
  try {
    const counts = readCounts(store);
    counts[event] = (counts[event] ?? 0) + 1;
    store?.setItem(COUNTS_KEY, JSON.stringify(counts));
  } catch { /* a blocked store must never break the page */ }
  try { sink?.(event); } catch { /* nor may a broken sink */ }
}

// --- tell a friend ------------------------------------------------------------------------------

export const REF_KEY = 'trustshell.ref.v1';
const REF_RE = /^[a-z0-9][a-z0-9-]{1,31}$/;

/** The `ref` on an address, if it is one we would write ourselves. Anything else is ignored. */
export function readRef(search: string): string | null {
  const ref = new URLSearchParams(search).get('ref')?.toLowerCase() ?? '';
  return REF_RE.test(ref) ? ref : null;
}

export function newRefId(random: () => string = () => crypto.randomUUID()): string {
  return random().replace(/[^a-z0-9]/gi, '').slice(0, 10).toLowerCase();
}

export function shareLink(origin: string, ref: string): string {
  return `${origin.replace(/\/+$/, '')}/what-is-trustshell?ref=${encodeURIComponent(ref)}`;
}

/** The message a person sends themselves. It carries the link and none of their answers. */
export function shareText(link: string): string {
  return `I thought of you. This asks one thing you want help with and gives you a first plan in a few minutes: ${link}`;
}

// --- counting a shared link -----------------------------------------------------------------------

/**
 * A visit that arrived on someone's link (`?ref=<tag>`) reports three steps to the engine's
 * referral ledger, so "how many PAIs came from this link" has an answer on the server. A row is
 * the tag, the step and the time. It never carries anything a person typed, a name or an email
 * address, and a visit with no tag sends nothing. The privacy page says the same (#my-pai).
 */
export const REF_STEPS = ['tour_view', 'first_result_shown', 'profile_saved'] as const;
export const REF_SENT_KEY = 'trustshell.ref-sent.v1';
export const REF_TRACK_PATH = '/api/v1/track';

type RefStore = Pick<Storage, 'getItem' | 'setItem'>;
export type RefStepRow = { ref_code: string; source_type: 'share_link'; session_id?: string };

function refStepsSent(store: RefStore | null | undefined): string[] {
  try { const v = JSON.parse(store?.getItem(REF_SENT_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
}

/**
 * The ledger row for this step, or null: no tag, not a reported step, or already sent from this
 * browser under this tag. The mark is tag and step together, so a second person's link is counted
 * too: the ledger records who touched the visit and when, and which link earns credit is decided
 * from those rows later, not here.
 */
export function refStepRow(store: RefStore | null | undefined, event: FunnelEvent, sessionId: () => string = () => crypto.randomUUID()): RefStepRow | null {
  if (!(REF_STEPS as readonly string[]).includes(event)) return null;
  let ref = '';
  try { ref = store?.getItem(REF_KEY) ?? ''; } catch { return null; }
  if (!REF_RE.test(ref) || refStepsSent(store).includes(`${ref}:${event}`)) return null;
  // The ledger marks a row "converted" when it carries a session id. Only a saved PAI is one.
  return { ref_code: `${ref}:${event}`, source_type: 'share_link', ...(event === 'profile_saved' ? { session_id: sessionId() } : {}) };
}

/**
 * Sending. Before a row is posted its code is written to the browser as pending ("?" in front),
 * and the "?" is removed only after the engine accepted it. A request that failed therefore stays
 * pending, and refRetry sends it again on a later visit: a saved PAI happens once, so without this
 * a single failed request would lose the count for good. Nothing here throws or is waited on.
 */
const PENDING = '?';
const refInFlight = new Set<string>(); // a step fired twice before the first answer is one request, not two
const setMarks = (store: RefStore | null | undefined, marks: string[]) => { try { store?.setItem(REF_SENT_KEY, JSON.stringify([...new Set(marks)])); } catch { /* blocked store */ } };

// A pending mark is "?<tag>:<step>" and, for a saved PAI, "#<id>" after it, so a retry sends the
// same id as the first attempt: if the engine recorded the row and only its answer was lost, the
// second row carries the same session id instead of looking like a second saved PAI.
const pendingOf = (store: RefStore | null | undefined, refCode: string) => refStepsSent(store).find((m) => m === PENDING + refCode || m.startsWith(`${PENDING}${refCode}#`));

function refSend(store: RefStore | null | undefined, engineUrl: string, row: RefStepRow, post: typeof fetch): void {
  if (!engineUrl || refInFlight.has(row.ref_code)) return;
  refInFlight.add(row.ref_code);
  const earlier = pendingOf(store, row.ref_code);
  const mark = earlier ?? PENDING + row.ref_code + (row.session_id ? `#${row.session_id}` : '');
  const sid = mark.split('#')[1];
  const body: RefStepRow = { ref_code: row.ref_code, source_type: 'share_link', ...(sid ? { session_id: sid } : {}) };
  if (!earlier) setMarks(store, [...refStepsSent(store), mark]);
  // Written only while the pending mark is still there: after Delete everything it is gone, and a
  // late answer must not put a mark back.
  const accepted = (r: Response) => { const marks = refStepsSent(store); if (r.ok && marks.includes(mark)) setMarks(store, [...marks.filter((m) => m !== mark), row.ref_code]); };
  const staysPending = () => undefined; // offline or engine down: the pending mark is the record, refRetry acts on it
  void post(`${engineUrl.replace(/\/+$/, '')}${REF_TRACK_PATH}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true })
    .then(accepted, staysPending).finally(() => refInFlight.delete(row.ref_code));
}

/** A sink for countEvent: posts the step's row if it is one of the three and not yet sent under this tag. */
export function refSink(store: RefStore | null | undefined, engineUrl: string, post: typeof fetch = fetch): (e: FunnelEvent) => void {
  return (e) => { const row = refStepRow(store, e); if (row) refSend(store, engineUrl, row, post); };
}

/** Sends again every row still pending in this browser. Call it when a page opens. */
export function refRetry(store: RefStore | null | undefined, engineUrl: string, post: typeof fetch = fetch): void {
  for (const m of refStepsSent(store)) {
    if (m.startsWith(PENDING)) refSend(store, engineUrl, { ref_code: m.slice(PENDING.length).split('#')[0], source_type: 'share_link' }, post);
  }
}

/** Everything this path keeps in the browser besides the profile. Delete everything removes all of it. */
export const MY_REF_KEY = 'trustshell.my-ref.v1';
export function forgetOnboarding(store: Pick<Storage, 'removeItem'> | null | undefined): void {
  refInFlight.clear(); // a step reached again after the delete is a new count, not a repeat of one still in flight
  for (const k of [COUNTS_KEY, REF_KEY, MY_REF_KEY, PRO_SENT_KEY, REF_SENT_KEY]) { try { store?.removeItem(k); } catch { /* blocked store */ } }
}

// --- the gift class -----------------------------------------------------------------------------

/**
 * The live class is sold on another site, and its page is not public yet. Until NEXT_PUBLIC_GIFT_URL
 * is set at build time this returns null and no card is drawn, so nobody is sent to a missing page.
 */
export const GIFT_URL = process.env.NEXT_PUBLIC_GIFT_URL ?? '';
export function giftLink(base: string, ref: string | null): string | null {
  let u: URL;
  try { u = new URL(base); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  u.searchParams.set('ref', ref && REF_RE.test(ref) ? ref : 'trustshell');
  return u.toString();
}

// --- Professional enquiries ---------------------------------------------------------------------

export const PRO_SOURCE = 'trustshell.dev/professional';
export const PRO_SENT_KEY = 'trustshell.pro-sent.v1';
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const MAX_PRO_NOTE = 300;

/** Engine path that sends the confirmation and the owner alert. It answers mode 'test' until mail is switched on. */
export const PRO_MAIL_PATH = '/api/v1/leads/professional';
/**
 * True only when the engine says mail is switched on. The engine never says whether this address's email
 * went out (that would tell a stranger who else wrote in), so the page words it as "if this is your first note today".
 */
export function ackWasSent(body: unknown): boolean {
  return !!body && typeof body === 'object' && (body as { ok?: unknown }).ok === true && (body as { mode?: unknown }).mode === 'live';
}

export interface ProLead { name: string; email: string; note: string; ref: string | null }

/** The row for the signup table: email, source, and the rest in `metadata`. null means do not send. */
export function proLeadRow(l: ProLead): { email: string; source: string; metadata: Record<string, string> } | null {
  const email = l.email.trim().toLowerCase();
  const name = l.name.trim().slice(0, 80);
  if (!EMAIL_RE.test(email) || !name) return null;
  const note = l.note.trim().slice(0, MAX_PRO_NOTE);
  return { email, source: PRO_SOURCE, metadata: { kind: 'professional', name, ...(note ? { note } : {}), ...(l.ref ? { ref: l.ref } : {}) } };
}
