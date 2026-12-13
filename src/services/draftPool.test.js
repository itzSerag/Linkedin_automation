import test from 'node:test';
import assert from 'node:assert/strict';
import { fillReadyDrafts, readyDrafts } from './draftPool.js';

test('refill tops up missing slots and does nothing when four drafts already exist', async () => {
  const posts = [{ id: 'first', approvalStatus: 'ready' }];
  let calls = 0;
  const dependencies = { list: () => posts, generate: async () => {
    calls++;
    posts.push({ id: String(calls), topic: 'Topic ' + calls, approvalStatus: 'ready' });
  } };
  const result = await fillReadyDrafts(dependencies);
  assert.equal(result.ready, 4);
  assert.equal(calls, 3);
  await fillReadyDrafts(dependencies);
  assert.equal(calls, 3);
});

test('an outage keeps completed drafts instead of rolling back the batch', async () => {
  const posts = [];
  let calls = 0;
  const result = await fillReadyDrafts({ list: () => posts, generate: async () => {
    if (++calls === 3) throw new Error('Provider unavailable');
    posts.push({ approvalStatus: 'ready', id: String(calls) });
  } });
  assert.equal(result.completed, 2);
  assert.equal(result.ready, 2);
  assert.equal(result.error, 'Provider unavailable');
});

test('pending, rejected and published posts leave the ready queue but stay in history', () => {
  const history = ['ready', 'pending_approval', 'published', 'rejected'].map(approvalStatus => ({ approvalStatus }));
  assert.equal(readyDrafts(history).length, 1);
  assert.equal(history.length, 4);
});

test('a broken generator cannot keep refill running forever', async () => {
  const result = await fillReadyDrafts({ list: () => [], generate: async () => ({}) });
  assert.match(result.error, /did not save/);
});
