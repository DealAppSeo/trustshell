import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runRules } from '../src/cli/rules';
import { evaluate, fromClaudeHook, loadRules, makeEvent, parseRules, testRules } from '../src/lib/rules';

const STARTER = join(__dirname, '..', 'rules', 'starter.json');
let dir: string;
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'rules-')); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const rule = (over: Record<string, unknown> = {}) => ({
  id: 'r1', decision: 'deny', why: 'because.', fix: 'do this.',
  when: [{ tool: '^bash$', all: ['boom'], none: ['--safe'] }],
  fixtures: {
    deny: [{ tool: 'Bash', input: { command: 'boom' } }],
    allow: [{ tool: 'Bash', input: { command: 'boom --safe' } }, { tool: 'Bash', input: { command: 'ok' } }],
  },
  ...over,
});
const problems = (over: Record<string, unknown>) => testRules(parseRules([rule(over)]))[0]!.problems.join('; ');
const bash = (command: string) => makeEvent({ tool: 'Bash', input: { command } });

test('normalises names, text and path', () => {
  expect(makeEvent({ tool: 'run_terminal_command', input: { command: 'Git   PUSH\n now', description: 'x' } })).toMatchObject({ tool: 'bash', text: 'git push now' });
  expect(makeEvent({ tool: 'run_terminal_cmd' }).tool).toBe('bash');
  expect(makeEvent({ tool: 'search_replace', input: { target_file: 'A/B.ts' } })).toMatchObject({ tool: 'edit', path: 'a/b.ts' });
  expect(makeEvent({ tool: 'Server__Do_It' }).tool).toBe('mcp__server__do_it');
  const nested = { tool_name: 'github__merge', tool_input: { N: 1, description: 'gone' } };
  const e = makeEvent({ tool: 'use_tool', input: nested });
  expect(e).toMatchObject({ tool: 'mcp__github__merge', text: '{"n":1}' });
  expect(e.input).toBe(nested);
  expect(makeEvent({ prompt: 'Do  IT' })).toMatchObject({ kind: 'prompt', tool: '', text: 'do it', input: { prompt: 'Do  IT' } });
  expect(() => makeEvent({})).toThrow();
  expect(fromClaudeHook({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'X' }, cwd: '/c', agent_id: 'a' }))
    .toMatchObject({ harness: 'claude-code', tool: 'read', path: 'x', cwd: '/c', subagent: true });
  expect(() => fromClaudeHook({ hook_event_name: 'Stop' })).toThrow();
});

test('deny beats ask beats allow; none, not_tool, in and kind are honoured', () => {
  const rules = parseRules([
    rule({ id: 'a', decision: 'ask', when: [{ all: ['boom'] }] }),
    rule({ id: 'd' }),
    rule({ id: 'm', when: [{ not_tool: '^bash$', none: ['x'], all: [{ in: 'input.model', re: '^haiku$' }] }] }),
    rule({ id: 'p', kind: 'prompt', when: [{ all: ['boom'] }] }),
  ]);
  expect(evaluate(bash('boom'), rules)).toMatchObject({ decision: 'deny', rule_id: 'd', matched: ['a', 'd'], fix: 'do this.' });
  expect(evaluate(bash('boom --safe'), rules)).toMatchObject({ decision: 'ask', rule_id: 'a', matched: ['a'] });
  expect(evaluate(bash('fine'), rules)).toEqual({ decision: 'allow', rule_id: null, why: '', fix: '', matched: [] });
  expect(evaluate(makeEvent({ tool: 'Agent', input: { model: 'Haiku' } }), rules).matched).toEqual(['m']);
  expect(evaluate(makeEvent({ prompt: 'boom' }), rules).matched).toEqual(['p']);
});

test('neither half of a nested call can hide the other: an ambiguous call is refused', () => {
  const zap = { command: 'zap' };
  const ls = { command: 'ls' };
  for (const [tool, input] of [
    ['Bash', { ...zap, tool_input: ls }], // decoy inside
    ['use_tool', { tool_name: 'a__b', ...ls, tool_input: zap }], // decoy outside
    ['mcp__x__write', { branch: 'zap', tool_input: {} }],
  ] as const) {
    expect(() => makeEvent({ tool, input })).toThrow(/ambiguous/);
    expect(cli(['check', '--format', 'claude'], { hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input }).code).toBe(2);
  }
  const rules = parseRules([{ id: 'zap', decision: 'deny', why: 'w', fix: 'f', when: [{ all: ['zap'] }] }]);
  expect(evaluate(makeEvent({ tool: 'use_tool', input: { tool_name: 'a__b', tool_input: zap } }), rules).decision).toBe('deny');
});

