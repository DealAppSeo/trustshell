import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, digest } from './pai-check.mjs';

const task = { id: 't1', input: 'b\r\na\n  \na', kind: 'unique-lines' };
const result = { id: 't1', taskHash: digest(task), output: 'a\nb' };
test('accept exact independent answer and bind output', () => {
  const v = check(task, result);
  assert.equal(v.status, 'verified');
  assert.equal(v.outputHash, digest(result.output));
});
test('reject stale result, forged verdict, missing lines and empty output', () => {
  for (const patch of [{id:'t2'}, {taskHash:'old'}, {output:'b', status:'verified'},
    {output: ' '}, {output: 1}, {output:'a\nb\nb'}]) {
    assert.equal(check(task, {...result, ...patch}).status, 'failed');
  }
  assert.equal(check({...task, input:'a'}, result).status, 'failed');
});
for (const [kind, output, status] of [['count-lines','3','verified'], ['count-lines','2','failed'],
  ['unknown','yes','failed'], ['summary','seems fine','unchecked']]) {
  test(kind + ' -> ' + status, () => {
    const t = {...task, kind};
    assert.equal(check(t, {...result, taskHash:digest(t), output}).status, status);
  });
}
