'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ThemeSwitch } from '@/components/theme-switch';
import './pai-landing.css';

/**
 * The Personal AI front door, Concept C (approved by Sean for draft PR #785). `/` serves app/ikigai
 * (next.config.ts), and that page shows this first. The card is a preset sample: the choices made in
 * it are not typed, sent or saved (the page itself still counts the visit, as app/ikigai does). Its last button, and "Start with the short interview" below, open the real
 * interview on the same page through `onStart`, so no link here leads back to this landing.
 *
 * Added 23 Dec 2026 for people who arrive from Sean's short videos looking for their ikigai: the first choice in the
 * card and the "Side hustle to main gig" section. Both open the interview in one tap. The rest is as approved.
 */

// Both read on 23 Dec 2026. Gallup: 32% of U.S. employees engaged (2026 report, data collected in 2025).
const GALLUP_URL = 'https://www.gallup.com/workplace/704063/state-global-workplace-united-states-country-level-data.aspx';
const IKIGAI_URL = 'https://www.japan.go.jp/kizuna/_userdata/pdf/2022/spring2022/ikigai_japanese_secret_to_a_joyful_life.pdf';
const PARTS = ['What you love', 'What you are good at', 'Who needs it', 'What someone would pay for'] as const;

type Plan = { goal: string; question: string; options: [string, string]; steps: [string, string] };
const PLANS: Plan[] = [
  {
    goal: 'Grow my business', question: 'Which customer would you like to reach?', options: ['My first customer', 'A past customer'],
    steps: [
      'Describe one problem you can solve in a single sentence. Ask someone who has that problem if the wording sounds familiar.',
      'Write a two-line check-in to a past customer. Mention one thing you helped with and ask what has changed since.',
    ],
  },
  {
    goal: 'Discover my strengths', question: 'What do people ask you for?', options: ['Help understanding things', 'Help getting organized'],
    steps: [
      'Pick a confusing topic you know well. Write a three-line explanation and ask a friend which line helped most.',
      'Turn one recurring task into a five-step checklist. Ask someone to try it and circle the first confusing step.',
    ],
  },
  {
    goal: 'Learn something new', question: 'How do you like to learn?', options: ['By trying it myself', 'By talking it through'],
    steps: [
      'Choose one tiny project you can finish in 15 minutes. Take a photo before and after so you can see what changed.',
      'Explain a new idea out loud for one minute. Write down the first question you struggle to answer.',
    ],
  },
];
const GOAL_ICONS = ['case', 'leaf', 'book'] as const;

type Stage = { at: 'start' } | { at: 'ask'; i: number } | { at: 'step'; i: number; j: number };

function Ico({ id, className = 'ico' }: { id: string; className?: string }) {
  return <svg className={className} aria-hidden="true" focusable="false"><use href={`#pc-${id}`} /></svg>;
}
const Arrow = () => <Ico id="arrow" />;
const Shell = () => <Ico id="logo" className="shell" />;

/** The fir trees on the hills, as drawn in the approved mockup: x, y, width, height, fill. */
const FIRS: [number, number, number, number, string][] = [
  [1343.8, 363, 92.4, 210, '#406e59'], [1374.92, 291, 116.16, 264, '#285744'], [1316.96, 454, 58.08, 132, '#406e59'],
  [1255.52, 481, 58.96, 134, '#406e59'], [1227.18, 537, 35.64, 81, '#406e59'], [1288.5, 449, 77, 175, '#285744'],
  [1326.7, 415, 94.6, 215, '#285744'], [1174.14, 552, 49.72, 113, '#285744'], [1141.54, 581, 40.92, 93, '#285744'],
  [1099, 582, 44, 100, '#285744'], [1211.2, 554, 39.6, 90, '#285744'], [1368.28, 424, 99.44, 226, '#163f36'],
  [1328.1, 530, 63.8, 145, '#163f36'], [1279.46, 584, 47.08, 107, '#163f36'], [43.76, 618, 40.48, 92, '#7b9981'],
  [-3.84, 578, 53.68, 122, '#7b9981'], [81.94, 638, 32.12, 73, '#7b9981'],
];

