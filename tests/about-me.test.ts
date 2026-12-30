import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ABOUT_ME_QUESTIONS, EARN_QUESTION, earnPrompt, hasAnswers, pasteText, profileFile, toProfile } from '../lib/about-me';
import { parseProfile } from '../src/lib/profile';
import { brainContext } from '../src/lib/bundle';

const ANSWERS = {
  story: 'I ran a print shop for 18 years.\nNow I teach small-business owners.',
  joy: 'Explaining pricing',
  now: 'A 30-day video series',
  values: 'Plain words over jargon\n\nFamily time is not negotiable',
  people: 'First-time founders over 40 because I was one\nMy two former employees',
  style: 'Direct and short',
  never: 'Never share my client list\nDo not promise income results',
};

describe('/about-me', () => {
  it('writes a file the CLI profile parser reads back with no problems and nothing lost', () => {
    const parsed = parseProfile(profileFile(ANSWERS));
    expect(parsed.problems).toEqual([]);
    expect(parsed.profile).toEqual(toProfile(ANSWERS));
    expect(parsed.profile.people[0]).toEqual({ who: 'First-time founders over 40', why: 'I was one' });
    expect(parsed.profile.constraints).toHaveLength(2);
    expect(parsed.profile.share_personal).toBe(false);
  });

  it('keeps an answer from breaking the file: headings, comments and line breaks are flattened', () => {
    const hostile = { story: '# Context\n<!-- hi -->\nreal me', never: '# Values\n-->x' };
    const parsed = parseProfile(profileFile(hostile));
    expect(parsed.problems).toEqual([]);
    expect(parsed.profile.identity).toBe('Context !-- hi -- real me');
    expect(parsed.profile.constraints).toEqual(['Values', '--x']);
    // Removing a sequence can rebuild it; removing the bracket characters cannot.
    const nested = profileFile({ story: 'a <!<!---- b --!> c' });
    expect(nested.split('\n').find((l) => l.startsWith('a '))).toBe('a !!---- b --! c');
    expect(parseProfile(nested).profile.identity).toBe('a !!---- b --! c');
    expect(parsed.profile.values).toEqual([]);
  });

  it('gives the same text as `trustshell bundle context`, minus its title and the trust-settings line', () => {
    const cli = brainContext({ profile: profileFile(ANSWERS), policy: null, memories: [] } as never)
      .split('\n').slice(1).filter((l) => !l.startsWith('Trust settings:')).join('\n').replace(/\n+$/, '\n');
    expect(pasteText(ANSWERS).split('\n').slice(1).join('\n')).toBe(cli);
  });

  it('says there is nothing to keep when every question was skipped', () => {
    expect(hasAnswers({})).toBe(false);
    expect(hasAnswers({ joy: '  \n ' })).toBe(false);
    expect(hasAnswers({ joy: 'x' })).toBe(true);
  });

  it('asks seven questions, each with a why, an example and a tip', () => {
    expect(ABOUT_ME_QUESTIONS).toHaveLength(7);
    for (const q of ABOUT_ME_QUESTIONS) expect([q.ask, q.why, q.example, q.tip].every(Boolean)).toBe(true);
  });

  it('hands over the earning question after the same text, with its rules in it', () => {
    expect(earnPrompt(ANSWERS)).toBe([pasteText(ANSWERS), EARN_QUESTION, ''].join('\n'));
    expect(EARN_QUESTION).toMatch(/Do not promise or estimate income/);
    expect(EARN_QUESTION).toMatch(/biggest reason it might not work/);
    expect(EARN_QUESTION).toMatch(/Stay inside my constraints/);
  });

  // The one exception to "nothing is sent": opt-in, one call, free tier, behind a click.
  it('sends answers from one place only: a button in EarnIdeas.tsx, to the engine, with no key', () => {
    const src = readFileSync(join(__dirname, '..', 'app/about-me/EarnIdeas.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(src.match(/engineFetch\(/g)).toHaveLength(1);
    expect(src).toMatch(/\/api\/v1\/llm\/complete/);
    expect(src).toMatch(/tier_preference: 'tier0_first'/);
    expect(src).not.toMatch(/\bfetch\s*\(|useEffect|user_paid_keys|vault|localStorage|sessionStorage|dangerouslySetInnerHTML|agents\/register/);
    expect(src).toMatch(/onClick=\{\(\) => void send\(\)\}/);
    expect(src).toMatch(/sends your answers off this computer/);
    const page = readFileSync(join(__dirname, '..', 'app/about-me/page.tsx'), 'utf8');
    expect(page).toMatch(/Nothing you typed is sent anywhere unless you press/);
  });

  // The button and the privacy page must say the same thing: the engine does not keep the text.
  it('the privacy page covers the send button, and the button links to it', () => {
    const privacy = readFileSync(join(__dirname, '..', 'public/privacy.html'), 'utf8');
    const para = privacy.split('<p id="about-me">')[1]?.split('</p>')[0] ?? '';
    for (const name of ['Groq', 'Cerebras', 'Z.AI', 'SambaNova', 'NVIDIA', 'Google Gemini', 'Cohere', 'DeepSeek', 'OpenRouter']) expect(para).toContain(name);
    expect(para).toContain('does not keep it, and it does not keep the answer');
    const button = readFileSync(join(__dirname, '..', 'app/about-me/EarnIdeas.tsx'), 'utf8');
    expect(button).toContain('href="/privacy.html#about-me"');
    expect(button).toContain('Our engine does not keep what you send');
    expect(button).not.toMatch(/does not cover this yet|one free AI model/);
  });

  // The interview itself still sends and saves nothing. This is what holds it to that.
  it('has no network or storage call in the page or its builder', () => {
    for (const f of ['app/about-me/page.tsx', 'lib/about-me.ts']) {
      const src = readFileSync(join(__dirname, '..', f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(src).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|document\.cookie|localDb|<form|<img|<script/);
    }
  });
});

// Sean, 2026-12-28: the engine does not keep chat text, and each page that sends some says so.
describe('what is kept, said the same everywhere', () => {
  const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  it('no page still says the engine keeps 200 or 500 characters', () => {
    for (const f of ['app/about-me/EarnIdeas.tsx', 'app/history/page.tsx', 'app/pai/page.tsx', 'app/run/[agentId]/page.tsx', 'components/ikigai/ask-ai.tsx', 'components/privacy-posture.tsx', 'lib/onboarding.ts']) {
      expect(read(f)).not.toMatch(/keeps the first 500|200-character|first 200 characters/);
    }
  });
  it('the two chat pages say what is kept and link to a paragraph that exists', () => {
    for (const f of ['app/pai/page.tsx', 'app/run/[agentId]/page.tsx']) {
      expect(read(f)).toMatch(/engine keeps the score, not/);
      expect(read(f)).toContain('href="/privacy.html#chat"');
    }
    const chat = read('public/privacy.html').split('<p id="chat">')[1]?.split('</p>')[0] ?? '';
    for (const must of ['/pai', '/run', 'does not keep your message, the earlier turns or the answer', 'older entries are not deleted', 'rules you give it are kept']) expect(chat).toContain(must);
  });
});
