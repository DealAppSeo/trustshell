import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Tip } from '@/components/tip';

const DESCRIPTION = 'What your Personal AI can do today, what is still being built, and where your words go. In plain language, with the detail one click away.';
export const metadata: Metadata = { title: 'How it works | TrustShell', description: DESCRIPTION, openGraph: { title: 'How your Personal AI works', description: DESCRIPTION, url: 'https://trustshell.dev/how-it-works' } };

/**
 * What a person wants from their own agent, and what is true of each today. The status word comes
 * before the answer, and "Not yet" is said as plainly as "Today". Every sentence here was checked against
 * the code on 28 Dec 2026; tests/how-it-works.test.ts holds the ones that would hurt most if they drifted.
 */
type Status = 'Today' | 'Partly' | 'Not yet';
interface Want { want: string; status: Status; answer: ReactNode; more: ReactNode }

const REPO = 'https://github.com/DealAppSeo/trustshell';

/** The jobs people come for, in the order Sean set (1 Jan 2027). They lead the page. */
const JOBS: Want[] = [
  {
    want: 'I want AI that costs less',
    status: 'Today',
    answer: <>Making a PAI is free, and we ask for no payment details. Our engine tries models on free plans first, and most of those are <Tip word="open">open models</Tip>. There is a daily limit.</>,
    more: (
      <>
        <p>Our aim is to check an answer early, so nobody pays to redo work built on a mistake. We have not measured how much that saves yet, so we give no number.</p>
        <p>You are never tied to our choices. Use your PAI’s note with any AI, or <Link href="/connect">connect your own OpenAI or Anthropic key</Link> for the agents you run.</p>
      </>
    ),
  },
  {
    want: 'I want an agent I can trust',
    status: 'Partly',
    answer: 'It advises and drafts, and it cannot act on your accounts. Your PAI’s chat answers go through a check, and each one shows its result. Your first plan is not checked, and the page says so.',
    more: (
      <>
        <p>You can also <Link href="/check">paste a sentence into our checker</Link>. Two models from different <Tip word="family">families</Tip> must agree. If they don’t, it says Not checked. Two that agree are a second opinion, not proof.</p>
        <p>We also try to break our own checks and <a href={`${REPO}/blob/main/docs/red-team.md`}>publish what we find</a>. An agent that argues against every answer before you see it is planned, not built.</p>
      </>
    ),
  },
  {
    want: 'I want help making money',
    status: 'Partly',
    answer: 'It can help you pick one side hustle to try, from what you enjoy and what people already ask you for, with a first step for this week. It cannot earn money for you, and we promise no income.',
    more: <><p>That part is a separate set of <Link href="/ikigai">about nine short questions</Link>, free and with no sign-up. Simple rules build the idea, and no AI model reads your answers unless you press the button to ask one.</p><p>Treat it as an idea to test, and keep your day job while you test it.</p></>,
  },
  {
    want: 'I want to save time',
    status: 'Partly',
    answer: 'It keeps your goals, your rules and the lessons you approve, and sends them along when you ask for a plan or chat. So you explain yourself less often.',
    more: <><p>It can also turn one goal into a prompt for the AI you already use. You still paste it in yourself.</p><p>We have not measured how much time this saves, so we give no number.</p></>,
  },
  {
    want: 'I want to hand off the work I don’t enjoy',
    status: 'Not yet',
    answer: 'Your PAI can help you plan that work and draft parts of it. It cannot send, book, buy or finish a job for you yet.',
    more: <p>This is where we are headed: you hand off the chores and keep the work you love. An agent should earn that one small job at a time, with work you can check.</p>,
  },
];

/** What people ask next. Closed until tapped, so the page is not a wall, but the status always shows. */
const MORE_WANTS: Want[] = [
  {
    want: 'I want help that fits me',
    status: 'Partly',
    answer: 'It asks a few questions and keeps what you choose: your goals, your rules and the lessons you approve. Each time you come back, it suggests one next step and says why.',
    more: <><p>What it uses is a profile saved in your browser. You can read it, change it, download it or delete it. The suggestion comes from simple rules on that page. No AI model reads your profile to make it.</p><p>Plans and chats use your goal, your rules and the lessons you approve. They do not use your interview answers yet.</p></>,
  },
  {
    want: 'I want my story kept private',
    status: 'Partly',
    answer: <>Your full profile stays in your browser, and we have no copy. When you ask for a plan or chat, that request goes to our <Tip word="engine">engine</Tip> and an outside <Tip word="model">AI model</Tip>. Leave out anything you would not want a stranger to read.</>,
    more: (
      <>
        <p>A plan sends the goal you typed, your rules and your approved lessons. The names you saved are not added to it. A chat sends your message, recent messages and your rules.</p>
        <p>You can download your profile as a locked file and keep it on your computer, in your own cloud storage or on a server you run. Nothing syncs by itself.</p>
        <p>We want to go further and split requests up, so no outside company sees the whole picture. That is not built.</p>
        <p><a href="/privacy.html#my-pai">Read exactly what is sent and kept</a></p>
      </>
    ),
  },
  {
    want: 'I want expert advice',
    status: 'Partly',
    answer: 'It can draft a plan, explain your choices and prepare questions for an expert. It is not a doctor, a lawyer or a financial adviser, and it can be wrong.',
    more: <p>For harder questions, copy your PAI’s note into a stronger AI you already use. That AI then has your goals and rules, so you don’t type them again.</p>,
  },
  {
    want: 'I want it to run other agents for me',
    status: 'Partly',
    answer: 'You can create more agents, each with its own rules and public record. You run them yourself. Your PAI cannot create or direct them for you yet.',
    more: <p><Link href="/agents">See the agent page</Link>. It is more technical than this one.</p>,
  },
  {
    want: 'I want to trust it with money',
    status: 'Not yet',
    answer: 'Your PAI cannot spend, buy or trade. Developers can try spending limits in our package, with test money only.',
    more: (
      <>
        <p>The developer package can refuse a payment that has no spending policy, or is over the limit, before anything is signed. It uses <Tip word="x402">x402</Tip> on a test network.</p>
        <p>This stops a mistaken agent. It would not stop a program written to go around it. Real purchases and trades will need more than this.</p>
      </>
    ),
  },
  {
    want: 'I don’t want to be locked in',
    status: 'Today',
    answer: 'Take your PAI’s note to ChatGPT, Claude, Gemini or a model on your own computer. A backup file moves everything to another browser.',
    more: <p>TrustShell is open source under the Apache 2.0 license. <a href={REPO}>Read the code</a>.</p>,
  },
];

