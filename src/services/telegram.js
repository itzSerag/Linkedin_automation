import { logEvent } from './logger.js';
import { withStage } from './logger.js';
import axios from 'axios';
import { validatePostText } from './postValidation.js';
import { loadEnv } from '../config.js';

function getTelegramConfig() {
  const env = loadEnv();
  return {
    token: env.TELEGRAM_BOT_TOKEN,
    chatId: env.TELEGRAM_CHAT_ID
  };
}

export async function sendTelegramMessage(text, { replyMarkup = null, parseMode = 'HTML' } = {}) {
  const { token, chatId } = getTelegramConfig();
  if (!token || !chatId) {
    return { success: false, message: 'Telegram Bot Token or Chat ID not configured.' };
  }

  try {
    const url = 'https://api.telegram.org/bot' + token + '/sendMessage';
    const payload = {
      chat_id: chatId,
      text,
      disable_web_page_preview: false
    };
    if (parseMode) payload.parse_mode = parseMode;
    if (replyMarkup) payload.reply_markup = replyMarkup;
    const res = await axios.post(url, payload, { timeout: 15000 });
    return { success: true, data: res.data };
  } catch (error) {
    logEvent('error', 'telegram.message_failed', { stage: 'telegram.send', status: error.response?.status, message: error.response?.data?.description || error.message });
    return { success: false, error: error.response?.data?.description || error.message };
  }
}

export async function sendTelegramPhoto(photoUrl, caption) {
  const { token, chatId } = getTelegramConfig();
  if (!token || !chatId) {
    return { success: false, message: 'Telegram Bot Token or Chat ID not configured.' };
  }
  if (typeof photoUrl !== 'string' || !photoUrl.startsWith('https://')) {
    return { success: false, message: 'Telegram approval images must use a public HTTPS URL.' };
  }

  try {
    const url = 'https://api.telegram.org/bot' + token + '/sendPhoto';
    const res = await axios.post(url, {
      chat_id: chatId,
      photo: photoUrl,
      caption,
      parse_mode: 'HTML'
    }, { timeout: 15000 });
    return { success: true, data: res.data };
  } catch (error) {
    logEvent('error', 'telegram.photo_failed', { stage: 'telegram.send', status: error.response?.status, message: error.response?.data?.description || error.message });
    return { success: false, error: error.response?.data?.description || error.message };
  }
}

function escapeTelegramHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function sendPostForApprovalInternal(post) {
  validatePostText(post?.postText);
  if (!post?.id || typeof post.postText !== 'string' || !post.postText.trim()) {
    throw new Error('A saved post with an ID and text is required for Telegram approval.');
  }
  if (!post.mediaUrl || !post.mediaUrl.startsWith('https://')) {
    throw new Error('A public HTTPS visual is required before Telegram approval can be requested.');
  }

  const caption = [
    '<b>LinkedIn post is ready for review</b>',
    '',
    '<b>Topic:</b> ' + escapeTelegramHtml(post.topic || 'Engineering post'),
    '<b>Language:</b> ' + escapeTelegramHtml(post.language || 'EN'),
    '<b>Visual:</b> this image accompanies the post'
  ].join('\n');
  const photoResult = await sendTelegramPhoto(post.mediaUrl, caption);
  if (!photoResult.success) {
    throw new Error('Could not send the visual to Telegram: ' + (photoResult.error || photoResult.message));
  }

  const lines = [
    'Review the full post',
    '',
    post.postText
  ];
  if (post.firstCommentText) {
    const comment = await sendTelegramMessage('First comment:\n\n' + post.firstCommentText, { parseMode: null });
    if (!comment.success) throw new Error('Could not send the first comment for review.');
  }
  const messageText = lines.join('\n');
  if (messageText.length > 3900) {
    throw new Error('The post and first comment exceed Telegram’s message limit. Shorten them before requesting approval.');
  }

  const callbackPrefix = 'post:' + post.id + ':';
  const replyMarkup = {
    inline_keyboard: [[
      { text: '✅ Approve & publish', callback_data: callbackPrefix + 'approve' },
      { text: '✋ Reject', callback_data: callbackPrefix + 'reject' }
    ]]
  };
  const messageResult = await sendTelegramMessage(messageText, { replyMarkup, parseMode: null });
  if (!messageResult.success) {
    throw new Error('Could not send the post text to Telegram: ' + (messageResult.error || messageResult.message));
  }

  return {
    success: true,
    photoMessageId: photoResult.data?.result?.message_id || null,
    postMessageId: messageResult.data?.result?.message_id || null
  };
}

export async function notifyPostPublished({ post, postUrl, imageUrl, firstCommentText }) {
  const langEmoji = post.language === 'AR' ? '🇸🇦 ARABIC' : '🇬🇧 ENGLISH';
  
  const caption = `
🚀 <b>New LinkedIn Post Published!</b>

🌐 <b>Language:</b> ${langEmoji}
🎯 <b>Topic:</b> ${post.topic || 'Engineering Thought'}
📊 <b>Length:</b> ${post.postText?.length || 0} characters

<b>Hook:</b>
<i>"${post.hook || post.postText?.slice(0, 100)}..."</i>

🔗 <b>View on LinkedIn:</b>
<a href="${postUrl}">${postUrl}</a>

💬 <b>First Comment Added:</b>
<i>${firstCommentText ? firstCommentText.slice(0, 150) + '...' : 'None'}</i>
`.trim();

  if (imageUrl && imageUrl.startsWith('http')) {
    return await sendTelegramPhoto(imageUrl, caption);
  } else {
    return await sendTelegramMessage(caption);
  }
}

export async function testTelegramConnection() {
  const { token, chatId } = getTelegramConfig();
  if (!token || !chatId) {
    return { success: false, message: 'Telegram Bot Token or Chat ID is missing in Settings' };
  }
  return await sendTelegramMessage('✅ <b>Antigravity LinkedIn Automation Bot Connected!</b>\nYou will receive alerts here whenever a new post is published.');
}

export async function sendPostForApproval(...args) {
  return withStage('telegram.review', () => sendPostForApprovalInternal(...args));
}