function Landscape() {
  return (
    <svg aria-hidden="true" focusable="false" className="land" viewBox="0 0 1440 700" preserveAspectRatio="none">
      <defs>
        <linearGradient id="pc-sun" x2="0" y2="1"><stop stopColor="#f7cd82" /><stop offset="1" stopColor="#fff1c1" /></linearGradient>
        <symbol id="pc-fir" viewBox="0 0 44 100"><path d="M22 0 14 23l4-2L10 38l5-2-10 21 9-4L2 77l10-4L0 94l19-6v12h6V88l19 6-12-21 10 4-12-24 9 4-10-21 5 2-8-17 4 2Z" /></symbol>
      </defs>
      <circle cx="1210" cy="202" r="142" fill="url(#pc-sun)" />
      <g fill="none" stroke="#557766" strokeLinecap="round" strokeWidth="2"><path d="M702 157q11-3 19 6 4-10 15-12m-68 40q9-2 15 5 4-9 12-9m56-73q6-4 12 2 4-8 11-9" /></g>
      <path fill="#c5d8c6" d="M0 697Q110 662 279 663T680 525L918 377l81 8 168-90 64 25 84-46 32 5 93-64V700Z" />
      <path fill="#a3bfa9" d="M0 700Q460 697 641 577T983 483L1213 327l57 22 88-35 82-7v393Z" />
      <path fill="#7eaa94" d="M453 700q143-46 254-137t291-88q188 16 442-114v339Z" />
      <path fill="#d5dfbd" d="M0 615q176-48 488 14t545-76q179-112 407-80v227H0Z" />
      <path fill="#91b49a" d="M0 640q177-21 351 19t421-13q319-92 668-198v252H0Z" />
      <path fill="#5b8b77" d="M431 700Q602 657 807 654t310-70q116-68 323-74v190Z" />
      <path fill="#eed99c" d="M658 700Q691 668 855 650t10-59q219 31 57 63T788 700Z" />
      <path fill="#315f50" d="M932 700Q1066 660 1186 609t254-84v175Z" />
      {FIRS.map(([x, y, w, h, fill]) => <use key={`${x}-${y}`} href="#pc-fir" x={x} y={y} width={w} height={h} fill={fill} />)}
      <path fill="#163f36" d="M1110 700q124-73 330-105v105Z" />
    </svg>
  );
}

/** The interactive sample in the hero card: goal, one question, one step for today. */
function Sample({ onStart }: { onStart: () => void }) {
  const [stage, setStage] = useState<Stage>({ at: 'start' });
  const title = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // A new card: move focus to its question, as the mockup does, without jumping the page.
  useEffect(() => {
    if (!moved.current) return;
    title.current?.focus({ preventScroll: true });
  }, [stage]);
  const go = (s: Stage) => { moved.current = true; setStage(s); };
  const reset = <button type="button" className="plain" onClick={() => go({ at: 'start' })}>Choose another goal</button>;

  let body: React.ReactNode;
  if (stage.at === 'start') {
    body = (
      <>
        <h3 ref={title} tabIndex={-1}>What would you like help with today?</h3>
        <div className="choices">
          <button type="button" className="choice" data-testid="start-ikigai" onClick={onStart}>
            <span className="chip"><Ico id="sun" /></span>Turn what I love into my main gig <Arrow />
          </button>
          {PLANS.map((p, i) => (
            <button key={p.goal} type="button" className="choice" onClick={() => go({ at: 'ask', i })}>
              <span className="chip"><Ico id={GOAL_ICONS[i]} /></span>{p.goal} <Arrow />
            </button>
          ))}
        </div>
      </>
    );
  } else if (stage.at === 'ask') {
    const p = PLANS[stage.i];
    body = (
      <>
        <h3 ref={title} tabIndex={-1}>{p.question}</h3>
        <div className="choices">
          {p.options.map((o, j) => (
            <button key={o} type="button" className="choice" onClick={() => go({ at: 'step', i: stage.i, j })}>{o} <Arrow /></button>
          ))}
        </div>
        {reset}
      </>
    );
  } else {
    body = (
      <>
        <h3 ref={title} tabIndex={-1}>One step for today</h3>
        <div className="step">{PLANS[stage.i].steps[stage.j]}</div>
        <button type="button" className="btn" data-testid="start-interview" onClick={onStart}>Try the full interview <Arrow /></button>
        {reset}
      </>
    );
  }

  return (
    <div className="card" id="sample" tabIndex={-1} data-testid="pai-sample">
      <div className="person">
        <span className="avatar"><Shell /></span>Personal AI<span className="sample">Interactive sample</span>
      </div>
      <div aria-live="polite">{body}</div>
      <div className="fine" data-testid="pai-sample-privacy"><Ico id="lock" /> Preset examples · Your choices here are not sent or saved</div>
    </div>
  );
}

