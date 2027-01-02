'use client';

import Link from 'next/link';

import MemoryChoicePanel from '../../components/memory-choice-panel';
import { useEffect, useRef, useState } from 'react';
import { BTN_MAIN, BTN_QUIET, FIELD, OnboardingBar } from '@/components/onboarding-bar';
import { CrisisPause } from '@/components/pai/crisis-pause';
import { DraftCheck } from '@/components/pai/draft-check';
import { Interview, type Kept } from '@/components/pai/interview';
import { RecordCard } from '@/components/pai/record-card';
import { TakeAnywhere } from '@/components/pai/take-anywhere';
import { Tip } from '@/components/tip';
import { requestCode, tokenHeader, verifyCode } from '@/lib/agent-gate';
import { localDb } from '@/lib/db';
import {
  AI_CHOICES, EMAIL_RE, MAX_JOB, NAME_IDEAS, NEVER_CHOICES, countEvent, firstResultPrompt, isCrisis, newRefId, refRetry, refSink, shareLink, shareText, GIFT_URL, giftLink, MY_REF_KEY,
  type FirstAsk,
} from '@/lib/onboarding';
import { dropPlan, tabStore } from '@/lib/ikigai-plan';
import { buildPaiExport, isLocked, lockExport, parsePaiExport, unlockExport, MIN_PASSPHRASE, PAI_EXPORT_WARNING } from '@/lib/pai-export';
import { forgetChat, loadChat, saveChat } from '@/lib/pai-chat';
import { outcomeChoices, scriptedStep } from '@/lib/pai-interview';
import { nextThing, type NextThing } from '@/lib/pai-next';
import {
  FIELDS, addLog, calledName, deleteField, emptyProfile, loadProfile, saveProfile,
  type Field, type PaiProfile,
} from '@/lib/pai-profile';
import { createPaiId, receiptOf, type SignedReceipt } from '@/lib/pai-receipt';
import { REPID_ENGINE_URL, engineFetch } from '@/lib/repid-engine';
import { wipeBrowser } from '@/lib/wipe-browser';

type Phase = 'load' | 'intro' | 'name' | 'talk' | 'act' | 'result' | 'home';
const RECEIPTS_KEY = 'trustshell.pai-receipts.v1';
const LABEL: Record<Field, string> = {
  paiName: "Your PAI's name", first: 'Your first name', nick: 'What it calls you', ais: 'The AI you paste into', firstJob: 'What you asked for help with',
  never: 'Rules you set', superpower: 'Your one-line strength', habits: 'Habits', energy: 'What gives you energy',
  talk: 'Your interview answers', ikigai: 'Your working statement', experiment: 'Your experiment for this week', outcome: 'The outcome you chose', progress: 'What counts as progress',
  lessons: 'Lessons you approved', checkins: 'Your check-ins', log: 'Private progress',
};
const shown = (p: PaiProfile, f: Field): string => {
  if (f === 'habits') return p.habits.map((h) => `${h.kind}: ${h.text}`).join('; ');
  if (f === 'talk') return [p.talk.gives, p.talk.asked, p.talk.who, p.talk.change, p.talk.followA].filter((s) => s.trim()).join(' · ');
  if (f === 'lessons') return p.lessons.map((l) => l.text).join(' · ');
  if (f === 'checkins') return p.checkins.map((c) => `${c.at.slice(0, 10)}: ${c.tried}`).join(' · ');
  if (f === 'log') return p.log.length ? `${p.log.length} line${p.log.length === 1 ? '' : 's'}` : '';
  const v = p[f];
  return Array.isArray(v) ? v.join('; ') : String(v);
};
const store = (): Storage | null => { try { return window.localStorage; } catch { return null; } };
const gift = giftLink(GIFT_URL, null);
/** Stored receipts, each re-checked for shape and for naming this ID: a hand-edited store draws nothing. */
const readReceipts = (agentId: string): SignedReceipt[] => { try { const v = JSON.parse(store()?.getItem(RECEIPTS_KEY) || '[]'); return Array.isArray(v) ? v.flatMap((r) => receiptOf(r, agentId) ?? []) : []; } catch { return []; } };
const AI_LINK: Record<string, string> = { ChatGPT: 'https://chatgpt.com/', Claude: 'https://claude.ai/new', Gemini: 'https://gemini.google.com/app', Copilot: 'https://copilot.microsoft.com/' };

/**
 * The first PAI loop, in a browser and nothing else: make a PAI with a public ID, a short interview,
 * one next step, one draft checked and the lesson carried forward, and the record that shows what
 * somebody else has checked. No extension, no terminal, no key and no payment details.
 *
 * WHERE THINGS GO, and the page says each before it happens:
 *   - making the PAI asks the engine for a public ID. A random name is sent; nothing the person typed.
 *   - the interview and the draft check are scripts that run here and send nothing.
 *   - a plan sends the words of that request to the engine and one outside model.
 *   - what the PAI remembers is saved in this browser only (lib/pai-profile.ts); the key for the
 *     public ID is saved here too (lib/db.ts) and travels in the backup file.
 * Every answer is shown as plain text.
 */
