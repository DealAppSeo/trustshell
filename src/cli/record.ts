/**
 * `trustshell record <sub>`: a local, time-stamped store of goals, rules, observations and outcomes, so a
 * team can see which rules are only prose, which fired, and what worked over time. Local sqlite only
 * (node:sqlite, Node >= 22.13), no network, no account.
 * Exit: 0 done, 2 usage / invalid input / refused (a secret-shaped field is refused), 3 runtime error.
 */
import { createRequire } from 'node:module';
import { chmodSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { trustshellHome } from '../lib/guardrails';
import { containsSecret } from '../memory/redact';

type IO = { out: (s: string) => void; err: (s: string) => void };
type Row = Record<string, unknown>;
interface Db {
  exec(sql: string): void;
  prepare(sql: string): { run(...a: unknown[]): { lastInsertRowid: number | bigint }; get(...a: unknown[]): Row | undefined; all(...a: unknown[]): Row[] };
  close(): void;
}

const SCHEMA_VERSION = 1;
const KINDS = ['MUST', 'NEVER', 'SHOULD', 'PREFERENCE'] as const;
const ENFORCEMENTS = ['none', 'proposed', 'hook', 'cli', 'test', 'ci', 'db', 'permission', 'schema', 'skill', 'reviewer', 'workflow'] as const;
const OBS_KINDS = ['failure', 'near_miss', 'decision', 'deferral', 'walk_back', 'measurement', 'denial'] as const;
const UNENFORCED = ['none', 'proposed'];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS goals(id TEXT PRIMARY KEY, text TEXT NOT NULL, owner TEXT, success_metric TEXT,
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, retired_at TEXT);
CREATE TABLE IF NOT EXISTS rules(id TEXT PRIMARY KEY, text TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('MUST','NEVER','SHOULD','PREFERENCE')),
  enforcement TEXT NOT NULL CHECK (enforcement IN ('none','proposed','hook','cli','test','ci','db','permission','schema','skill','reviewer','workflow')),
  enforcer_ref TEXT, target TEXT, target_detail TEXT, source TEXT, goal_id TEXT,
  created_at TEXT NOT NULL, promoted_at TEXT, retired_at TEXT);
CREATE TABLE IF NOT EXISTS observations(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, source TEXT, harness TEXT, agent TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('failure','near_miss','decision','deferral','walk_back','measurement','denial')),
  rule_id TEXT, goal_id TEXT, text TEXT NOT NULL, evidence_ref TEXT, verified TEXT CHECK (verified IN ('V','R')));
CREATE TABLE IF NOT EXISTS outcomes(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, metric TEXT NOT NULL, value REAL NOT NULL,
  ruler TEXT NOT NULL, goal_id TEXT);
