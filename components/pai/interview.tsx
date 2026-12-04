'use client';

import { useState } from 'react';
import { BTN_MAIN, BTN_QUIET, FIELD } from '@/components/onboarding-bar';
import { QUESTIONS, experiment, followUp, ikigaiDraft, reflect, type Question } from '@/lib/pai-interview';
import { EMPTY_TALK, MAX_ANSWER, type Talk } from '@/lib/pai-profile';

export interface Kept { talk: Talk; ikigai: string; experiment: string }

/**
 * One question on screen at a time. Skip is as big as Next, Back goes to the answer before so it
 * can be changed, and nothing typed here is sent anywhere (lib/pai-interview.ts is a script).
 * It ends on what was heard, a statement to rewrite and one small experiment, each with its own
 * tick: only what is ticked is handed to the page to save.
 */
export function Interview({ start, onDone }: { start?: Talk; onDone: (kept: Kept) => void }) {
  const [talk, setTalk] = useState<Talk>(start ?? EMPTY_TALK);
  const [at, setAt] = useState(0); // 0..3 the four questions, 4 the follow-up, 5 the reflection
  const [draft, setDraft] = useState(start?.gives ?? '');
  const [ikigai, setIkigai] = useState('');
  const [trial, setTrial] = useState('');
  const [keep, setKeep] = useState({ answers: true, ikigai: true, experiment: true });

  const follow = followUp(talk);
  const q: Question | null = at < QUESTIONS.length ? QUESTIONS[at] : at === QUESTIONS.length ? follow : null;
  const valueAt = (i: number, t: Talk) => (i < QUESTIONS.length ? t[QUESTIONS[i].slot as keyof Talk] : t.followA);

  function go(answer: string) {
    const a = answer.trim().slice(0, MAX_ANSWER);
    let next: Talk = at < QUESTIONS.length ? { ...talk, [QUESTIONS[at].slot]: a } : { ...talk, followQ: a ? follow?.text ?? '' : '', followA: a };
    // An answer changed on the way back can make the old follow-up about something no longer said.
    if (at < QUESTIONS.length && followUp(next)?.text !== talk.followQ) next = { ...next, followQ: '', followA: '' };
    setTalk(next);
    let to = at + 1;
    if (to === QUESTIONS.length && !followUp(next)) to += 1; // everything skipped: no follow-up to ask
    if (to > QUESTIONS.length) { setIkigai(ikigaiDraft(next)); setTrial(experiment(next)); }
    setAt(to);
    setDraft(valueAt(to, next) ?? '');
  }
  function back() {
    let to = at - 1;
    if (to === QUESTIONS.length && !follow) to -= 1;
    setAt(to);
    setDraft(valueAt(to, talk) ?? '');
  }

  if (q) {
    const n = Math.min(at + 1, QUESTIONS.length + 1);
    return (
      <form data-testid="talk" className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); go(draft); }}>
        <p className="text-sm text-slate-400" data-testid="talk-count">Question {n} of {QUESTIONS.length + 1}. Nothing you type here leaves this device.</p>
        <label htmlFor="talk-answer" className="block text-xl font-semibold text-white" data-testid="talk-question">{q.text}</label>
        <p className="text-sm text-slate-400">{q.why}</p>
        <textarea id="talk-answer" rows={3} maxLength={MAX_ANSWER} value={draft} onChange={(e) => setDraft(e.target.value)} className={FIELD} placeholder={q.placeholder} />
        <button type="submit" className={BTN_MAIN} disabled={!draft.trim()}>Next</button>
        <button type="button" className={BTN_QUIET} onClick={() => go('')}>Skip this one</button>
        {at > 0 && <button type="button" className="min-h-11 text-sm text-slate-400 underline" onClick={back}>Back, to change my last answer</button>}
      </form>
    );
  }

  const heard = reflect(talk);
  const nothing = !Object.values({ ...talk, followQ: '' }).some((v) => v.trim());
  return (
    <section data-testid="reflect" className="mt-4 space-y-5">
      <p className="text-lg text-slate-200" data-testid="reflection">{heard}</p>
      {!nothing && (
        <>
          <label className="flex min-h-11 items-start gap-3 text-slate-200"><input type="checkbox" className="mt-1 h-5 w-5" checked={keep.answers} onChange={(e) => setKeep({ ...keep, answers: e.target.checked })} /> Keep my answers in this browser</label>
          <div>
            <label htmlFor="ikigai" className="mb-1 block font-medium text-white">A working statement. Change any of it.</label>
            <p className="mb-2 text-sm text-slate-400">Some people call this their ikigai: where what you enjoy, what you are good at and who you want to help meet. This draft only rearranges your own words. It is not a finding about you.</p>
            <textarea id="ikigai" data-testid="ikigai" rows={4} maxLength={400} value={ikigai} onChange={(e) => setIkigai(e.target.value)} className={FIELD} placeholder="There was too little to draft one. Write your own, or leave it empty." />
            <label className="mt-2 flex min-h-11 items-start gap-3 text-slate-200"><input type="checkbox" className="mt-1 h-5 w-5" checked={keep.ikigai} onChange={(e) => setKeep({ ...keep, ikigai: e.target.checked })} /> This feels true enough to keep</label>
          </div>
          <div>
            <label htmlFor="trial" className="mb-1 block font-medium text-white">One small experiment for this week</label>
            <textarea id="trial" data-testid="experiment" rows={4} maxLength={MAX_ANSWER} value={trial} onChange={(e) => setTrial(e.target.value)} className={FIELD} />
            <label className="mt-2 flex min-h-11 items-start gap-3 text-slate-200"><input type="checkbox" className="mt-1 h-5 w-5" checked={keep.experiment} onChange={(e) => setKeep({ ...keep, experiment: e.target.checked })} /> Keep this experiment</label>
          </div>
        </>
      )}
      <button type="button" className={BTN_MAIN} data-testid="reflect-save"
        onClick={() => onDone({ talk: keep.answers && !nothing ? talk : { ...EMPTY_TALK }, ikigai: keep.ikigai && !nothing ? ikigai.trim() : '', experiment: keep.experiment && !nothing ? trial.trim() : '' })}>
        {nothing ? 'Carry on' : 'Save what I ticked'}
      </button>
      <button type="button" className="min-h-11 text-sm text-slate-400 underline" onClick={back}>Back, to change an answer</button>
    </section>
  );
}
