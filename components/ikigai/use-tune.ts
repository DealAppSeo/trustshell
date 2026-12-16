'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LOOP, type Note, type Tune } from '@/lib/ikigai-mood';

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function play(c: AudioContext, out: AudioNode, n: Note, wave: OscillatorType, at: number, beat: number) {
  const o = c.createOscillator(); const g = c.createGain(); const len = n.beats * beat;
  o.type = n.part === 'pad' || n.part === 'bell' ? 'sine' : n.part === 'bass' ? 'triangle' : wave;
  o.frequency.value = hz(n.midi);
  // A sawtooth is far louder to the ear than a sine at the same level.
  const peak = n.gain * (o.type === 'sawtooth' ? 0.35 : 1);
  const rise = n.part === 'pad' ? len * 0.3 : 0.02;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(peak, at + rise);
  g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(len, rise + 0.1) + 0.25);
  o.connect(g).connect(out);
  o.start(at); o.stop(at + len + 0.5);
}

/**
 * Plays the tune in the browser with Web Audio: no file is downloaded. It never starts by itself.
 * Beats are scheduled one at a time, so a new answer is heard on the next beat. It stops when the
 * page goes to the background or away.
 */
export function useTune(tune: Tune): { on: boolean; failed: boolean; toggle: () => void; stop: () => void } {
  const [on, setOn] = useState(false);
  const [failed, setFailed] = useState(false);
  const latest = useRef(tune);
  const live = useRef<{ c: AudioContext; timer: ReturnType<typeof setInterval> } | null>(null);
  useEffect(() => { latest.current = tune; }, [tune]);

  const stop = useCallback(() => {
    if (live.current) { clearInterval(live.current.timer); void live.current.c.close(); live.current = null; }
    setOn(false);
  }, []);

  const start = useCallback(() => {
    try {
      const c = new AudioContext();
      const out = c.createGain(); const soft = c.createBiquadFilter(); const echo = c.createDelay(1); const back = c.createGain();
      out.gain.setValueAtTime(0, c.currentTime); out.gain.linearRampToValueAtTime(0.3, c.currentTime + 1);
      soft.type = 'lowpass'; soft.frequency.value = 2200; echo.delayTime.value = 0.33; back.gain.value = 0.28;
      out.connect(soft); soft.connect(c.destination); soft.connect(echo); echo.connect(back); back.connect(c.destination); back.connect(echo);
      let next = c.currentTime + 0.1; let b = 0;
      const ahead = () => {
        while (next < c.currentTime + 0.4) {
          const t = latest.current; const beat = 60 / t.bpm;
          for (const n of t.notes) if (n.beat >= b && n.beat < b + 1) play(c, out, n, t.wave, next + (n.beat - b) * beat, beat);
          next += beat; b = (b + 1) % LOOP;
        }
      };
      ahead();
      live.current = { c, timer: setInterval(ahead, 120) };
      setFailed(false); setOn(true);
    } catch { setFailed(true); }
  }, []);

  useEffect(() => {
    const away = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', away);
    return () => { document.removeEventListener('visibilitychange', away); stop(); };
  }, [stop]);

  return { on, failed, toggle: on ? stop : start, stop };
}
