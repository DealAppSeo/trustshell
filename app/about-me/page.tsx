'use client';

import { useState } from 'react';
import { ABOUT_ME_QUESTIONS, EARN_QUESTION, earnPrompt, hasAnswers, pasteText, profileFile, type AboutMeAnswers } from '@/lib/about-me';
import { EarnIdeas } from './EarnIdeas';

/**
 * /about-me — seven questions, one per screen, ending in a file the person keeps and text they can paste
 * into any AI. No account, no PAI registered, no install. This file makes no request and stores nothing:
 * answers live in this tab's memory until they download or copy them (tests/about-me.test.ts holds that).
 * The one exception is opt-in and lives in ./EarnIdeas.tsx: a button that sends the answers to the engine.
 * /create is the other door: it registers an agent on the live backend. This one does not.
 */
export default function AboutMePage() {
  const [answers, setAnswers] = useState<AboutMeAnswers>({});
  const [step, setStep] = useState(0);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [earnCopied, setEarnCopied] = useState<boolean | null>(null);
  const copy = (text: string, done: (ok: boolean) => void) => {
    const p = navigator.clipboard?.writeText(text);
    if (p) void p.then(() => done(true)).catch(() => done(false));
    else done(false);
  };
  const blocked = 'Your browser blocked the copy. Select the text above and copy it by hand.';
  const total = ABOUT_ME_QUESTIONS.length;
  const q = ABOUT_ME_QUESTIONS[step];
  const btn = 'rounded-md border border-[#333] px-4 py-2 text-sm disabled:opacity-40';
  const primary = 'rounded-md bg-[#fafafa] px-5 py-2 text-sm font-medium text-[#0a0a0a]';

  function download() {
    const url = URL.createObjectURL(new Blob([profileFile(answers)], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'profile.md';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-16 text-[#fafafa]">
      <h1 className="text-4xl font-bold">One file about you, for any AI</h1>
      <p className="mt-2 text-[#a1a1a1]">
        Seven questions. Skip any of them. Your answers stay in this tab and are not saved: closing the tab
        loses them. Nothing you typed is sent anywhere unless you press &quot;Send my answers and get ideas&quot; at
        the end, which is optional and says what it sends.
      </p>

      {q ? (
        <section className="mt-8 rounded-lg border border-[#333] p-5">
          <p className="text-xs uppercase tracking-wide text-[#a1a1a1]">Question {step + 1} of {total}</p>
          <progress className="mt-2 h-1 w-full" value={step + 1} max={total} aria-label="Progress" />
          <label htmlFor="answer" className="mt-4 block text-xl font-semibold">{q.ask}</label>
          <p className="mt-1 text-sm text-[#a1a1a1]">Why I ask: {q.why}</p>
          <textarea
            id="answer"
            key={q.id}
            data-tour="answer"
            value={answers[q.id] ?? ''}
            onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
            rows={q.list ? 4 : 3}
            placeholder={'e.g. ' + q.example}
            className="mt-4 w-full rounded-md border border-[#333] bg-[#111] px-3 py-2 text-sm outline-none focus:border-[#666]"
          />
          <p className="mt-2 text-xs text-[#a1a1a1]">How an AI uses this: {q.tip}</p>
          <div className="mt-4 flex gap-3">
            <button className={btn} disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
            <button data-tour="next" className={primary} onClick={() => setStep(step + 1)}>
              {(answers[q.id] ?? '').trim() ? (step === total - 1 ? 'Finish' : 'Next') : 'Skip'}
            </button>
          </div>
        </section>
      ) : (
        <section className="mt-8 space-y-6">
          {hasAnswers(answers) ? (
            <>
              <div className="rounded-lg border border-[#333] p-5">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-[#a1a1a1]">Use it now, in any AI</h2>
                <p className="mt-2 text-sm text-[#a1a1a1]">
                  Copy this and paste it as the first message of a chat in Claude, ChatGPT, Grok, Gemini or a
                  local model. Once you paste it, it goes to that AI&apos;s provider. Read it first and delete
                  anything you would not want them to have.
                </p>
                <pre data-tour="paste-text" className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-[#111] p-3 text-xs">{pasteText(answers)}</pre>
                <button
                  data-tour="copy"
                  className={primary + ' mt-3'}
                  onClick={() => copy(pasteText(answers), setCopied)}
                >
                  Copy for any AI
                </button>
                {copied !== null && (
                  <span role="status" className="ml-3 text-sm text-[#a1a1a1]">{copied ? 'Copied.' : blocked}</span>
                )}
              </div>
              <div className="rounded-lg border border-[#333] p-5">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-[#a1a1a1]">Ask it how you could earn</h2>
                <p className="mt-2 text-sm text-[#a1a1a1]">
                  This copies the text above plus the question below. The ideas come from whichever AI you
                  paste it into, not from TrustShell, and nobody has checked them. Treat them as a list to
                  test, not advice and not a promise of income.
                </p>
                <pre data-tour="earn-question" className="mt-3 whitespace-pre-wrap rounded-md bg-[#111] p-3 text-xs">{EARN_QUESTION}</pre>
                <button data-tour="copy-earn" className={primary + ' mt-3'} onClick={() => copy(earnPrompt(answers), setEarnCopied)}>
                  Copy with the earning question
                </button>
                {earnCopied !== null && (
                  <span role="status" className="ml-3 text-sm text-[#a1a1a1]">{earnCopied ? 'Copied.' : blocked}</span>
                )}
              </div>
              <EarnIdeas prompt={earnPrompt(answers)} />
              <div className="rounded-lg border border-[#333] p-5">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-[#a1a1a1]">Keep it</h2>
                <p className="mt-2 text-sm text-[#a1a1a1]">
                  This is a plain text file. Open it in Notepad and change anything. It is not encrypted and
                  not signed: whoever has the file can read it. If you later install TrustShell, put it at{' '}
                  <span className="font-mono">.trustshell/profile.md</span> and the command line reads it as is.
                </p>
                <button data-tour="download" className={btn + ' mt-3'} onClick={download}>Download profile.md</button>
              </div>
            </>
          ) : (
            <p className="rounded-lg border border-[#333] p-5 text-sm text-[#a1a1a1]">
              You skipped every question, so there is nothing to copy or download yet.
            </p>
          )}
          <button className={btn} onClick={() => { setStep(0); setCopied(null); setEarnCopied(null); }}>Change my answers</button>
        </section>
      )}
    </main>
  );
}
