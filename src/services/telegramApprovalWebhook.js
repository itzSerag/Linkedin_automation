import axios from 'axios';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { loadEnv } from '../config.js';
import { dispatchWorkflow } from './githubActions.js';
import { sendTelegramMessage } from './telegram.js';

function matchesSecret(expected, provided) {
  if (!expected || !provided) return false;
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  return expectedBuffer.length === providedBuffer.length && timingSafeEqual(expectedBuffer, providedBuffer);
}

async function answerCallback(token, callbackQueryId, text, showAlert = false) {
  if (!token || !callbackQueryId) return;
  try {
    await axios.post('https://api.telegram.org/bot' + token + '/answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      text: String(text || '').slice(0, 190),
      show_alert: showAlert
    }, { timeout: 8000 });
  } catch {
    // The callback action is handled separately; Telegram's acknowledgement can be retried by the client.
  }
}

async function removeApprovalButtons(token, callback) {
  const chatId = callback.message?.chat?.id;
  const messageId = callback.message?.message_id;
  if (!token || chatId == null || messageId == null) return;
  try {
    await axios.post('https://api.telegram.org/bot' + token + '/editMessageReplyMarkup', {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: { inline_keyboard: [] }
    }, { timeout: 8000 });
  } catch {
    // The workflow still checks the saved approval state before publishing.
  }
}

export async function handleTelegramApprovalWebhook(req, res) {
  const env = loadEnv();
  const expectedSecret = env.TELEGRAM_WEBHOOK_SECRET;
  const providedSecret = req.get('x-telegram-bot-api-secret-token') || '';

  if (!expectedSecret) {
    return res.status(503).json({ error: 'Telegram webhook secret is not configured.' });
  }
  if (!matchesSecret(expectedSecret, providedSecret)) {
    return res.status(401).json({ error: 'Unauthorized Telegram webhook request.' });
  }

  const callback = req.body?.callback_query;
  if (!callback) {
    return res.sendStatus(200);
  }

  const expectedChatId = String(env.TELEGRAM_CHAT_ID || '');
  const actualChatId = String(callback.message?.chat?.id ?? '');
  const actualUserId = String(callback.from?.id ?? '');
  if (!expectedChatId || actualChatId !== expectedChatId || actualUserId !== expectedChatId) {
    await answerCallback(env.TELEGRAM_BOT_TOKEN, callback.id, 'This approval chat is not authorized.', true);
    return res.sendStatus(200);
  }

  const match = /^post:(post_[0-9]{5,20}):(approve|reject)$/.exec(String(callback.data || ''));
  if (!match) {
    await answerCallback(env.TELEGRAM_BOT_TOKEN, callback.id, 'This approval button is invalid or expired.', true);
    return res.sendStatus(200);
  }

  const [, postId, decision] = match;
  await answerCallback(env.TELEGRAM_BOT_TOKEN, callback.id, 'Approval received. Checking the saved post…');

  try {
    const signingSecret = String(env.APPROVAL_SIGNING_SECRET || '');
    if (!signingSecret) throw new Error('Approval signing is not configured on the webhook service.');
    const issuedAt = String(Math.floor(Date.now() / 1000));
    const nonce = randomBytes(16).toString('hex');
    const signature = createHmac('sha256', signingSecret)
      .update([postId, decision, issuedAt, nonce].join('|'))
      .digest('hex');

    await dispatchWorkflow('approve-post.yml', {
      post_id: postId,
      decision,
      issued_at: issuedAt,
      nonce,
      signature
    });
    await removeApprovalButtons(env.TELEGRAM_BOT_TOKEN, callback);
    await sendTelegramMessage(decision === 'approve'
      ? '✅ Approval received. GitHub Actions will publish this post with its visual.'
      : '✋ Rejection received. This post will not be published.');
    return res.sendStatus(200);
  } catch (error) {
    await sendTelegramMessage('⚠️ The approval could not be queued: ' + error.message + ' You can press the button again.');
    return res.status(502).json({ error: 'Could not queue the approval workflow.' });
  }
}