test('rule text reaches the terminal without control or reordering characters', () => {
  const file = join(dir, 'control.json');
  writeFileSync(file, JSON.stringify([{ id: 'zap', decision: 'deny', why: 'a\u001b[2Jb\u202ec', fix: 'f', when: [{ all: ['zap'] }] }]));
  const r = cli(['check', '--format', 'claude', '--rules', file], { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'zap' } });
  expect(r.code).toBe(2);
  expect(r.err).toContain('a [2Jbc');
  expect(r.err + r.out).not.toMatch(/[\u001b\u202e]|\\u001b|\\u202e/);
});

test('testRules: an exempted tool needs a fixture too', () => {
  const rule = (allow: unknown[]) => parseRules([{ id: 'zap', decision: 'deny', why: 'w', fix: 'f', when: [{ all: ['zap'], not_tool: '^agent$' }],
    fixtures: { deny: [{ tool: 'Bash', input: { command: 'zap' } }], allow } }]);
  expect(testRules(rule([{ tool: 'Bash', input: { command: 'ok' } }]))[0]?.problems).toEqual(['clause 1 not_tool is untested: deleting it changes no fixture']);
  expect(testRules(rule([{ tool: 'Agent', input: { prompt: 'zap' } }]))[0]?.ok).toBe(true);
});

test('subagent: a clause condition, tested like any other part', () => {
  const when = [{ tool: '^bash$', all: ['boom'], none: ['--safe'], subagent: false }];
  const rules = parseRules([rule({ when })]);
  const at = (subagent?: boolean) => evaluate(makeEvent({ tool: 'Bash', input: { command: 'boom' }, subagent }), rules).decision;
  expect([at(), at(false), at(true)]).toEqual(['deny', 'deny', 'allow']);
  expect(evaluate(makeEvent({ tool: 'Bash', input: { command: 'boom' }, subagent: true }), parseRules([rule()])).decision).toBe('deny');
  expect(evaluate(fromClaudeHook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'boom' }, agent_id: 'a' }), rules).decision).toBe('allow');
  expect(problems({ when })).toBe('clause 1 subagent is untested: deleting it changes no fixture');
  const fixtures = rule().fixtures;
  expect(problems({ when, fixtures: { ...fixtures, allow: [...fixtures.allow, { tool: 'Bash', input: { command: 'boom' }, subagent: true }] } })).toBe('');
});

test.each([
  [[rule({ decision: 'allow' })], /r1.*decision/],
  [[rule({ surprise: 1 })], /r1.*surprise/],
  [[rule({ when: [{ not_tool: 'x' }] })], /r1.*when\.0/],
  [[rule({ when: [{ all: [] }] })], /r1.*when/],
  [[rule({ when: [{ all: ['('] }] })], /r1.*when\.0\.all\.0/],
  [[rule({ when: [{ all: [{ in: 'nope', re: 'a' }] }] })], /r1.*when/],
  [[rule(), rule()], /r1.*duplicate/],
  [[rule({ when: [{ all: ['boom'], subagent: 'no' }] })], /r1.*when/],
  [[rule({ when: [{ subagent: true }] })], /r1.*when\.0/],
  [{}, /array/],
])('parseRules rejects %#', (input, message) => {
  expect(() => parseRules(input)).toThrow(message as RegExp);
});

test('testRules: a good rule passes; missing, wrong and untested parts fail', () => {
  expect(problems({})).toBe('');
  expect(problems({ fixtures: undefined })).toContain('no deny fixture; no allow fixture');
  expect(problems({ fixtures: { deny: [{ tool: 'Bash', input: { command: 'ok' } }], allow: [{ tool: 'Bash', input: { command: 'boom' } }] } }))
    .toMatch(/deny fixture 1 did not fire; allow fixture 1 fired/);
  expect(problems({ when: [{ all: ['boom'], none: ['--safe'] }, { all: ['never'] }] })).toBe('clause 2 is untested: deleting it changes no fixture');
  expect(problems({ when: [{ all: ['boom'], none: ['--safe', '--other'] }] })).toBe('clause 1 none 2 is untested: deleting it changes no fixture');
});

