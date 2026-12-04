import axios from 'axios';
import { loadEnv } from '../config.js';

const env = loadEnv();
const botToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
const secret = String(env.TELEGRAM_WEBHOOK_SECRET || '').trim();
const webhookUrl = String(env.TELEGRAM_WEBHOOK_URL || '').trim();

if (!botToken || !secret || !webhookUrl || !env.APPROVAL_SIGNING_SECRET || !env.GITHUB_DISPATCH_TOKEN || !env.GITHUB_REPOSITORY || !env.TELEGRAM_CHAT_ID) {
  throw new Error('Set the Telegram, signing, GitHub dispatch, repository, chat ID, and TELEGRAM_WEBHOOK_URL settings before configuring the webhook.');
}
if (!/^https:\/\/[^/]+\/.+/i.test(webhookUrl) || /localhost|127\.0\.0\.1/i.test(webhookUrl)) {
  throw new Error('TELEGRAM_WEBHOOK_URL must be the public HTTPS callback URL of the always-on service.');
}
if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
  throw new Error('TELEGRAM_WEBHOOK_SECRET must use 1–256 letters, numbers, underscores, or hyphens.');
}

const response = await axios.post(
  'https://api.telegram.org/bot' + botToken + '/setWebhook',
  {
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ['callback_query']
  },
  { timeout: 15000 }
);

if (!response.data?.ok) {
  throw new Error('Telegram rejected the webhook configuration.');
}
console.log('Telegram approval webhook configured.');