const TONE: Record<Status, string> = { Today: 'text-(--state-measured)', Partly: 'text-(--warn)', 'Not yet': 'text-(--state-not-checked)' };

export default function HowItWorksPage() {
  return (
    <main className="ts-read py-10 sm:py-14">
      <p className="ts-eyebrow">How it works</p>
      <h1 className="mt-4 text-foreground sm:text-[60px]">Your own AI, on your terms.</h1>
      <p className="ts-lede mt-5">
        You want AI that costs less, that you can trust, that helps you make money and save time, and that takes work off your hands. Here is how far a <Tip word="pai">Personal AI</Tip> gets you today, and what we are still building.
      </p>
      <Link href="/my-pai" className="ts-btn mt-7 w-full sm:w-auto" data-testid="make-pai">Make my PAI</Link>
      <p className="mt-3 text-base text-muted">Free. No email needed to start.</p>

      <h2 className="mt-14 text-foreground">What do you want done?</h2>
      <div className="mt-6 space-y-4">
        {JOBS.map((w) => (
          <section key={w.want} className="ts-card" data-testid="want" data-status={w.status}>
            <p className={`text-sm font-bold ${TONE[w.status]}`}>{w.status}</p>
            <h3 className="mt-1 text-foreground">{w.want}</h3>
            <p className="mt-3 text-muted">{w.answer}</p>
            <details className="mt-2">
              <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-foreground underline underline-offset-4">Tell me more</summary>
              <div className="ts-prose pb-1 pt-2">{w.more}</div>
            </details>
          </section>
        ))}
      </div>

      <h2 className="mt-14 text-foreground">What happens when you start</h2>
      <ol className="mt-6 grid gap-4 sm:grid-cols-3" data-testid="steps">
        {[
          ['We find where to start', 'Five short questions, then you pick one thing you want done. Skip any you like. Your answers stay in your browser.'],
          ['You get one small step', 'Your goal and rules go to our engine and one outside AI model, which writes it. Tell it what it got wrong and it tries again.'],
          ['It keeps your place', 'Your goals, rules and lessons are saved in your browser. Come back, say how it went, and it suggests what to do next.'],
        ].map(([t, d], i) => (
          <li key={t} className="ts-card"><span className="text-sm text-muted">Step {i + 1}</span><h3 className="mt-1 text-foreground">{t}</h3><p className="mt-2 text-muted">{d}</p></li>
        ))}
      </ol>

      <h2 className="mt-14 text-foreground">What else do people ask?</h2>
      <div className="mt-6 space-y-3">
        {MORE_WANTS.map((w) => (
          <details key={w.want} className="ts-card" data-testid="want" data-status={w.status}>
            <summary className="min-h-11 cursor-pointer text-foreground">
              <span className={`text-sm font-bold ${TONE[w.status]}`}>{w.status}</span>
              <span className="block text-xl">{w.want}</span>
            </summary>
            <p className="mt-3 text-muted">{w.answer}</p>
            <div className="ts-prose mt-4">{w.more}</div>
          </details>
        ))}
      </div>

      <h2 className="mt-14 text-foreground">How does an agent earn trust?</h2>
      <div className="ts-prose mt-5">
        <p>Every agent gets a public score called <Tip word="repid">RepID</Tip>. It moves as the agent’s work is checked. The idea is simple: more good work first, more freedom later.</p>
        <details>
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-foreground underline underline-offset-4">The technical part, in short</summary>
          <div className="ts-prose pt-2">
            <p><strong><Tip word="zk">Zero-knowledge</Tip> proofs.</strong> Our engine makes a proof that a score clears a bar, and you can check that proof yourself. Today the score itself is public. Proving you clear a bar while hiding the score is designed, not switched on.</p>
            <p><strong><Tip word="erc8004">ERC-8004</Tip>.</strong> Our package can look up agents and their feedback in this register, on a test network. The package cannot add or change anything there, and a new PAI is not added.</p>
            <p><strong><Tip word="x402">x402</Tip>.</strong> Our package includes agent payments with spending checks. They run on a test network and need a key.</p>
            <p><Link href="/glossary">Every word explained</Link> · <Link href="/developers">Developer page</Link></p>
          </div>
        </details>
      </div>

      <div className="ts-sand mt-14">
        <h2 className="text-foreground">Try it with something small.</h2>
        <p className="mt-3 text-muted">Bring one thing you want help with this week. You can delete everything afterwards.</p>
        <Link href="/my-pai" className="ts-btn mt-6 w-full sm:w-auto">Make my PAI</Link>
      </div>
    </main>
  );
}