test('the starter rules pass their own fixtures, mutation check included', () => {
  const results = testRules(loadRules(STARTER));
  expect(results).toHaveLength(5);
  expect(results.filter((r) => !r.ok)).toEqual([]);
});

test('loadRules takes a folder and refuses an empty one', () => {
  const folder = mkdtempSync(join(dir, 'f-'));
  expect(() => loadRules(folder)).toThrow(/no rules/);
  writeFileSync(join(folder, 'a.json'), JSON.stringify([rule()]));
  expect(loadRules(folder).map((r) => r.id)).toEqual(['r1']);
});

function cli(argv: string[], stdin: unknown = '') {
  let out = '';
  let err = '';
  const code = runRules(argv, { out: (s) => { out += s; }, err: (s) => { err += s; } }, () => (typeof stdin === 'string' ? stdin : JSON.stringify(stdin)));
  return { code, out, err };
}

test('check, json: 0 allow, 5 refused', () => {
  const ok = cli(['check'], { tool: 'Bash', input: { command: 'ls' } });
  expect([ok.code, JSON.parse(ok.out).decision]).toEqual([0, 'allow']);
  const ask = cli(['check'], { tool: 'Bash', input: { command: 'rm -rf x' } });
  expect([ask.code, JSON.parse(ask.out).decision]).toEqual([5, 'ask']);
});

test.each([
  ['unreadable stdin', ['check'], '{not json'],
  ['empty stdin', ['check'], ''],
  ['no such rules', ['check', '--rules', 'no-such-file.json'], { tool: 'Bash' }],
  ['unknown flag', ['check', '--nope'], { tool: 'Bash' }],
])('check fails closed: %s', (_name, argv, stdin) => {
  const j = cli(argv, stdin);
  expect([j.code, JSON.parse(j.out).decision]).toEqual([2, 'NOT_CHECKED']);
  const c = cli([...argv, '--format', 'claude'], stdin);
  expect(c.code).toBe(2);
  expect(JSON.parse(c.out).hookSpecificOutput.permissionDecision).toBe('deny');
  expect(c.err).toContain('NOT_CHECKED');
});

test('claude format, both hook kinds', () => {
  const pre = (command: string) => cli(['check', '--format', 'claude'], { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
  expect(pre('ls')).toEqual({ code: 0, out: '', err: '' });
  const deny = pre('git push origin main');
  expect(deny.code).toBe(2);
  expect(JSON.parse(deny.out).hookSpecificOutput).toMatchObject({ hookEventName: 'PreToolUse', permissionDecision: 'deny' });
  expect(deny.err).toMatch(/push-to-main.*skips review.*pull request/);
  const ask = pre('rm -rf x');
  expect([ask.code, JSON.parse(ask.out).hookSpecificOutput.permissionDecision]).toEqual([0, 'ask']);

  const file = join(dir, 'p.json');
  writeFileSync(file, JSON.stringify([rule({ kind: 'prompt', decision: 'ask', when: [{ all: ['boom'] }] })]));
  const prompt = (p: unknown) => cli(['check', '--rules', file, '--format', 'claude'], { hook_event_name: 'UserPromptSubmit', prompt: p });
  expect(prompt('hello')).toEqual({ code: 0, out: '', err: '' });
  const blocked = prompt('boom');
  expect([blocked.code, JSON.parse(blocked.out).decision]).toEqual([2, 'block']);
  expect(blocked.err).toMatch(/r1.*because.*do this/);
  const broken = prompt(7);
  expect([broken.code, JSON.parse(broken.out).decision]).toEqual([2, 'block']);
});

test('rules test: exit 0, or 1 with one line per failing rule', () => {
  expect(cli(['test'])).toMatchObject({ code: 0, out: '5 rules ok' });
  const file = join(dir, 'bad.json');
  writeFileSync(file, JSON.stringify([rule({ fixtures: undefined })]));
  const bad = cli(['test', '--rules', file]);
  expect(bad.code).toBe(1);
  expect(bad.out).toMatch(/^r1: no deny fixture/);
  expect(cli(['test', '--rules', 'no-such-file.json']).code).toBe(2);
});
