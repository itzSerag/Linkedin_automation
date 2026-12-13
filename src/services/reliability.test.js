import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import sharp from 'sharp';
import { buildWritingPrompt } from './writingPrompt.js';
import { validatePostText, isPublicCloudinaryUrl } from './postValidation.js';
import { generateVisualCard } from './visualCard.js';
import { sendPostForApproval } from './telegram.js';
import { getGeminiModels } from './modelPolicy.js';

test('Gemini tries Hydrogen, then 3.8, then 3.5 without duplicate attempts', () => {
  assert.deepEqual(getGeminiModels(), ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash']);
  assert.deepEqual(getGeminiModels('gemini-3.8-flash'), ['gemini-3.8-flash', 'gemini-3.5-flash']);
});

test('empty and oversized posts stop before external publishing', () => {
  assert.throws(() => validatePostText('  '));
  assert.throws(() => validatePostText('a'.repeat(3001)));
  assert.doesNotThrow(() => validatePostText('a'.repeat(3000)));
  assert.equal(isPublicCloudinaryUrl('https://res.cloudinary.com/demo/image/upload/card.png'), true);
  assert.equal(isPublicCloudinaryUrl('https://res.cloudinary.com.evil.test/image.png'), false);
});

test('custom directions retain simple writing, honesty, and the visual contract', () => {
  const prompt = buildWritingPrompt({ language: 'AR', style: { humorLevel: 'light', customSystemPrompt: 'Use an example about queues.' } });
  assert.match(prompt, /everyday words/);
  assert.match(prompt, /Egyptian Arabic/);
  assert.match(prompt, /one small, natural developer joke/);
  assert.match(prompt, /Never invent personal experience/);
  assert.match(prompt, /Use an example about queues/);
  assert.match(prompt, /exactly one valid JSON object/);
  assert.match(buildWritingPrompt({ style: { humorLevel: 'none' } }), /no jokes/);
});

test('all supported layouts render real PNGs, including XML-sensitive input', async () => {
  for (const type of ['code', 'benchmark', 'takeaways']) {
    const buffer = await generateVisualCard({ type, title: 'Queues < retries & limits',
      codeSnippet: 'const ready = count < limit;\nreturn ready;',
      comparison: type === 'benchmark' ? { beforeText: 'Unlimited work', afterText: 'Bounded work' } : null,
      takeaways: ['Keep work bounded', 'Retry with care', 'Measure the result'] });
    const metadata = await sharp(buffer).metadata();
    assert.equal(metadata.format, 'png');
    assert.equal(metadata.width, 1080);
    assert.equal(metadata.height, 1350);
  }
});

test('Telegram reviews long posts and comments separately without interpreting code as HTML', async () => {
  const previous = axios.defaults.adapter;
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  process.env.TELEGRAM_BOT_TOKEN = 'test-only';
  process.env.TELEGRAM_CHAT_ID = '123';
  const calls = [];
  axios.defaults.adapter = async config => {
    calls.push({ url: config.url, body: JSON.parse(config.data) });
    return { status: 200, data: { result: { message_id: calls.length } }, headers: {}, config };
  };
  try {
    // Axios is intercepted before any request; no message leaves this process.
    const post = { id: 'post_123456', postText: '<T> & '.repeat(500), firstCommentText: 'An optional note. '.repeat(60),
      mediaUrl: 'https://res.cloudinary.com/demo/image/upload/card.png', topic: 'Queue limits', language: 'EN' };
    await sendPostForApproval(post);
    const review = calls.find(call => call.body.reply_markup);
    assert.ok(review);
    assert.equal(Object.hasOwn(review.body, 'parse_mode'), false);
    assert.ok(review.body.text.includes(post.postText));
    assert.equal(calls.length, 3);
  } finally {
    axios.defaults.adapter = previous;
    if (token === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = token;
    if (chat === undefined) delete process.env.TELEGRAM_CHAT_ID; else process.env.TELEGRAM_CHAT_ID = chat;
  }
});
