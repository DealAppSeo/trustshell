// Local shadow only. The spool belongs to the manager. Workers see text,
// never file paths or tools. An abandoned claim requires human inspection.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { check, digest } from './pai-check.mjs';

const instructions = new Map([
  ['count-lines', 'Return only the number of nonblank lines.'],
  ['unique-lines', 'Trim lines, remove blank and duplicate lines, sort ascending and return only the lines.'],
  ['summary', 'Summarize the text briefly.']
]);
const model = 'qwen2.5:latest';
const validId = /^[a-z0-9][a-z0-9_-]{0,63}$/;
function validate(t) {
  if (!t || typeof t.id !== 'string' || !validId.test(t.id) ||
      t.status !== 'queued' || t.risk !== 'green' || !instructions.has(t.kind) ||
      typeof t.input !== 'string' || !t.input.trim() || Buffer.byteLength(t.input) > 4096 ||
      t.premium !== 0 || !Number.isSafeInteger(t.free) || t.free < 1 || t.free > 512 ||
      Object.keys(t).sort().join() !== 'free,id,input,kind,premium,risk,status') {
    throw new Error('Refused task or budget');
  }
}

function publish(dir, name, value) {
  const path = join(dir, name + '.json');
  writeFileSync(path + '.tmp', JSON.stringify(value) + '\n', {flag:'wx', mode:0o600});
  renameSync(path + '.tmp', path);
}

export function enqueue(root, task) {
  validate(task);
  mkdirSync(root, { recursive:true, mode:0o700 });
  const dir = join(root, 'task-' + task.id);
  mkdirSync(dir, { mode:0o700 });
  publish(dir, 'task', task);
}

async function local(task) {
  const response = await fetch('http://127.0.0.1:11434/api/generate', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(120000),
    headers:{'content-type':'application/json'},
    body:JSON.stringify({model, stream:false, system:instructions.get(task.kind),
      prompt:task.input, options:{num_predict:task.free, temperature:0}})
  });
  if (!response.ok) throw new Error('local worker unavailable');
  const data = await response.json();
  if (!data.done || data.model !== model || data.done_reason === 'length') throw new Error('incomplete response');
  return {output:data.response, tokens:data.eval_count, promptTokens:data.prompt_eval_count};
}

export async function once(root, owner, worker = local) {
  if (typeof owner !== 'string' || !validId.test(owner)) throw new Error('Invalid owner');
  for (const entry of readdirSync(root, {withFileTypes:true})) {
    if (!entry.isDirectory() || !entry.name.startsWith('task-')) continue;
    const dir = join(root, entry.name);
    const file = join(dir, 'task.json');
    const stat = lstatSync(file, {throwIfNoEntry:false});
    if (!stat) continue;
    const claim = join(dir, 'claim');
    try { mkdirSync(claim); } catch (e) {
      if (e.code === 'EEXIST') continue;
      throw e;
    }
    publish(claim, 'owner', {owner, started:new Date().toISOString()});
    const record = {owner, tier:'local', model, costUSD:0, premium:0, tokens:null, promptTokens:null};
    let reason = 'invalid inbox entry';
    try {
      if (!stat.isFile() || stat.size > 32768) throw new Error();
      const task = JSON.parse(readFileSync(file, 'utf8'));
      validate(task);
      if ('task-' + task.id !== entry.name) throw new Error();
      record.id = task.id;
      record.taskHash = digest(task);
      reason = 'worker unavailable or incomplete';
      const reply = await worker(Object.freeze(task));
      reason = 'invalid output or usage';
      for (const name of ['tokens', 'promptTokens']) {
        if (!Number.isSafeInteger(reply[name]) || reply[name] < 0) throw new Error();
        record[name] = reply[name];
      }
      if (!reply.tokens || reply.tokens > task.free || typeof reply.output !== 'string' ||
          Buffer.byteLength(reply.output) > 16384) throw new Error();
      record.output = reply.output;
      Object.assign(record, check(task, record));
    } catch {
      Object.assign(record, {status:'failed', reason});
    }
    record.finished = new Date().toISOString();
    publish(claim, 'result', record);
    return record;
  }
  return null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, root, arg] = process.argv.slice(2);
  if (mode === 'enqueue') enqueue(root, JSON.parse(readFileSync(arg, 'utf8')));
  else if (mode === 'once' || mode === 'watch') {
    do {
      const result = await once(root, arg);
      if (result) console.log(JSON.stringify({id:result.id, status:result.status}));
      if (mode === 'once') {
        process.exitCode = !result ? 3 : {verified:0, failed:1, unchecked:2}[result.status];
        break;
      }
      if (!result) await sleep(5000);
    } while (true);
  } else throw new Error('Expected enqueue, once or watch');
}