export default function MyPaiPage() {
  const [phase, setPhase] = useState<Phase>('load');
  const [profile, setProfile] = useState<PaiProfile>(() => emptyProfile());
  const [saved, setSaved] = useState(true);
  const [adult, setAdult] = useState(false);
  const [agent, setAgent] = useState<{ id: string; apiKey?: string; createdAt: number } | null>(null);
  const [receipts, setReceipts] = useState<SignedReceipt[]>([]);
  const [making, setMaking] = useState(false);
  const [idNote, setIdNote] = useState('');
  const [job, setJob] = useState('');
  const [own, setOwn] = useState('');
  const [progress, setProgress] = useState('');
  const [ais, setAis] = useState<string[]>([]);
  const [never, setNever] = useState<string[]>([]);
  const [ownAi, setOwnAi] = useState('');
  const [ownNever, setOwnNever] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState('');
  const [model, setModel] = useState('');
  const [scripted, setScripted] = useState<{ step: string; prompt: string } | null>(null);
  const [fixing, setFixing] = useState(false);
  const [fix, setFix] = useState('');
  const [paused, setPaused] = useState(false);
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState('');
  const [checkin, setCheckin] = useState({ tried: '', happened: '', change: '' });
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [mail, setMail] = useState<'idle' | 'sent' | 'done' | 'failed'>('idle');
  const [pass, setPass] = useState({ a: '', b: '' });
  const [locked, setLocked] = useState('');
  const [unlock, setUnlock] = useState('');
  const [working, setWorking] = useState(false); // stretching a passphrase can take a few seconds on a phone
  const fileRef = useRef<HTMLInputElement>(null);

  const findAgent = async (id: string) => {
    if (!id) return null;
    try { const a = (await localDb.getAgents()).find((x) => x.id === id); return a ? { id: a.id, apiKey: a.apiKey, createdAt: a.createdAt } : { id, createdAt: Date.now() }; } catch { return { id, createdAt: Date.now() }; }
  };

  useEffect(() => {
    // After the first paint, as /pai does: storage is read in the browser only.
    void Promise.resolve().then(async () => {
      refRetry(store(), REPID_ENGINE_URL); // a count whose request failed last time
      const p = loadProfile(store());
      if (p && p.paiName) {
        setProfile(p); setAis(p.ais); setNever(p.never); setReceipts(readReceipts(p.agentId));
        setAgent(await findAgent(p.agentId));
        setPhase('home');
        countEvent(store(), 'return_resumed');
      } else { if (p) setProfile(p); setPhase('intro'); } // p: answers kept by the /ikigai interview, before the PAI has a name
    });
  }, []);

  const live = useRef(profile); // what was last kept, for a handler that finishes after a slow request
  const keep = (p: PaiProfile) => { live.current = p; setProfile(p); const ok = saveProfile(store(), { ...p, lastVisit: new Date().toISOString() }); setSaved(ok); return ok; };

  /** Ask the engine for a public ID. A failure is said plainly and never stops the walk. */
  async function makeId(p: PaiProfile): Promise<PaiProfile> {
    setMaking(true); setIdNote('');
    const made = await createPaiId();
    setMaking(false);
    if (!made.ok) {
      setIdNote(made.why === 'limit' ? 'The engine has made as many new IDs as it allows from this connection for now, so your PAI has no public ID yet. Everything else works, and you can ask again later from the record box.'
        : made.why === 'no_engine' ? 'This copy of the site has no engine address, so your PAI has no public ID.'
          : 'The engine could not be reached, so your PAI has no public ID yet. Everything else works, and you can ask again from the record box.');
      return p;
    }
    const a = { id: made.id, apiKey: made.apiKey, createdAt: Date.now() };
    try { await localDb.saveAgent({ id: a.id, name: p.paiName || 'My PAI', description: 'Personal AI created in the browser.', createdAt: a.createdAt, totalPrompts: 0, lastUsedAt: a.createdAt, apiKey: a.apiKey }); }
    catch { setIdNote('This browser would not store the key for your public ID, so it will be lost when you close the page. Download a backup now.'); }
    setAgent(a);
    countEvent(store(), 'pai_id_created');
    return { ...p, agentId: a.id };
  }

  async function run(ask: FirstAsk, corrected = false) {
    if ([ask.job, ask.correction ?? '', ask.progress ?? ''].some(isCrisis)) { setPaused(true); countEvent(store(), 'crisis_pause'); return; }
    const fallback = () => setScripted(scriptedStep(ask.job, ask.progress ?? '', profile.experiment));
    setScripted(null);
    if (!REPID_ENGINE_URL) { setError('This copy of the site has no engine address, so nothing was sent.'); fallback(); if (phase === 'act') setPhase('result'); return; }
    setBusy(true); setError('');
    try {
      const res = await engineFetch(`${REPID_ENGINE_URL}/api/v1/llm/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...tokenHeader() },
        body: JSON.stringify({ prompt: firstResultPrompt(ask), tier_preference: 'tier0_first' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.answer !== 'string' || !data.answer.trim()) {
        setError(
          data.error === 'daily_cap' ? "That's today's free plans used. It resets tomorrow."
            : data.error === 'verification_required' ? 'The free plans for visitors without an email are used up for today. Add your email below, or come back tomorrow.'
              : 'No plan came back: the engine did not run it. Your words were sent. Try again in a minute.',
        );
        if (!corrected) { fallback(); if (phase === 'act') setPhase('result'); }
        return;
      }
      setAnswer(data.answer.trim());
      setModel([data.provider, data.model_served ?? data.model].filter(Boolean).join(' · '));
      setFixing(false); setFix('');
      countEvent(store(), corrected ? 'first_result_corrected' : 'first_result_shown', phase === 'act' ? refSink(store(), REPID_ENGINE_URL) : undefined); // a later plan from the home screen is not a first plan on the ledger
      if (phase === 'act') setPhase('result');
    } catch {
      setError('Could not reach the engine, so no plan came back. Try again in a minute.');
      if (!corrected) { fallback(); if (phase === 'act') setPhase('result'); }
    } finally { setBusy(false); }
  }

  const chosen = () => (job === 'own' ? own : job).trim().slice(0, MAX_JOB);
  const asked = (): FirstAsk => ({
    job: chosen() || profile.outcome || profile.firstJob, progress: progress || profile.progress, ais: ais.length ? ais : profile.ais, never: never.length ? never : profile.never,
    lessons: profile.lessons.map((l) => l.text),
  });
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const withOwn = (list: string[], v: string) => (v.trim() && !list.includes(v.trim()) ? [...list, v.trim().slice(0, MAX_JOB)] : list);
  const pasteThis = () => scripted?.prompt ?? (answer.split(/PASTE THIS:\s*/i)[1] ?? '').trim();

  async function copyPrompt() {
    const text = pasteThis();
    try { await navigator.clipboard.writeText(text); setCopied('Copied.'); countEvent(store(), 'prompt_copied'); }
    catch { setCopied('This browser would not copy it. Select the words and copy them by hand.'); }
  }

  async function share() {
    let ref = '';
    try { ref = localStorage.getItem(MY_REF_KEY) || newRefId(); localStorage.setItem(MY_REF_KEY, ref); } catch { ref = newRefId(); }
    const link = shareLink(window.location.origin, ref);
    countEvent(store(), 'share_tap');
    try {
      if (navigator.share) await navigator.share({ text: shareText(link) });
      else { await navigator.clipboard.writeText(shareText(link)); setNote('Copied. Paste it into a message to a friend.'); }
    } catch { setNote(`Copy this link: ${link}`); }
  }

  const passBad = !!(pass.a || pass.b) && (pass.a.length < MIN_PASSPHRASE || pass.a !== pass.b);
  async function download() {
    if (passBad) return; // never a plain file when the person meant to lock it
    countEvent(store(), 'export_click');
    const plain = await buildPaiExport(profile, agent, receipts, loadChat(store(), profile.agentId));
    setWorking(true);
    let text = plain;
    try { if (pass.a) text = await lockExport(plain, pass.a); }
    catch { setNote('This browser could not lock the backup, so nothing was downloaded.'); return; }
    finally { setWorking(false); }
    setNote(pass.a ? 'Downloaded a locked backup. Keep the passphrase: we do not have it and cannot reset it.' : '');
    setPass({ a: '', b: '' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = `my-pai-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function load(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setNote(''); setUnlock('');
    if (isLocked(text)) { setLocked(text); return; }
    setLocked('');
    await loadText(text);
  }

  async function loadText(text: string) {
    const got = await parsePaiExport(text);
    if (!got.ok) { setNote(got.error); return; }
    if (got.agent) {
      try { const all = await localDb.getAgents(); if (!all.some((x) => x.id === got.agent!.id)) await localDb.saveAgent({ id: got.agent.id, name: got.profile.paiName || 'My PAI', createdAt: got.agent.createdAt, totalPrompts: 0, lastUsedAt: Date.now(), apiKey: got.agent.apiKey }); } catch { /* the ID still loads; the key could not be stored here */ }
    }
    try { store()?.setItem(RECEIPTS_KEY, JSON.stringify(got.receipts)); } catch { /* blocked store */ }
    const chatLost = !!got.chat && !saveChat(store(), got.profile.agentId, got.chat);
    setReceipts(got.receipts);
    setAgent(got.agent ?? (await findAgent(got.profile.agentId)));
    keep(got.profile); setAis(got.profile.ais); setNever(got.profile.never);
    setNote(chatLost ? 'Loaded your backup, except the chat: this browser would not save it.' : got.checked ? 'Loaded your backup. Its contents matched its fingerprint.' : 'Loaded your backup. It is an older file with no fingerprint, so it could not be checked for changes.');
    setPhase('home');
  }

  async function forgetAll() {
    if (!window.confirm('Delete everything TrustShell saved in this browser? That includes saved model keys, your other agents and their run history, and your sign-in. This cannot be undone.')) return;
    const session = (): Storage | null => { try { return window.sessionStorage; } catch { return null; } };
    if (!(await wipeBrowser([store(), session()]))) { setNote('Something could not be deleted. Clear this site\'s data in your browser settings.'); return; }
    setPass({ a: '', b: '' }); setLocked(''); setProfile(emptyProfile()); setAgent(null); setReceipts([]); setAnswer(''); setScripted(null); setJob(''); setOwn(''); setProgress(''); setAis([]); setNever([]); setPhase('intro');
  }

  const onReceipt = (r: SignedReceipt) => {
    const next = [r, ...receipts.filter((x) => x.receipt.id !== r.receipt.id)].slice(0, 50);
    setReceipts(next);
    try { store()?.setItem(RECEIPTS_KEY, JSON.stringify(next)); } catch { /* blocked store */ }
  };

  const next = phase === 'home' ? nextThing(profile) : null;
  /** Take the person to the thing suggested. Nothing is sent: a plan still needs its own button. */
  function doNext(n: NextThing) {
    if (n.kind === 'talk') { setJob(''); setPhase('talk'); return; }
    if (n.kind === 'outcome' || n.kind === 'rules') { setJob(n.kind === 'rules' && profile.outcome ? 'own' : ''); if (n.kind === 'rules') { setOwn(profile.outcome); setProgress(profile.progress); } setPhase('act'); return; }
    if (n.job) setOwn(n.job);
    const el = document.getElementById(n.kind === 'checkin' ? 'ci-tried' : n.kind === 'ask' ? 'next-job' : 'dc-draft');
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'center' });
  }

  const title = phase === 'home' ? `${profile.paiName}` : 'Your Personal AI';
  const hello = calledName(profile);
  const chat = phase === 'home' ? loadChat(store(), profile.agentId) : null;
  const choices = outcomeChoices(profile.talk, profile);
  const handoff = (ais.length ? ais : profile.ais).find((a) => AI_LINK[a]);

  if (paused) return <CrisisPause onBack={() => setPaused(false)} />;

  const plan = (answer || scripted) && (
    <section data-testid="result" className="mt-4">
      {answer ? (
        <>
          <p className="text-sm text-muted">A next step, written by an AI model{model ? ` (${model})` : ''}. It is a draft, not advice, and nobody has checked it.</p>
          <pre data-testid="plan" className="mt-2 whitespace-pre-wrap rounded-lg bg-(--tint) p-4 text-sm leading-relaxed text-foreground">{answer}</pre>
        </>
      ) : scripted && (
        <div data-testid="scripted-step" className="rounded-lg bg-(--tint) p-4 text-sm leading-relaxed text-foreground">
          <p className="text-muted">No AI model wrote this. It is a plain next step built from your own words, so you are not left waiting.</p>
          <p className="mt-2"><span className="font-semibold text-foreground">Next step:</span> {scripted.step}</p>
          <p className="mt-2"><span className="font-semibold text-foreground">A prompt for the AI you use:</span> {scripted.prompt}</p>
        </div>
      )}
      {pasteThis() && (
        <div className="mt-3 space-y-2">
          <button type="button" className={BTN_QUIET} data-testid="copy-plan-prompt" onClick={() => void copyPrompt()}>Copy the prompt</button>
          {handoff && <a className="block min-h-11 text-sm underline" href={AI_LINK[handoff]} target="_blank" rel="noopener noreferrer" data-testid="handoff">Open {handoff} to paste it</a>}
          {copied && <p role="status" className="text-sm text-muted">{copied}</p>}
        </div>
      )}
    </section>
  );

  return (
    <div className="min-h-screen">
      <OnboardingBar />
      <main className="mx-auto w-[min(640px,89%)] pb-12 pt-8">
        <h1 className="text-foreground sm:text-[52px]" data-testid="pai-title">{title}</h1>
        {!saved && <p role="alert" data-testid="not-saved" className="mt-2 text-sm text-(--warn)">This browser is blocking storage, so nothing is saved here. Download a backup before you leave.</p>}

        {phase === 'intro' && (
          <section data-testid="intro" className="mt-4 space-y-4">
            {(profile.ikigai || Object.values(profile.talk).some((v) => v.trim())) && <p data-testid="answers-here" className="rounded-lg border border-accent bg-(--tint) p-3 text-foreground">Your interview answers came with you, so you won&apos;t be asked them again. Next, give your AI a name.</p>}
            <p className="text-lg text-muted">Make your PAI, answer a few questions one at a time, and leave with one small thing to try. Free. No payment details. Stop any time.</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted" data-testid="disclosure">
              <li>Making your PAI asks our <Tip word="engine">engine</Tip> for a <Tip word="publicId">public ID</Tip>. No name or answer of yours is sent with it.</li>
              <li>The interview and the draft check run in this browser. Nothing you type in them is sent.</li>
              <li>When you ask for a next step, your words are sent to our engine and one outside <Tip word="model">AI model</Tip> to write it.</li>
              <li>What your PAI remembers is saved in this browser only. You can see it, change it, download it and delete it from this page.</li>
            </ul>
            <p className="text-sm text-muted"><a className="underline" href="/privacy.html#my-pai">What is sent and kept</a> · <Link className="underline" href="/how-it-works">What a PAI can do today</Link></p>
            <label className="flex min-h-11 items-center gap-3 text-foreground"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} className="h-5 w-5" /> I&apos;m 18 or older</label>
            <button type="button" className={BTN_MAIN} disabled={!adult} onClick={() => { countEvent(store(), 'interview_started'); setPhase('name'); }}>Create my PAI</button>
            <button type="button" className="min-h-11 text-sm text-muted underline" onClick={() => fileRef.current?.click()}>I have a backup to load</button>
          </section>
        )}

        {phase === 'name' && (
          <form data-testid="name" className="mt-6 space-y-4" onSubmit={async (e) => {
            e.preventDefault();
            const p = { ...profile, paiName: profile.paiName.trim().slice(0, 30), first: profile.first.trim(), nick: profile.nick.trim() };
            if (!p.paiName) return;
            const withId = await makeId(p);
            const kept = keep(withId); countEvent(store(), 'profile_saved', kept ? refSink(store(), REPID_ENGINE_URL) : undefined); setPhase(p.ikigai || Object.values(p.talk).some((v) => v.trim()) ? 'act' : 'talk'); // answered on the front page: not asked twice. A save that failed is not a saved PAI on the ledger
          }}>
            <p className="text-lg text-foreground">Rule 1 is written: I advise and draft, and I never act for you. Now make me yours.</p>
            <div>
              <label htmlFor="pai-name" className="mb-1 block font-medium text-foreground">What would you like to call me?</label>
              <div className="mb-2 flex gap-2">
                {NAME_IDEAS.map((n) => <button key={n} type="button" className="min-h-11 rounded-full border border-(--line-strong) px-4 text-sm text-foreground" onClick={() => setProfile({ ...profile, paiName: n })}>{n}</button>)}
              </div>
              <input id="pai-name" required maxLength={30} value={profile.paiName} onChange={(e) => setProfile({ ...profile, paiName: e.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor="first" className="mb-1 block font-medium text-foreground">Your first name (optional)</label>
              <input id="first" maxLength={80} autoComplete="given-name" value={profile.first} onChange={(e) => setProfile({ ...profile, first: e.target.value })} className={FIELD} />
            </div>
            <div>
              <label htmlFor="nick" className="mb-1 block font-medium text-foreground">A nickname you&apos;d rather I use (optional)</label>
              <input id="nick" maxLength={80} value={profile.nick} onChange={(e) => setProfile({ ...profile, nick: e.target.value })} className={FIELD} />
            </div>
            <button type="submit" className={BTN_MAIN} disabled={making}>{making ? 'Making your PAI…' : 'Make my PAI'}</button>
            <p className="text-xs text-muted">Your own name and nickname are saved in this browser, and we don&apos;t add them to what we send. The name you give me can go to our engine and an AI model when you chat or run a job. The engine is asked for an ID under a random name.</p>
          </form>
        )}

        {phase === 'talk' && (
          <>
            <RecordCard agentId={profile.agentId} receipts={receipts} retrying={making} onRetry={async () => { const { agentId } = await makeId(profile); if (agentId) keep({ ...live.current, agentId }); }} />
            {idNote && <p role="status" data-testid="id-note" className="mt-2 text-sm text-(--warn)">{idNote}</p>}
            <Interview start={profile.talk} onDone={(k: Kept) => {
              if (Object.values(k.talk).some(isCrisis)) { setPaused(true); countEvent(store(), 'crisis_pause'); return; }
              // Skipping everything on a second pass keeps what was saved before; it does not wipe it.
              keep(Object.values(k.talk).some((v) => v.trim()) || k.ikigai || k.experiment ? { ...profile, ...k } : profile); countEvent(store(), 'talk_done'); setJob(''); setPhase('act'); }} />
          </>
        )}

        {phase === 'act' && (
          <form data-testid="act" className="mt-4 space-y-5" onSubmit={(e) => {
            e.preventDefault();
            if (!chosen()) return;
            if ([chosen(), progress, ownAi, ownNever].some(isCrisis)) { setPaused(true); countEvent(store(), 'crisis_pause'); return; } // before anything is saved or sent
            // What they typed joins what they tapped.
            const allAis = withOwn(ais, ownAi); const allNever = withOwn(never, ownNever);
            setAis(allAis); setNever(allNever); setOwnAi(''); setOwnNever('');
            keep({ ...profile, outcome: chosen(), progress: progress.trim().slice(0, MAX_JOB), firstJob: profile.firstJob || chosen(), ais: allAis, never: allNever });
            if ((e.nativeEvent as SubmitEvent).submitter?.id === 'save-only') { setPhase('home'); return; } // kept here, sent nowhere
            void run({ ...asked(), job: chosen(), progress, ...(allAis.length ? { ais: allAis } : {}), ...(allNever.length ? { never: allNever } : {}) });
          }}>
            <fieldset>
              <legend className="mb-1 font-medium text-foreground">Pick one outcome to work on first.</legend>
              <div className="flex flex-col gap-2">
                {choices.map((c) => (
                  <button key={c} type="button" aria-pressed={job === c} onClick={() => setJob(c)} className={`min-h-11 rounded-lg border px-4 py-2 text-left text-sm ${job === c ? 'border-(--button) bg-(--tint) text-foreground' : 'border-(--line-strong) text-muted'}`}>{c}</button>
                ))}
                <button type="button" aria-pressed={job === 'own'} onClick={() => setJob('own')} className={`min-h-11 rounded-lg border px-4 py-2 text-left text-sm ${job === 'own' ? 'border-(--button) bg-(--tint) text-foreground' : 'border-(--line-strong) text-muted'}`}>Something else</button>
              </div>
              {job === 'own' && <textarea id="job" aria-label="The outcome, in your words" rows={2} maxLength={MAX_JOB} value={own} onChange={(e) => setOwn(e.target.value)} className={`${FIELD} mt-2`} placeholder="For example: plan my week, or write a hard email." />}
            </fieldset>
            <div>
              <label htmlFor="progress" className="mb-1 block font-medium text-foreground">What would count as progress?</label>
              <input id="progress" maxLength={MAX_JOB} value={progress} onChange={(e) => setProgress(e.target.value)} className={FIELD} placeholder="For example: one person tells me it helped." />
            </div>
            <fieldset>
              <legend className="mb-1 font-medium text-foreground">Which AI do you use today?</legend>
              <div className="flex flex-wrap gap-2">
                {AI_CHOICES.map((c) => (
                  <button key={c} type="button" aria-pressed={ais.includes(c)} onClick={() => toggle(ais, setAis, c)} className={`min-h-11 rounded-full border px-4 text-sm ${ais.includes(c) ? 'border-(--button) bg-(--tint) text-foreground' : 'border-(--line-strong) text-muted'}`}>{c}</button>
                ))}
              </div>
              <input aria-label="Or write your own AI" maxLength={60} value={ownAi} onChange={(e) => setOwnAi(e.target.value)} className={`${FIELD} mt-2`} placeholder="Or write your own" />
            </fieldset>
            <fieldset>
              <legend className="mb-1 font-medium text-foreground">What should I never do?</legend>
              <div className="flex flex-col gap-2">
                {NEVER_CHOICES.map((c) => (
                  <button key={c} type="button" aria-pressed={never.includes(c)} onClick={() => toggle(never, setNever, c)} className={`min-h-11 rounded-lg border px-4 text-left text-sm ${never.includes(c) ? 'border-(--button) bg-(--tint) text-foreground' : 'border-(--line-strong) text-muted'}`}>{c}</button>
                ))}
              </div>
              <input aria-label="Or write your own rule" maxLength={MAX_JOB} value={ownNever} onChange={(e) => setOwnNever(e.target.value)} className={`${FIELD} mt-2`} placeholder="Or write your own" />
            </fieldset>
            <p className="text-sm text-muted">Show my next step sends the outcome, what counts as progress and your choices above to our engine and one outside AI model. Save these without sending anything keeps them in this browser.</p>
            <button type="submit" className={BTN_MAIN} disabled={busy || !chosen()}>{busy ? 'Writing your next step…' : 'Show my next step'}</button>
            <button type="submit" id="save-only" className="mr-4 min-h-11 text-sm text-muted underline" disabled={busy || !chosen()}>Save these without sending anything</button>
            <button type="button" className="min-h-11 text-sm text-muted underline" onClick={() => setPhase('home')}>Skip this for now</button>
          </form>
        )}

        {(phase === 'result' || phase === 'home') && plan}
        {phase === 'result' && !fixing && (
          <div className="mt-4 space-y-3">
            {answer && <p className="font-medium text-foreground">Did I get that right?</p>}
            <button type="button" className={BTN_MAIN} onClick={() => setPhase('home')}>{answer ? "Yes, that's right" : 'Carry on'}</button>
            {answer && <button type="button" className={BTN_QUIET} onClick={() => setFixing(true)}>Not quite</button>}
            {!answer && <button type="button" className={BTN_QUIET} disabled={busy} data-testid="ask-again" onClick={() => void run(asked())}>{busy ? 'Asking…' : 'Ask the AI model again'}</button>}
          </div>
        )}
        {fixing && (
          <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); if (fix.trim()) void run({ ...asked(), correction: fix, before: answer }, true); }}>
            <label htmlFor="fix" className="block font-medium text-foreground">What did I get wrong?</label>
            <input id="fix" maxLength={MAX_JOB} value={fix} onChange={(e) => setFix(e.target.value)} className={FIELD} />
            <button type="submit" className={BTN_MAIN} disabled={busy || !fix.trim()}>{busy ? 'Fixing it…' : 'Fix my plan'}</button>
          </form>
        )}

        {phase === 'home' && (
          <section data-testid="home" className="mt-4 space-y-6">
            <p className="text-lg text-foreground" data-testid="greeting">{hello ? `Good to see you, ${hello}.` : 'Good to see you.'} I&apos;m {profile.paiName}. {saved ? 'What you told me is saved in this browser.' : ''}</p>

            {next && (
              <section data-testid="next-thing" data-kind={next.kind} className="ts-sand">
                <p className="text-sm font-semibold text-muted">What I suggest next</p>
                <h2 className="mt-1 text-[26px] text-foreground">{next.title}</h2>
                <p className="mt-2 break-words text-foreground">{next.why}</p>
                <button type="button" className={`${BTN_MAIN} mt-4`} onClick={() => doNext(next)}>{next.button}</button>
                <p className="mt-2 text-sm text-muted">Picked by simple rules in this browser. No AI read your profile.</p>
              </section>
            )}

            <RecordCard agentId={profile.agentId} receipts={receipts} retrying={making} onRetry={async () => { const { agentId } = await makeId(profile); if (agentId) keep({ ...live.current, agentId }); }} />
            {idNote && <p role="status" data-testid="id-note" className="text-sm text-(--warn)">{idNote}</p>}

            {(profile.outcome || profile.experiment || profile.ikigai) && (
              <div data-testid="working-on" className="rounded-lg border border-border p-4 text-sm text-foreground">
                <h2 className="text-[22px] text-foreground">What you are working on</h2>
                {profile.ikigai && <p className="mt-2"><span className="text-muted">Working statement:</span> {profile.ikigai}</p>}
                {profile.outcome && <p className="mt-2"><span className="text-muted">Outcome:</span> {profile.outcome}{profile.progress ? ` (progress: ${profile.progress})` : ''}</p>}
                {profile.experiment && <p className="mt-2"><span className="text-muted">This week:</span> {profile.experiment}</p>}
                <button type="button" className="mt-2 min-h-11 underline" onClick={() => { setJob(''); setPhase('talk'); }}>Change my answers</button>
              </div>
            )}

            <TakeAnywhere profile={profile} keep={keep} store={store()} />

            {(profile.outcome || profile.experiment) && (
              <form data-testid="checkin" className="space-y-3 rounded-lg border border-border p-4" onSubmit={(e) => {
                e.preventDefault();
                const c = { at: new Date().toISOString(), tried: checkin.tried.trim().slice(0, 300), happened: checkin.happened.trim().slice(0, 300), change: checkin.change.trim().slice(0, 300) };
                if (!c.tried) return;
                if ([c.tried, c.happened, c.change].some(isCrisis)) { setPaused(true); countEvent(store(), 'crisis_pause'); return; } // before it is saved
                keep(addLog({ ...profile, checkins: [c, ...profile.checkins].slice(0, 10) }, { kind: 'checkin', verdict: '', note: 'You said what you tried. This is your own report, not checked by anyone.' }));
                countEvent(store(), 'checkin_saved'); setCheckin({ tried: '', happened: '', change: '' }); setNote('Saved your check-in in this browser.');
              }}>
                <h2 className="text-[22px] text-foreground">Back again? Tell me how it went.</h2>
                <label htmlFor="ci-tried" className="block text-sm text-muted">What did you try?</label>
                <input id="ci-tried" maxLength={300} value={checkin.tried} onChange={(e) => setCheckin({ ...checkin, tried: e.target.value })} className={FIELD} />
                <label htmlFor="ci-happened" className="block text-sm text-muted">What happened?</label>
                <input id="ci-happened" maxLength={300} value={checkin.happened} onChange={(e) => setCheckin({ ...checkin, happened: e.target.value })} className={FIELD} />
                <label htmlFor="ci-change" className="block text-sm text-muted">What do you want to change?</label>
                <input id="ci-change" maxLength={300} value={checkin.change} onChange={(e) => setCheckin({ ...checkin, change: e.target.value })} className={FIELD} />
                <button type="submit" className={BTN_QUIET} disabled={!checkin.tried.trim()}>Save this check-in</button>
                <p className="text-xs text-muted">Saved only if you press the button. It is your own report, so it stays private and adds nothing to your public record.</p>
              </form>
            )}

            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (own.trim()) void run({ ...asked(), job: own }); }}>
              <label htmlFor="next-job" className="block font-medium text-foreground">What would you like help with now?</label>
              <textarea id="next-job" rows={2} maxLength={MAX_JOB} value={own} onChange={(e) => setOwn(e.target.value)} className={FIELD} />
              <button type="submit" className={BTN_MAIN} disabled={busy || !own.trim()}>{busy ? 'Writing your plan…' : 'Show a plan'}</button>
            </form>

            <DraftCheck profile={profile} keep={keep} agent={agent} onReceipt={onReceipt} />

            {profile.lessons.length > 0 && (
              <div data-testid="lessons" className="rounded-lg border border-border p-4">
                <h2 className="text-[22px] text-foreground">Lessons you approved</h2>
                <ul className="mt-2 space-y-2 text-sm">
                  {profile.lessons.map((l, i) => (
                    <li key={l.at + i} className="flex items-start justify-between gap-3">
                      <span className="text-foreground">{l.text}</span>
                      <button type="button" className="min-h-11 shrink-0 text-muted underline" onClick={() => keep({ ...profile, lessons: profile.lessons.filter((_, j) => j !== i) })}>Remove</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {profile.log.length > 0 && (
              <details data-testid="progress" className="rounded-lg border border-border p-4">
                <summary className="min-h-11 cursor-pointer font-medium text-foreground">Private progress ({profile.log.length})</summary>
                <p className="mt-1 text-xs text-muted">Only on this device. None of this is on your public record, because nobody but you has checked it.</p>
                <ul className="mt-2 space-y-1 text-sm text-muted">
                  {profile.log.map((l, i) => <li key={l.at + i}>{l.at.slice(0, 10)} · {l.note}</li>)}
                </ul>
              </details>
            )}

            <details data-testid="memory" className="rounded-lg border border-border p-4">
              <summary className="min-h-11 cursor-pointer font-medium text-foreground">See everything you saved</summary>
              <ul className="mt-2 space-y-2">
                {FIELDS.filter((f) => shown(profile, f)).map((f) => (
                  <li key={f} className="flex items-start justify-between gap-3 text-sm">
                    <span><span className="text-muted">{LABEL[f]}:</span> <span className="text-foreground">{shown(profile, f)}</span></span>
                    {f !== 'paiName' && <button type="button" className="min-h-11 shrink-0 text-muted underline" onClick={() => { countEvent(store(), 'delete_click'); keep(deleteField(profile, f)); if (f === 'talk' || f === 'ikigai' || f === 'experiment') dropPlan(tabStore()); }}>Forget</button>}
                  </li>
                ))}
                {chat && (
                  <li data-testid="chat-kept" className="flex items-start justify-between gap-3 text-sm">
                    <span><span className="text-muted">The chat you asked me to remember:</span> <span className="text-foreground">{chat.length} message{chat.length === 1 ? '' : 's'}</span></span>
                    <button type="button" className="min-h-11 shrink-0 text-muted underline" onClick={() => setNote(forgetChat(store()) ? 'Forgot the chat.' : 'This browser would not delete the chat. Clear this site\'s data in your browser settings.')}>Forget</button>
                  </li>
                )}
              </ul>
              <div className="mt-3 space-y-2 text-sm">
                <label htmlFor="lock-a" className="block text-muted">Lock the backup with a passphrase (recommended, {MIN_PASSPHRASE} characters or more)</label>
                <input id="lock-a" type="password" autoComplete="new-password" value={pass.a} onChange={(e) => setPass({ ...pass, a: e.target.value })} className={FIELD} />
                {pass.a && <><label htmlFor="lock-b" className="block text-muted">Type it again</label>
                  <input id="lock-b" type="password" autoComplete="new-password" value={pass.b} onChange={(e) => setPass({ ...pass, b: e.target.value })} className={FIELD} /></>}
                {passBad && <p data-testid="pass-bad" className="text-(--warn)">{pass.a.length < MIN_PASSPHRASE ? `Use at least ${MIN_PASSPHRASE} characters.` : 'The two do not match yet.'}</p>}
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-sm">
                <button type="button" className="min-h-11 underline disabled:opacity-50" data-testid="download" disabled={passBad || working} onClick={() => void download()}>Download a backup</button>
                <button type="button" className="min-h-11 underline" onClick={() => fileRef.current?.click()}>Load a backup</button>
                <button type="button" data-testid="delete-all" className="min-h-11 text-(--state-failed) underline" onClick={() => void forgetAll()}>Delete everything</button>
              </div>
              <p className="mt-2 text-xs text-muted">Saved in this browser only. Another phone or computer will not have it, and some browsers clear it after a week away. A backup keeps it safe and moves it: load it in another browser and your PAI, its public ID and its record come with it.</p>
              <p className="mt-1 text-xs text-muted">{pass.a ? 'With a passphrase, the file is encrypted here before you download it. If you lose the passphrase, nobody can open the file, and that includes us.' : `Without a passphrase: ${PAI_EXPORT_WARNING}`}</p>
              <p className="mt-1 text-xs text-muted">Delete everything clears what TrustShell saved in this browser, including saved model keys, other agents and your sign-in. The public ID stays on the engine with its score; it holds no name or answer of yours, and nothing here can remove it yet.</p>
            </details>

            {/* Section 2.8 phase 2 surface. Renders NOTHING unless NEXT_PUBLIC_MEMORY_CHOICE is
                "on", so this line changes nothing in production until Sean turns it on. */}
            <MemoryChoicePanel />

            <div className="space-y-3">
              <button type="button" className={BTN_QUIET} data-testid="share" onClick={() => void share()}>Send this to someone you thought of</button>
              <p className="text-xs text-muted">The message carries a link and none of your answers.</p>
            </div>

            {gift && (
              <div className="rounded-lg border border-border p-4" data-testid="gift">
                <p className="font-medium text-foreground">Know someone who would like a guide?</p>
                <p className="mt-1 text-sm text-muted">Build Your Own AI Assistant is a live four-week class you can give as a gift. It is sold by AIdeaGuy, a separate site.</p>
                <a href={gift} rel="noopener" className="mt-2 inline-block min-h-11 underline" onClick={() => countEvent(store(), 'gift_tap')}>See the class</a>
              </div>
            )}

            <details className="rounded-lg border border-border p-4" data-testid="email">
              <summary className="min-h-11 cursor-pointer font-medium text-foreground">Add your email (optional)</summary>
              <p className="mt-1 text-sm text-muted">We send a 6-digit code to check the address is yours. It lets you keep making plans after the free ones for visitors run out. It does not move your PAI to another device yet.</p>
              {mail !== 'done' ? (
                <div className="mt-3 space-y-3">
                  <input aria-label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} placeholder="you@example.com" />
                  <button type="button" className={BTN_QUIET} disabled={!EMAIL_RE.test(email.trim())} onClick={async () => { const r = await requestCode(email.trim()); setMail(r.ok ? 'sent' : 'failed'); if (r.ok) countEvent(store(), 'email_code_sent'); }}>Send me a code</button>
                  {mail === 'sent' && (
                    <>
                      <input aria-label="Code from the email" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} className={FIELD} placeholder="6-digit code" />
                      <button type="button" className={BTN_MAIN} disabled={!code.trim()} onClick={async () => { const r = await verifyCode(email.trim(), code.trim()); if (r.ok) { setMail('done'); countEvent(store(), 'email_verified'); } else setMail('failed'); }}>Check the code</button>
                    </>
                  )}
                  {mail === 'failed' && <p role="alert" data-testid="email-failed" className="text-sm text-(--state-failed)">That did not work. Nothing was changed. Check the address or the code and try again.</p>}
                </div>
              ) : <p role="status" data-testid="email-done" className="mt-3 text-accent">Your email is checked.</p>}
            </details>

            {agent?.apiKey ? (
              <p className="text-sm text-muted">
                <Link href="/pai?mine" className="underline" data-testid="talk-to-pai">Talk to {profile.paiName}</Link>. It uses your rules and lessons. What you type there, with those, is sent to our engine and an outside AI model, and each answer is checked and counted on its public record.
              </p>
            ) : (
              <p className="text-sm text-muted">{profile.paiName} advises and drafts. It cannot act for you. You can <Link href="/agents" className="underline">create a separate agent</Link> with its own rules and public record.</p>
            )}
          </section>
        )}

        {locked && (
          <form data-testid="unlock" className="mt-4 space-y-3 rounded-lg border border-border p-4" onSubmit={async (e) => {
            e.preventDefault();
            setWorking(true);
            const text = await unlockExport(locked, unlock);
            setWorking(false);
            if (text === null) { setNote('That did not open it. The passphrase is wrong, or the file was changed. Nothing was loaded.'); return; }
            setLocked(''); setUnlock(''); await loadText(text);
          }}>
            <label htmlFor="unlock-pass" className="block font-medium text-foreground">This backup is locked. What is its passphrase?</label>
            <input id="unlock-pass" type="password" autoComplete="off" value={unlock} onChange={(e) => setUnlock(e.target.value)} className={FIELD} />
            <button type="submit" className={BTN_MAIN} disabled={!unlock || working}>{working ? 'Opening it…' : 'Open my backup'}</button>
            <button type="button" className="min-h-11 text-sm text-muted underline" onClick={() => { setLocked(''); setUnlock(''); setNote(''); }}>Cancel</button>
          </form>
        )}
        {error && <p role="alert" data-testid="error" className="mt-4 text-sm text-(--state-failed)">{error}</p>}
        {note && <p role="status" data-testid="note" className="mt-4 text-sm text-muted">{note}</p>}
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void load(f); }} />
      </main>
    </div>
  );
}
