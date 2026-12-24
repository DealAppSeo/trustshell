// The manager supplies the task separately. Never accept an answer key,
// verdict, or executable check from the worker.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function check(task, result) {
  const fail = reason => ({ status: 'failed', reason });
  if (!task || typeof task.id !== 'string' || !task.id.trim() ||
      typeof task.input !== 'string' || !task.input.trim()) return fail('invalid task');
  if (!result || result.id !== task.id || result.taskHash !== digest(task) ||
      typeof result.output !== 'string' || !result.output.trim()) return fail('invalid or stale result');

  const evidence = { taskHash: digest(task), outputHash: digest(result.output) };
  let expected;
  switch (task.kind) {
    case 'unique-lines':
      expected = [...new Set(task.input.split(/\r?\n/).map(s => s.trim()).filter(Boolean))].sort().join('\n');
      break;
    case 'count-lines':
      expected = String(task.input.split(/\r?\n/).filter(s => s.trim()).length);
      break;
    case 'summary':
      return { ...evidence, status: 'unchecked', reason: 'requires independent review' };
    default:
      return fail('unknown check');
  }
  const matches = result.output.replaceAll('\r\n', '\n').trim() === expected;
  return { ...evidence, status: matches ? 'verified' : 'failed', reason: task.kind };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [task, result] = process.argv.slice(2).map(path => JSON.parse(readFileSync(path, 'utf8')));
    const verdict = check(task, result);
    console.log(JSON.stringify(verdict));
    process.exitCode = { verified: 0, failed: 1, unchecked: 2 }[verdict.status];
  } catch {
    console.error('{"status":"failed","reason":"invalid input files"}');
    process.exitCode = 1;
  }
}
