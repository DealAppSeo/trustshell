import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { enqueue, once } from './pai-dispatch.mjs';

const task = {id:'sample', risk:'green', status:'queued', kind:'count-lines', input:'a\nb', premium:0, free:8};
const reply = {output:'2', tokens:2, promptTokens:20};
function spool(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pai-'));
  t.after(() => rmSync(dir, {recursive:true}));
  return dir;
}
test('idle, duplicate and simultaneous claims', async t => {
  const root = spool(t);
  let calls = 0;
  const worker = async () => { calls++; return reply; };
  assert.equal(await once(root,'a',worker), null);
  enqueue(root,task);
  assert.throws(() => enqueue(root,task));
  const results = await Promise.all(['a','b'].map(id => once(root,id,worker)));
  assert.equal(calls, 1);
  assert.equal(results.filter(Boolean).length,1);
  const saved = JSON.parse(readFileSync(join(root,'task-sample/claim/result.json')));
  assert.equal(saved.status,'verified');
  assert.equal(saved.owner,'a');
  assert.equal(saved.tokens,2);
  assert.equal(await once(root,'c',worker), null);
  assert.equal(calls,1);
});
test('refuse ambiguous work, execution and unsafe budgets', t => {
  const root = spool(t);
  for (const patch of [{id:'../x'}, {risk:'yellow'}, {risk:'orange'}, {risk:'red'}, {risk:'other'},
    {kind:'exec'}, {command:'run'}, {premium:1}, {free:-1}, {free:0}, {free:513}, {free:1.5},
    {status:'claimed'}, {input:' '}]) assert.throws(() => enqueue(root,{...task,...patch}));
});
test('revalidate at claim, including a changed risk', async t => {
  const root = spool(t);
  enqueue(root,task);
  writeFileSync(join(root,'task-sample/task.json'), JSON.stringify({...task,risk:'red'}));
  let called = false;
  assert.equal((await once(root,'a',()=>{called=true;})).status,'failed');
  assert.equal(called,false);
});
for (const [name, worker, status] of [
  ['timeout', async () => {throw new Error('timeout');}, 'failed'],
  ['over cap', () => ({...reply,tokens:9}), 'failed'],
  ['no usage', () => ({output:'2'}), 'failed'],
  ['forged', () => ({...reply,output:'3',status:'verified'}), 'failed'],
  ['subjective', () => reply, 'unchecked']
]) test(name, async t => {
  const root = spool(t);
  enqueue(root, name === 'subjective' ? {...task,kind:'summary'} : task);
  assert.equal((await once(root,'a',worker)).status,status);
  assert.equal(await once(root,'b',worker),null);
});