CREATE INDEX IF NOT EXISTS obs_ts ON observations(ts);
`;

class Usage extends Error {}

const str = z.string().trim().min(1).max(4000);
const opt = str.optional();
const Goal = z.object({ id: str, text: str, owner: opt, success_metric: opt });
const Rule = z.object({
  id: str, text: str, kind: z.enum(KINDS), enforcement: z.enum(ENFORCEMENTS),
  enforcer_ref: opt, target: opt, target_detail: opt, source: opt, goal_id: opt,
});
const Obs = z.object({
  ts: z.string().datetime({ offset: true }).optional(), kind: z.enum(OBS_KINDS), text: str,
  rule_id: opt, goal_id: opt, evidence_ref: opt, verified: z.enum(['V', 'R']).optional(), harness: opt, agent: opt, source: opt,
});
const Outcome = z.object({ metric: str, value: z.number().finite(), ruler: str, goal_id: opt });

/** Validate with zod, then refuse any secret-shaped text. Throws Usage naming the field, never the value. */
function check<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new Usage(`invalid ${i?.path.join('.') || 'input'}: ${i?.message ?? 'bad value'}`);
  }
  for (const [k, v] of Object.entries(r.data as Row)) {
    if (typeof v === 'string' && containsSecret(v)) throw new Usage(`refused: field "${k}" looks like a secret; nothing was written`);
  }
  return r.data;
}

const now = (): string => new Date().toISOString();

function openDb(path: string): Db {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  // node:sqlite prints an ExperimentalWarning on first load on some Node 22 builds; drop only that one.
  const emit = process.emitWarning;
  process.emitWarning = ((w: string | Error, ...rest: unknown[]) => {
    const name = typeof w === 'string' ? (rest[0] as string | undefined) : w.name;
    if (name === 'ExperimentalWarning') return;
    return (emit as (...a: unknown[]) => void).call(process, w, ...rest);
  }) as typeof process.emitWarning;
  let mod: { DatabaseSync: new (p: string) => Db };
  try {
    mod = createRequire(__filename)('node:sqlite');
  } catch {
    throw new Error('NOT_CHECKED node:sqlite is not in this Node; record needs Node 22.13 or newer');
  } finally {
    process.emitWarning = emit;
  }
  const db = new mod.DatabaseSync(path);
  try { chmodSync(path, 0o600); } catch { /* best effort, e.g. Windows */ }
  db.exec(SCHEMA);
  const v = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
  if (v > SCHEMA_VERSION) throw new Error(`${path} has schema version ${v}, newer than this trustshell (${SCHEMA_VERSION})`);
  if (v < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  return db;
}

function parse(argv: string[]): { pos: string[]; o: Record<string, string>; json: boolean } {
  const pos: string[] = [];
  const o: Record<string, string> = {};
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    if (a === '--json') json = true;
    else if (a.startsWith('--')) {
      const v = argv[i + 1];
      if (v === undefined) throw new Usage(`${a} requires a value`);
      o[a.slice(2).replace(/-/g, '_')] = v;
      i += 1;
    } else pos.push(a);
  }
  return { pos, o, json };
}

function upsertRule(db: Db, r: z.infer<typeof Rule>): 'inserted' | 'updated' {
  const old = db.prepare('SELECT enforcement, promoted_at FROM rules WHERE id = ?').get(r.id);
  const e = (r.enforcement);
  if (!old) {
    db.prepare('INSERT INTO rules(id,text,kind,enforcement,enforcer_ref,target,target_detail,source,goal_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(r.id, r.text, r.kind, e, r.enforcer_ref ?? null, r.target ?? null, r.target_detail ?? null, r.source ?? null, r.goal_id ?? null, now());
    return 'inserted';
  }
  const promoted = UNENFORCED.includes(String(old.enforcement)) && !UNENFORCED.includes(e) && !old.promoted_at ? now() : (old.promoted_at ?? null);
  db.prepare('UPDATE rules SET text=?,kind=?,enforcement=?,enforcer_ref=?,target=?,target_detail=?,source=?,goal_id=?,promoted_at=? WHERE id=?')
    .run(r.text, r.kind, e, r.enforcer_ref ?? null, r.target ?? null, r.target_detail ?? null, r.source ?? null, r.goal_id ?? null, promoted, r.id);
  return 'updated';
}

function insertObs(db: Db, x: z.infer<typeof Obs>): number {
  const res = db.prepare('INSERT INTO observations(ts,source,harness,agent,kind,rule_id,goal_id,text,evidence_ref,verified) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(x.ts ? new Date(x.ts).toISOString() : now(), x.source ?? null, x.harness ?? null, x.agent ?? null, x.kind, x.rule_id ?? null, x.goal_id ?? null, x.text, x.evidence_ref ?? null, x.verified ?? null);
  return Number(res.lastInsertRowid);
}

/** Read a jsonl file and apply `fn` to each non-blank line inside one transaction; count and list rejects. */
function importLines(db: Db, file: string, fn: (obj: Row) => 'inserted' | 'updated'): { inserted: number; updated: number; rejected: { line: number; reason: string }[] } {
  let raw: string;
  try { raw = readFileSync(file, 'utf8'); } catch { throw new Usage(`cannot read ${file}`); }
  const res = { inserted: 0, updated: 0, rejected: [] as { line: number; reason: string }[] };
  db.exec('BEGIN');
  try {
    raw.split(/\r?\n/).forEach((ln, i) => {
      if (!ln.trim()) return;
      try {
        const obj = JSON.parse(ln) as unknown;
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Usage('not a JSON object');
        res[fn(obj as Row)] += 1;
      } catch (e) {
        res.rejected.push({ line: i + 1, reason: e instanceof SyntaxError ? 'not valid JSON' : (e as Error).message });
      }
    });
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return res;
}

const importCounts = (r: ReturnType<typeof importLines>): string =>
  `inserted ${r.inserted}, updated ${r.updated}, rejected ${r.rejected.length}` + r.rejected.map((x) => `\n  line ${x.line}: ${x.reason}`).join('');

function mapImportedRule(o: Row): z.infer<typeof Rule> {
  const enforced = typeof o.enforced_now === 'string' ? o.enforced_now.trim() : 'none';
  const prefix = (enforced.split(':')[0] ?? '').trim() || 'none';
  const ref = typeof o.enforcer_ref === 'string' && o.enforcer_ref.trim() ? o.enforcer_ref : enforced.includes(':') ? enforced : undefined;
  const s = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
  return check(Rule, { id: o.id, text: o.rule ?? o.text, kind: o.kind, enforcement: prefix, enforcer_ref: ref, target: s(o.target), target_detail: s(o.target_detail), source: s(o.source), goal_id: s(o.goal_id) });
}

function report(db: Db, days: number): Row {
  const cutoff = new Date(Date.now() - days * 86400_000).toISOString();
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
  const un = "kind IN ('MUST','NEVER') AND enforcement IN ('none','proposed') AND retired_at IS NULL";
  return {
    days,
    unenforced_older_than_days: db.prepare(`SELECT id, text FROM rules WHERE ${un} AND created_at <= ? ORDER BY id`).all(cutoff),
    unenforced_total: Number(db.prepare(`SELECT count(*) n FROM rules WHERE ${un}`).get()?.n ?? 0),
    rules_by_enforcement: db.prepare('SELECT enforcement, count(*) n FROM rules WHERE retired_at IS NULL GROUP BY enforcement ORDER BY n DESC, enforcement').all(),
    observations_7d_by_kind: db.prepare('SELECT kind, count(*) n FROM observations WHERE ts >= ? GROUP BY kind ORDER BY n DESC, kind').all(weekAgo),
    top_rules_7d: db.prepare('SELECT rule_id, count(*) n FROM observations WHERE ts >= ? AND rule_id IS NOT NULL GROUP BY rule_id ORDER BY n DESC, rule_id LIMIT 5').all(weekAgo),
    latest_outcomes: db.prepare('SELECT metric, value, ruler, ts FROM outcomes WHERE id IN (SELECT max(id) FROM outcomes GROUP BY metric) ORDER BY metric').all(),
  };
}

function reportText(r: Row): string {
  const L: string[] = [];
  const old = r.unenforced_older_than_days as Row[];
  L.push(`MUST/NEVER rules with no enforcement (none/proposed), older than ${r.days} days: ${old.length} (${r.unenforced_total} regardless of age)`);
  for (const x of old) L.push(`  ${x.id}  ${x.text}`);
  L.push('Rules by enforcement:');
  for (const x of r.rules_by_enforcement as Row[]) L.push(`  ${x.enforcement}: ${x.n}`);
  L.push('Observations, last 7 days:');
  for (const x of r.observations_7d_by_kind as Row[]) L.push(`  ${x.kind}: ${x.n}`);
  L.push('Top rules in those observations:');
  for (const x of r.top_rules_7d as Row[]) L.push(`  ${x.rule_id}: ${x.n}`);
  L.push('Latest outcomes:');
  for (const x of r.latest_outcomes as Row[]) L.push(`  ${x.metric} = ${x.value}  (ruler: ${x.ruler}, ${x.ts})`);
  return L.join('\n');
}

export const RECORD_USAGE = `trustshell record <sub> [--db <path>] [--json]
  init | goal add | rule add|set|retire|import | note | import-observations | outcome add | report`;

export function runRecord(argv: string[], io: IO, env: NodeJS.ProcessEnv = process.env): number {
  let db: Db | undefined;
  try {
    const { pos, o, json } = parse(argv);
    const [a, b] = pos;
    if (!a) throw new Usage(RECORD_USAGE);
    const need = (k: string): string => { const v = o[k]; if (v === undefined) throw new Usage(`--${k.replace(/_/g, '-')} is required`); return v; };
    const emit = (data: Row, text: string): number => { io.out(json ? JSON.stringify(data) : text); return 0; };
    // Decide the sub-command before opening the db, so a usage error creates no file.
    const sub = a === 'goal' || a === 'rule' || a === 'outcome' ? `${a} ${b ?? ''}` : a;
    const known = ['init', 'goal add', 'rule add', 'rule set', 'rule retire', 'rule import', 'note', 'import-observations', 'outcome add', 'report'];
    if (!known.includes(sub)) throw new Usage(`unknown record command "${sub.trim()}"\n${RECORD_USAGE}`);
    const file = a === 'rule' && b === 'import' || a === 'import-observations' ? pos[a === 'rule' ? 2 : 1] : undefined;
    if ((sub === 'rule import' || sub === 'import-observations') && !file) throw new Usage(`${sub} needs a .jsonl file`);
    const days = o.days === undefined ? 14 : Number(o.days);
    if (!Number.isFinite(days) || days < 0) throw new Usage('--days must be a number >= 0');

    const path = o.db ?? join(trustshellHome(env), 'record.db');
    db = openDb(path);
    const d = db;
    switch (sub) {
      case 'init':
        return emit({ ok: true, db: path, schema_version: SCHEMA_VERSION }, `record store ready: ${path} (schema ${SCHEMA_VERSION})`);
      case 'goal add': {
        const g = check(Goal, { id: o.id ?? `G-${Date.now().toString(36)}`, text: o.text, owner: o.owner, success_metric: o.metric });
        d.prepare('INSERT INTO goals(id,text,owner,success_metric,created_at) VALUES (?,?,?,?,?)').run(g.id, g.text, g.owner ?? null, g.success_metric ?? null, now());
        return emit({ ok: true, id: g.id }, `goal ${g.id} added`);
      }
      case 'rule add': {
        const r = check(Rule, { id: o.id, text: o.text, kind: o.kind, enforcement: o.enforcement, enforcer_ref: o.enforcer_ref, target: o.target, target_detail: o.target_detail, source: o.source, goal_id: o.goal });
        if (d.prepare('SELECT 1 FROM rules WHERE id = ?').get(r.id)) throw new Usage(`rule ${r.id} already exists (use rule set or rule import)`);
        upsertRule(d, r);
        return emit({ ok: true, id: r.id }, `rule ${r.id} added`);
      }
      case 'rule set': {
        const id = need('id');
        const old = d.prepare('SELECT * FROM rules WHERE id = ?').get(id);
        if (!old) throw new Usage(`no rule ${id}`);
        const r = check(Rule, { ...old, enforcement: o.enforcement, enforcer_ref: o.enforcer_ref ?? old.enforcer_ref ?? undefined,
          target: old.target ?? undefined, target_detail: old.target_detail ?? undefined, source: old.source ?? undefined, goal_id: old.goal_id ?? undefined });
        upsertRule(d, r);
        const now2 = d.prepare('SELECT promoted_at FROM rules WHERE id = ?').get(id);
        return emit({ ok: true, id, enforcement: r.enforcement, promoted_at: now2?.promoted_at ?? null }, `rule ${id} now ${r.enforcement}`);
      }
      case 'rule retire': {
        const id = need('id');
        const res = d.prepare('UPDATE rules SET retired_at = ? WHERE id = ? AND retired_at IS NULL').run(now(), id) as { changes?: number };
        if (!res.changes) throw new Usage(`no active rule ${id}`);
        return emit({ ok: true, id }, `rule ${id} retired`);
      }
      case 'rule import': {
        const r = importLines(d, file as string, (obj) => upsertRule(d, mapImportedRule(obj)));
        return emit({ ok: true, ...r }, importCounts(r));
      }
      case 'note': {
        const x = check(Obs, { kind: o.kind, text: o.text, rule_id: o.rule, goal_id: o.goal, evidence_ref: o.evidence, verified: o.verified, harness: o.harness, agent: o.agent, source: o.source });
        const id = insertObs(d, x);
        return emit({ ok: true, id }, `observation ${id} recorded`);
      }
      case 'import-observations': {
        const r = importLines(d, file as string, (obj) => { insertObs(d, check(Obs, obj)); return 'inserted'; });
        return emit({ ok: true, ...r }, importCounts(r));
      }
      case 'outcome add': {
        const x = check(Outcome, { metric: o.metric, value: o.value === undefined ? undefined : Number(o.value), ruler: o.ruler, goal_id: o.goal });
        d.prepare('INSERT INTO outcomes(ts,metric,value,ruler,goal_id) VALUES (?,?,?,?,?)').run(now(), x.metric, x.value, x.ruler, x.goal_id ?? null);
        return emit({ ok: true }, `outcome ${x.metric} = ${x.value} recorded (ruler: ${x.ruler})`);
      }
      default: {
        const r = report(d, days);
        return emit(r, reportText(r));
      }
    }
  } catch (e) {
    if (e instanceof Usage) { io.err(e.message); return 2; }
    io.err(`record: ${(e as Error).message}`);
    return 3;
  } finally {
    db?.close();
  }
}
