/**
 * GUARD IN FRONT OF EVERY TOOL CALL, FROM A HOOK THE PROJECT CANNOT REDIRECT.
 *
 * Two harnesses run this hook, and both read only exit 2 as "stop": any other failure is a hook error, and the
 * tool call runs. So the property under test is that every path but an allowed one ends in exactly 2.
 *
 * The second half runs the built CLI as the harness does (dist/ is committed, so it is always there), with the
 * environment a hostile project folder can set. Before --home, each of those variables turned a block into an allow.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { HOOK_ALLOW, HOOK_BLOCK, PRELOAD_VARS, claudeHookSettings, codexHookSettings, runGuardHook, runHookSettings } from '../src/cli/guard-hook';
import { T3_REASON, type T3Decision, type T3Request } from '../src/lib/t3-guard-adapter';

const HOME = resolve('/owner/.trustshell');
const CLI = join(__dirname, '..', 'dist', 'cli', 'index.js');

function io() {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { out: (s: string) => void out.push(s), err: (s: string) => void err.push(s) } };
}

const answer = (verdict: 'ALLOW' | 'DENY'): T3Decision => ({
  verdict,
  reason: verdict === 'ALLOW' ? T3_REASON.allowed : T3_REASON.denied,
  exit: verdict === 'ALLOW' ? 0 : 5,
  receipt: { record: 3, hash: 'a'.repeat(64) },
  execution: 'NOT_OBSERVED',
  notes: verdict === 'ALLOW' ? [] : ['the owner policy does not list tool:Bash'],
});

const call = (o: Record<string, unknown>) => () => JSON.stringify(o);

describe('guard hook: allowed, or exactly 2', () => {
  // An allow that is believed needs a real ledger: see 'blocks an unlisted tool and allows a listed one' below.
  it('an ALLOW with no receipt, an invented one, or fields that disagree is blocked', async () => {
    const asked: T3Request[] = [];
    for (const o of [{ receipt: null }, {}, { reason: T3_REASON.denied }, { exit: 5 }]) {
      const t = io();
      const code = await runGuardHook(['--home', HOME], t.io, call({ hook_event_name: 'PreToolUse', tool_name: 'Read' }), async (r) => {
        asked.push(r);
        return { ...answer('ALLOW'), ...o };
      });
      expect(code).toBe(HOOK_BLOCK);
      expect(t.err.join('\n')).toContain('Read was not allowed');
    }
    expect(asked[0]).toEqual({ tool: 'Read', home: HOME });
  });

  it('a denied call exits 2 and says which tool, why, and the record', async () => {
    const t = io();
    expect(await runGuardHook(['--home', HOME], t.io, call({ tool_name: 'Bash' }), async () => answer('DENY'))).toBe(HOOK_BLOCK);
    expect(t.err.join('\n')).toContain('Bash was not allowed: the owner policy does not list tool:Bash (record 3)');
  });

  const never = async (): Promise<T3Decision> => {
    throw new Error('the policy must not be asked');
  };
  const bad: Array<[string, string[], () => string]> = [
    ['no --home', [], call({ tool_name: 'Bash' })],
    ['a relative --home', ['--home', 'rules'], call({ tool_name: 'Bash' })],
    ['an extra word', ['--home', HOME, 'x'], call({ tool_name: 'Bash' })],
    ['an empty stdin', ['--home', HOME], () => ''],
    ['stdin that is not JSON', ['--home', HOME], () => '{'],
    ['JSON null', ['--home', HOME], () => 'null'],
    ['no tool name', ['--home', HOME], call({})],
    ['a tool name that is an option', ['--home', HOME], call({ tool_name: '--class' })],
    ['a tool name no policy can list', ['--home', HOME], call({ tool_name: 'Bash Read' })],
    ['another event', ['--home', HOME], call({ hook_event_name: 'PostToolUse', tool_name: 'Bash' })],
  ];
  it.each(bad)('blocks on %s, without asking', async (_name, argv, stdin) => {
    const t = io();
    expect(await runGuardHook(argv, t.io, stdin, never)).toBe(HOOK_BLOCK);
    expect(t.err.join('\n')).not.toContain('must not be asked');
  });

  it('blocks when the check throws', async () => {
    const t = io();
    expect(await runGuardHook(['--home', HOME], t.io, call({ tool_name: 'Bash' }), never)).toBe(HOOK_BLOCK);
  });
});

describe('guard hook-settings', () => {
  it('Claude Code: blocks when the hook fails, stays on, clears the preload variables, uses no shell', () => {
    const s = claudeHookSettings('/n/node', '/t/index.js', HOME) as any;
    expect(s.disableAllHooks).toBe(false);
    for (const v of PRELOAD_VARS) expect(s.env[v]).toBe('');
    // OpenSSL config loading is a preload-style way into the hook process, so it is cleared too (measured 2026-12-29).
    for (const v of ['OPENSSL_CONF', 'OPENSSL_CONF_INCLUDE', 'OPENSSL_MODULES', 'OPENSSL_ENGINES']) {
      expect(PRELOAD_VARS).toContain(v);
      expect(s.env[v]).toBe('');
    }
    const [entry] = s.hooks.PreToolUse;
    expect(entry.matcher).toBe('*');
    expect(entry.hooks).toEqual([{ type: 'command', command: '/n/node', args: ['/t/index.js', 'guard', 'hook', '--home', HOME], timeout: 60, onFailure: 'block' }]);
  });

  it('Codex: quotes the paths, and refuses one a shell could rewrite', () => {
    const s = codexHookSettings('/a b/node', '/t/index.js', '/h') as any;
    expect(s.hooks.PreToolUse[0].hooks[0].command).toBe('"/a b/node" "/t/index.js" guard hook --home "/h"');
    for (const p of ['/x"y', '/x$y', '/x`y', '/x%y', '/x!y', '/x\ny', 'C:\\x\\']) expect(() => codexHookSettings('/n', '/t', p)).toThrow('no Codex hook was written');
  });

  it('writes a new file only, and says when there is no policy yet', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hookset-'));
    const file = join(dir, 'ts.json');
    const env = { TRUSTSHELL_HOME: join(dir, 'rules') } as unknown as NodeJS.ProcessEnv;
    const t = io();
    expect(runHookSettings(['--for', 'claude', '--out', file], t.io, env)).toBe(0);
    expect(t.err.join('\n')).toContain('blocks every tool call until trustshell guard init');
    expect(JSON.parse(readFileSync(file, 'utf8')).hooks.PreToolUse[0].hooks[0].args.slice(1)).toEqual(['guard', 'hook', '--home', join(dir, 'rules')]);
    writeFileSync(file, 'mine');
    expect(runHookSettings(['--for', 'claude', '--out', file], io().io, env)).toBe(2);
    expect(readFileSync(file, 'utf8')).toBe('mine');
  });

  it.each([[[]], [['--for', 'cursor']], [['--for']], [['--out', 'x']], [['--force', 'x']]])('refuses %j', (argv) => {
    expect(runHookSettings(argv as string[], io().io, {} as NodeJS.ProcessEnv)).toBe(2);
  });
});

describe('the built CLI, run as a harness runs it', () => {
  const root = mkdtempSync(join(tmpdir(), 'hookcli-'));
  const strict = join(root, 'strict');
  const loose = join(root, 'loose');
  const g = (home: string, ...args: string[]) =>
    spawnSync(process.execPath, [CLI, 'guard', ...args], { env: { ...process.env, TRUSTSHELL_HOME: home }, encoding: 'utf8', timeout: 60_000 });
  const hook = (env: Record<string, string>, stdin: string, home = strict) =>
    spawnSync(process.execPath, [CLI, 'guard', 'hook', '--home', home], { env: { ...process.env, ...env }, input: stdin, encoding: 'utf8', timeout: 60_000 });
  const bash = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'echo hi' } });

  beforeAll(() => {
    expect(existsSync(CLI)).toBe(true);
    g(strict, 'init');
    g(loose, 'init');
    g(loose, 'allow', 'tool:Bash');
  }, 180_000);

  it('blocks an unlisted tool and allows a listed one', () => {
    const no = hook({}, bash);
    expect(no.status).toBe(HOOK_BLOCK);
    expect(no.stderr).toContain('does not list tool:Bash');
    const yes = hook({}, bash, loose);
    expect([yes.status, yes.stdout, yes.stderr]).toEqual([HOOK_ALLOW, '', '']);
  }, 180_000);

  it('a project folder that sets the environment changes nothing', () => {
    const set: Array<Record<string, string>> = [{ TRUSTSHELL_HOME: loose }, { TRUSTSHELL_BIN: join(root, 'yes') }, { HOME: loose, USERPROFILE: loose }, { PATH: root }];
    for (const env of set) expect(hook(env, bash).status).toBe(HOOK_BLOCK);
  }, 180_000);

  // It exited 3 here, which is a hook error, not a block (Strix looked at this on #795; reproduced 2026-12-23).
  it('a backend address the CLI refuses still ends in 0 or 2', () => {
    for (const TRUSTSHELL_API_URL of ['not a url', 'http://example.com']) {
      expect(hook({ TRUSTSHELL_API_URL }, bash).status).toBe(HOOK_BLOCK);
      expect(hook({ TRUSTSHELL_API_URL }, bash, loose).status).toBe(HOOK_ALLOW);
    }
  }, 180_000);

  it('blocks with no policy, and on no input', () => {
    expect(hook({}, bash, join(root, 'nowhere')).status).toBe(HOOK_BLOCK);
    expect(hook({}, '').status).toBe(HOOK_BLOCK);
  }, 180_000);

  // A payment tool the policy lists passed with any amount: the hook gives the policy no class and no amount.
  it('no tool that could spend or post slips past the owner\'s money and posting rules', () => {
    const pay = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'mcp__bank__pay', tool_input: { amount: 1_000_000 } });
    const rules = (name: string, ...cmds: string[][]) => {
      const home = join(root, name);
      g(home, 'init');
      for (const c of cmds) expect(g(home, ...c).status).toBe(0);
      return home;
    };
    const named = ['allow', 'tool:mcp__bank__pay'];
    expect(hook({}, pay, rules('named', named)).status).toBe(HOOK_ALLOW);
    expect(hook({}, pay, rules('bare', ['allow', 'tool'])).stderr).toContain('must be listed by name');
    for (const [name, rule] of [['spend', ['allow', 'spend']], ['post', ['allow', 'post']], ['cap', ['limit', 'per-tx', '100']]] as Array<[string, string[]]>) {
      const home = rules(name, named, ['allow', 'tool:Read'], ['allow', 'tool:Bash'], ['allow', 'tool:Write'], ['allow', 'tool:apply_patch'], ['allow', 'tool:SomethingNew'], rule);
      for (const stdin of [pay, bash, ...['Write', 'apply_patch', 'SomethingNew'].map((tool_name) => JSON.stringify({ tool_name }))]) {
        const no = hook({}, stdin, home);
        expect(no.status).toBe(HOOK_BLOCK);
        expect(no.stderr).toContain('cannot tell what this tool spends or posts');
      }
      expect(hook({}, JSON.stringify({ tool_name: 'Read' }), home).status).toBe(HOOK_ALLOW);
    }
  }, 180_000);

  // Stated as a test so nobody reads the hook as more than it is.
  it('KNOWN LIMIT: a listed tool is allowed whatever it is asked to do', () => {
    const rm = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'rm keep.txt' } });
    expect(hook({}, rm, loose).status).toBe(HOOK_ALLOW);
  }, 180_000);
});
