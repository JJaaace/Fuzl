import assert from 'node:assert/strict';
import { test } from 'node:test';
import { untilAborted } from './deadline';

test('a stuck auth operation settles at the deadline and a late result cannot restore it', async () => {
  const controller = new AbortController();
  let finish!: (value: string) => void;
  const active = untilAborted(new Promise<string>(resolve => { finish = resolve; }), controller.signal);
  controller.abort(new DOMException('Timed out', 'TimeoutError'));
  await assert.rejects(active, { name: 'TimeoutError' });
  finish('obsolete session');
  await assert.rejects(active, { name: 'TimeoutError' });
  assert.equal(await untilAborted(Promise.resolve('new attempt'), new AbortController().signal), 'new attempt');
});