export function PaiLanding({ onStart }: { onStart: () => void }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); menu.current?.focus(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="pai-c" data-testid="pai-landing">
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
        <defs>
          <symbol id="pc-logo" viewBox="0 0 48 48"><path d="M23.9 44C16 41 4 32 4 19A10 10 0 0 1 14 9C20 1 28 1 34 9a10 10 0 0 1 10 10c0 13-12 22-20.1 25Z" fill="none" stroke="currentColor" strokeWidth="3" /><path d="M24 43Q2 13 14 9q7-2 10 33Q27 7 34 9q12 4-10 34ZM5 16q7-2 18 26m20-26q-7-2-18 26" fill="none" stroke="currentColor" strokeWidth="2.2" /></symbol>
          <symbol id="pc-arrow" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7" /></symbol>
          <symbol id="pc-case" viewBox="0 0 24 24"><rect x="2" y="7" width="20" height="14" rx="3" /><path d="M8 7V5q0-2 2-2h4q2 0 2 2v2M2 11q10 6 20 0M12 12v4" /></symbol>
          <symbol id="pc-leaf" viewBox="0 0 24 24"><path d="M12 22v-9Q12 3 22 3q0 10-10 10Zm0 5Q2 18 2 8q10 0 10 10Z" /></symbol>
          <symbol id="pc-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5" /><path d="M12 1.5v3m0 15v3M1.5 12h3m15 0h3M4.6 4.6l2.1 2.1m10.6 10.6 2.1 2.1m0-14.8-2.1 2.1M6.7 17.3l-2.1 2.1" /></symbol>
          <symbol id="pc-book" viewBox="0 0 24 24"><path d="M12 6Q6 2 2 4v15q5-2 10 1 5-3 10-1V4q-4-2-10 2v14" /></symbol>
          <symbol id="pc-lock" viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></symbol>
          <symbol id="pc-check" viewBox="0 0 24 24"><path d="M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6" /></symbol>
          <symbol id="pc-lens" viewBox="0 0 24 24"><circle cx="10" cy="10" r="7" /><path d="m15 15 7 7" /></symbol>
        </defs>
      </svg>

      <header className="pc-header">
        <div className="wrap row">
          <a className="brand" href="#main"><Shell /> TrustShell</a>
          <nav id="pc-nav" className={`pc-nav${open ? ' open' : ''}`} aria-label="Main" onClick={() => setOpen(false)}>
            <a href="#how">How it works</a>
            <a href="#business">For business</a>
            <a href="#developers">Developers</a>
            <a href="#vision">Our vision</a>
          </nav>
          <div className="pc-end">
            <a className="btn top" href="#sample">Try a sample <Arrow /></a>
            <ThemeSwitch />
          </div>
          <button ref={menu} type="button" className="menu" aria-label="Menu" aria-expanded={open} aria-controls="pc-nav" onClick={() => setOpen((v) => !v)}>
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2 5h20M2 12h20M2 19h20" /></svg>
          </button>
        </div>
      </header>

      <main id="main">
        <section className="hero">
          <Landscape />
          <div className="wrap">
            <div className="intro">
              <div className="label">Built around you</div>
              <h1>Meet your <em>Personal AI</em></h1>
              <p className="tag" data-testid="pai-tagline">{"An AI that's on your side"}</p>
              <p className="lede">Choose a goal. Get a first step you can try today. TrustShell helps you check your AI’s work and decide what to trust.</p>
              <div className="actions">
                <a className="btn" href="#sample">Choose my goal <Arrow /></a>
                <a href="#business">Why trust matters</a>
              </div>
            </div>
            <Sample onStart={onStart} />
          </div>
        </section>

        <section className="ikigai" id="ikigai" data-testid="ikigai-door">
          <div className="wrap split">
            <div className="copy">
              <div className="label">Side hustle to main gig</div>
              <h2>Do what you love. <em>Help someone with it.</em></h2>
              <p>Only about 1 in 3 U.S. employees feel engaged at work. <a href={GALLUP_URL} target="_blank" rel="noopener noreferrer">Gallup, 2026</a></p>
              <p>If you have an idea you keep putting off, start with about nine short questions. You leave with one side hustle to try and a first step for this week. Keep your day job while you test it.</p>
              <button type="button" className="btn" data-testid="find-ikigai" onClick={onStart}>Find my ikigai <Arrow /></button>
              <p className="fine">Free. No sign-up.</p>
            </div>
            <div>
              <ol className="parts">{PARTS.map((t) => <li key={t}>{t}</li>)}</ol>
              <details>
                <summary>What does ikigai mean?</summary>
                <p>It is a Japanese word for what brings value and joy to life. <a href={IKIGAI_URL} target="_blank" rel="noopener noreferrer">Government of Japan, 2022</a></p>
                <p>These four parts are a popular way to look for it. Nobody has to fill all four on day one.</p>
              </details>
            </div>
          </div>
        </section>

        <div className="wrap">
          <section className="split" id="business">
            <div className="copy">
              <div className="label">For business</div>
              <h2>Your AI should <em>earn</em> your trust.</h2>
              <p>A customer needs an update. Your AI writes a polished reply. Can you spot the promise it added?</p>
            </div>
            <div className="demo">
              <span className="fine">Illustration · No live check</span>
              <b>Your notes</b>
              <blockquote>“We’ll send an <mark>update</mark> Friday.”</blockquote>
              <b>AI draft</b>
              <blockquote>“We’ll send the <mark>finished work</mark> Friday.”</blockquote>
              <details>
                <summary>Show me what changed</summary>
                <p>Friday is right. Delivery was never promised. A safer reply would be “We’ll send a progress update Friday.”</p>
                <p className="fine">This exercise shows what to look for. TrustShell hasn’t checked this email.</p>
              </details>
            </div>
          </section>

          <section id="how" aria-label="How it works" className="steps">
            <div>
              <Ico id="leaf" />
              <h3>Choose your goal</h3>
              <p><button type="button" className="inline" onClick={onStart}>Start with the short interview</button>. Pick a skill you enjoy and a small way to put it to use.</p>
            </div>
            <div>
              <Ico id="lens" />
              <h3>Check the details</h3>
              <p>Compare the answer with what you know. Which parts are supported? What still needs checking?</p>
            </div>
            <div>
              <Ico id="check" />
              <h3>Stay in charge</h3>
              <p>Decide which suggestions to keep. Our goal is for your AI to earn more responsibility as you review its work.</p>
            </div>
          </section>
        </div>

        <section className="dev" id="developers">
          <div className="wrap row">
            <div>
              <div className="smallcap">For developers</div>
              <h3>Did the right build pass?</h3>
              <p>Check an agent’s claims against a public GitHub Actions run.</p>
            </div>
            <div className="actions">
              <Link className="btn" href="/three-cases">See three cases <Arrow /></Link>
              <Link href="/developers" data-testid="for-developers">Developer page</Link>
              <a href="https://github.com/DealAppSeo/trustshell" target="_blank" rel="noopener noreferrer">GitHub</a>
              <a href="https://www.npmjs.com/package/@hyperdag/trustshell" target="_blank" rel="noopener noreferrer">npm</a>
            </div>
          </div>
        </section>

        <section className="vision" id="vision">
          <div>
            <div className="label">Our vision</div>
            <h2>Intelligence that helps <em>people help people.</em></h2>
            <p>We want everyone to have a say in how powerful AI behaves. That starts with work you can inspect, mistakes you can challenge and independent reviews of the models behind the answers.</p>
            <p>Our long-term ambition is to make the benefits of artificial general intelligence freely available to everyone.</p>
            <Link className="btn" href="/build">Help shape TrustShell <Arrow /></Link>
          </div>
        </section>
      </main>

      <footer className="pc-footer">
        <div className="wrap row">
          <a className="brand" href="#main"><Shell /> TrustShell</a>
          <nav aria-label="Site" className="links fine">
            <Link href="/what-is-trustshell">What TrustShell is</Link>
            <a href="/privacy.html">Privacy</a>
            <a href="https://github.com/DealAppSeo/trustshell">Source on GitHub</a>
            <a href="https://github.com/DealAppSeo/trustshell/blob/main/LICENSE">Apache 2.0</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
