import test from 'node:test';
import assert from 'node:assert/strict';
import { selectTopic } from './topicSelection.js';
import { logContext, logEvent, redact, withStage } from './logger.js';
import { wrapCardText } from './visualCard.js';

test('topic selection skips published, rejected, reserved, and used ideas', () => {
  const ideas = ['Published', 'Rejected', 'Previewed', 'Used', 'Fresh'].map((topic, index) => ({
    id: String(index), topic, language: 'EN', status: topic === 'Used' ? 'used' : 'pending'
  }));
  const result = selectTopic({ ideas, posts: [{ topic: 'published!' }, { topic: 'Rejected' }], history: [{ topic: 'Previewed' }] });
  assert.equal(result.topic, 'Fresh');
  assert.equal(result.ideaId, '4');
});

test('empty idea bank rotates starter topics instead of repeating a fixed default', () => {
  const history = [];
  for (let i = 0; i < 12; i++) {
    const next = selectTopic({ history });
    assert.ok(!history.some(item => item.topic === next.topic));
    history.push(next);
  }
  assert.throws(() => selectTopic({ history }), /Add new ideas/);
});

test('an explicit topic remains available for an intentional regeneration', () => {
  assert.equal(selectTopic({ topicOverride: 'My chosen topic', history: [{ topic: 'My chosen topic' }] }).source, 'explicit');
});

test('topic language is preserved unless switching languages is allowed', () => {
  const ideas = [{ topic: 'An Arabic idea', id: 'ar', status: 'pending', language: 'AR' }];
  assert.equal(selectTopic({ ideas, language: 'EN' }).source, 'starter_rotation');
  assert.equal(selectTopic({ ideas, language: 'EN', allowOtherLanguage: true }).language, 'AR');
});

test('diagnostics redact tokens and drop unknown metadata', async () => {
  process.env.TEST_LOGGING_SECRET = 'private-fixture-12345';
  try {
    assert.ok(!redact('private-fixture-12345 Bearer abc123 https://example.test?key=abc').includes('private-fixture'));
    const record = logEvent('info', 'test.sanitized', { requestId: 'safe-id', token: 'do-not-store', message: 'private-fixture-12345' });
    assert.equal(record.token, undefined);
    assert.equal(record.message, '[REDACTED]');
    await logContext.run({ requestId: 'test-reference' }, async () => {
      const value = await withStage('test.stage', async () => logEvent('info', 'test.context'));
      assert.equal(value.requestId, 'test-reference');
      await assert.rejects(() => withStage('test.failure', async () => { throw new Error('controlled failure'); }));
    });
  } finally { delete process.env.TEST_LOGGING_SECRET; }
});

test('card wrapping bounds long words and adds ellipsis to overflowing text', () => {
  const lines = wrapCardText('A'.repeat(180), 20, 3);
  assert.equal(lines.length, 3);
  assert.ok(lines.every(line => line.length <= 20));
  assert.ok(lines[2].endsWith('…'));
});
