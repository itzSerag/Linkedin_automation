import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePostWithAI } from './gemini.js';

test('free-provider fallback stays on free models and validates the returned draft', async () => {
  const previousFetch = globalThis.fetch;
  const previousKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'test-only-key';
  const models = [];
  globalThis.fetch = async (input, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.reasoning.enabled, false);
    models.push(body.model);
    if (models.length === 1) return new Response(JSON.stringify({ error: { message: 'Test provider unavailable' } }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ id: 'test', model: 'test/model:free', choices: [{ index: 0, finish_reason: 'stop', message: {
      role: 'assistant', content: JSON.stringify({ postText: 'A small practical example.', hook: 'A small example', firstCommentText: '', visualCard: { type: 'takeaways' } })
    } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const result = await generatePostWithAI({ topic: 'A test topic', language: 'EN', providerOverride: 'openrouter' });
    assert.deepEqual(models, ['google/gemma-4-26b-a4b-it:free', 'google/gemma-4-31b-it:free']);
    assert.equal(result.isMock, undefined);
    assert.equal(result.topic, 'A test topic');
    assert.match(result.modelUsed, /test\/model:free/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = previousKey;
  }
});
