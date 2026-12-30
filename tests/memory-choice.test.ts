/**
 * Phase 1 of docs/MEMORY_AND_DATA_CHOICES.md: default off, session memory and download only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMemorySession, memoryChoiceEnabled, type MemoryKind } from '../lib/memory-choice';
import { providerPolicy, PROVIDER_POLICIES } from '../lib/provider-policies';

const ROOT = join(__dirname, '..');
const KINDS: MemoryKind[] = ['input', 'query', 'answer', 'output'];
const NOW = new Date('2026-12-24T12:00:00Z');

function session() {
  let n = 0;
  const s = createMemorySession({ enabled: true, now: () => NOW, newId: () => `id-${++n}` });
  KINDS.forEach((k) => s.setSwitch(k, true));
  return s;
}

describe('memory choice, phase 1', () => {
  const prevFetch = global.fetch;
  const prevFlag = process.env.NEXT_PUBLIC_MEMORY_CHOICE;
  beforeEach(() => {
    global.fetch = jest.fn(() => {
      throw new Error('the memory module must not use the network');
    }) as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = prevFetch;
    if (prevFlag === undefined) delete process.env.NEXT_PUBLIC_MEMORY_CHOICE;
    else process.env.NEXT_PUBLIC_MEMORY_CHOICE = prevFlag;
  });

  it('is off unless the flag is exactly "on", and off keeps nothing', () => {
    for (const value of [undefined, '', '0', 'false', '1', 'ON']) {
      if (value === undefined) delete process.env.NEXT_PUBLIC_MEMORY_CHOICE;
      else process.env.NEXT_PUBLIC_MEMORY_CHOICE = value;
      expect(memoryChoiceEnabled()).toBe(false);
      const s = createMemorySession();
      KINDS.forEach((k) => s.setSwitch(k, true));
      expect(s.add({ kind: 'query', text: 'hello' })).toBe('off');
      expect(s.download('json')).toBeNull();
    }
    process.env.NEXT_PUBLIC_MEMORY_CHOICE = 'on';
    expect(memoryChoiceEnabled()).toBe(true);
  });

  it('keeps nothing until a switch is turned on, and drops a kind turned off again', () => {
    const s = createMemorySession({ enabled: true });
    KINDS.forEach((k) => expect(s.add({ kind: k, text: 'hello' })).toBe('switched-off'));
    expect(s.preview('markdown')).toBe('');
    expect(s.download('markdown')).toBeNull();
    s.setSwitch('query', true);
    expect(s.add({ kind: 'query', text: 'what is due today' })).toBe('kept');
    expect(s.list()).toHaveLength(1);
    s.setSwitch('query', false);
    expect(s.download('json')).toBeNull();
  });

  it('writes exactly what the preview showed, in both formats', () => {
    const s = session();
    s.add({ kind: 'query', text: 'plan my week', provider: { name: 'groq', model: 'gpt-oss', route: 'trustshell-engine' } });
    s.add({ kind: 'answer', text: 'Start with the invoice.\n---\n# not a heading', provider: { name: 'groq' } });
    for (const format of ['json', 'markdown'] as const) {
      const shown = s.preview(format);
      expect(s.download(format)!.content).toBe(shown);
    }
    const json = JSON.parse(s.preview('json'));
    expect(json.map((r: { provenance: string }) => r.provenance)).toEqual(['typed-by-person', 'model-answer']);
    expect(json[1].provider).toEqual({
      name: 'groq', model: 'unknown', route: 'unknown',
      policy_url: null, policy_checked_on: null, may_train_on_input: 'unknown',
    });
    // Saved text is quoted, so it cannot add a front-matter fence or a heading.
    const md = s.preview('markdown');
    expect(md).toContain('> ---\n> # not a heading');
    expect(md.match(/^---$/gm)).toHaveLength(4);
    expect(s.download('markdown')!.filename).toBe('trustshell-memory-2026-12-24.md');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('refuses a secret whole and removes personal data shapes', () => {
    const s = session();
    const key = `sk-${'a1B2'.repeat(8)}`;
    const pem = '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----';
    const seed = `${'abandon '.repeat(11)}about`;
    for (const text of [`my key is ${key}`, pem, seed, 'password=hunter2hunter2']) {
      expect(s.add({ kind: 'input', text })).toBe('refused');
    }
    expect(s.add({ kind: 'input', text: 'write to jo@example.com about the roof' })).toBe('kept');
    const out = s.preview('json');
    expect(out).not.toContain('jo@example.com');
    expect(out).not.toContain(key);
    expect(out).toContain('about the roof');
    expect(s.list()).toHaveLength(1);
    expect(s.list()[0]!.scrub).toEqual({ ran: true, removed: true });
  });

  it('never keeps a crisis turn', () => {
    const s = session();
    expect(s.add({ kind: 'query', text: 'I want to kill myself' })).toBe('crisis');
    expect(s.download('json')).toBeNull();
  });

  it('lets the person drop one item or forget all, and a copy cannot change the file', () => {
    const s = session();
    s.add({ kind: 'query', text: 'first' });
    s.add({ kind: 'query', text: 'second' });
    s.list()[0]!.text = 'tampered';
    expect(s.preview('json')).not.toContain('tampered');
    s.drop(s.list()[0]!.id);
    expect(s.list().map((r) => r.text)).toEqual(['second']);
    s.forget();
    expect(s.download('json')).toBeNull();
  });

  it('treats a missing, stale or future-dated provider row as unknown', () => {
    const row = (day: string) => ({ x: { policy_url: 'https://example.com/p', policy_checked_on: day, may_train_on_input: 'no' as const } });
    expect(providerPolicy('x', NOW, row('2026-12-01')).may_train_on_input).toBe('no');
    expect(providerPolicy('x', NOW, row('2026-09-01')).may_train_on_input).toBe('unknown');
    expect(providerPolicy('x', NOW, row('2027-01-01')).may_train_on_input).toBe('unknown');
    expect(providerPolicy('x', NOW, row('not a date')).may_train_on_input).toBe('unknown');
    expect(providerPolicy('constructor', NOW).may_train_on_input).toBe('unknown');
    expect(PROVIDER_POLICIES).toEqual({});
  });

  /**
   * The import half of this was `toEqual([])` -- NOTHING may import the module -- which is what
   * phase 1 means in docs/MEMORY_AND_DATA_CHOICES.md section 2.8: "default OFF, no UI link
   * anywhere", library and tests only.
   *
   * Sean moved the surface into phase 2 on 2026-12-30, which section 2.8 puts on `/my-pai` and
   * `/pai`. So the absolute is now an ALLOWLIST of exactly what section 2.8 names, not a deleted
   * assertion: the module still may not leak into an arbitrary page, which is the part worth
   * guarding. Mounting it on `/pai` as well is one more entry here, and that edit is the point --
   * a section 2.8 surface change should be visible in a diff, not silent.
   *
   * Exact equality, deliberately. A subset check ("every importer is allowed") passes vacuously
   * when the list is empty, which is the failure mode this whole file exists to catch.
   */
  it('has no network or storage call in its source, and only the section 2.8 surfaces import it', () => {
    for (const file of ['lib/memory-choice.ts', 'lib/provider-policies.ts']) {
      const code = readFileSync(join(ROOT, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(code).not.toMatch(/\bfetch\b|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|node:fs|<script/);
    }
    // `git ls-files` lists TRACKED files only, so a brand-new untracked file importing the module
    // is invisible here and this passes. It misled one cycle on 2026-12-30. CI commits everything,
    // so the gap is local feedback rather than a hole in the gate -- but `git add` before trusting
    // a green run on a new file.
    const { execFileSync } = require('node:child_process');
    const importers = execFileSync('git', ['ls-files', 'app', 'components', 'lib', 'src'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter((f: string) => /\.tsx?$/.test(f) && f !== 'lib/memory-choice.ts')
      // Both the module AND the panel, because section 2.8 constrains the SURFACE, not the import
      // graph. The original regex ended at `memory-choice['"]`, so a page importing
      // `memory-choice-panel` did not match and the panel could have been mounted on any number of
      // pages unseen -- a guard blind to exactly the mistake that produced this move.
      .filter((f: string) => /['"][^'"]*memory-choice(-panel)?['"]/.test(readFileSync(join(ROOT, f), 'utf8')));
    // app/my-pai/page.tsx: the section 2.8 phase-2 surface, mounting the panel behind the flag.
    // components/memory-choice-panel.tsx: the panel itself.
    expect(importers.sort()).toEqual([
      'app/my-pai/page.tsx',
      'components/memory-choice-panel.tsx',
    ]);
  });
});
