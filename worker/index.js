// Dependency-free Telegram receiver for Cloudflare Workers.
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');

async function equalSecret(expected, actual) {
  if (!expected || !actual) return false;
  const digest = value => crypto.subtle.digest('SHA-256', encoder.encode(value));
  const [a, b] = await Promise.all([digest(expected), digest(actual)]);
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

async function telegram(env, method, payload) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(8000)
    });
    return response.ok;
  } catch { return false; }
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/health') return Response.json({ ok: true });
    if (path !== '/api/telegram/webhook') return new Response('Not found', { status: 404 });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const required = ['TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID',
      'APPROVAL_SIGNING_SECRET', 'GITHUB_DISPATCH_TOKEN', 'GITHUB_REPOSITORY'];
    if (required.some(name => !env[name])) {
      console.log(JSON.stringify({ event: 'approval.configuration_missing', missing: required.filter(name => !env[name]) }));
      return new Response('Receiver is not configured', { status: 503 });
    }
    if (!await equalSecret(env.TELEGRAM_WEBHOOK_SECRET, request.headers.get('x-telegram-bot-api-secret-token'))) {
      console.log(JSON.stringify({ event: 'approval.webhook_unauthorized' }));
      return new Response('Unauthorized', { status: 401 });
    }
    const body = await request.text();
    if (encoder.encode(body).length > 32768) return new Response('Payload too large', { status: 413 });
    let update;
    try { update = JSON.parse(body); } catch { return new Response('Invalid JSON', { status: 400 }); }
    const callback = update?.callback_query;
    if (!callback) return new Response('OK');
    const acknowledge = text => telegram(env, 'answerCallbackQuery', { callback_query_id: callback.id, text });
    if (String(callback.from?.id) !== String(env.TELEGRAM_CHAT_ID) ||
        String(callback.message?.chat?.id) !== String(env.TELEGRAM_CHAT_ID)) {
      await acknowledge('This approval chat is not authorized.');
      return new Response('OK');
    }
    const match = /^post:(post_[0-9]{5,20}):(approve|reject)$/.exec(String(callback.data || ''));
    if (!match) { await acknowledge('Invalid approval button.'); return new Response('OK'); }
    await acknowledge('Decision received. Checking the saved post…');
    const [, postId, decision] = match;
    console.log(JSON.stringify({ event: 'approval.received', postId, decision }));
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(env.GITHUB_REPOSITORY)) {
      return new Response('Invalid repository configuration', { status: 503 });
    }
    const issuedAt = String(Math.floor(Date.now() / 1000));
    const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
    const key = await crypto.subtle.importKey('raw', encoder.encode(env.APPROVAL_SIGNING_SECRET),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signature = hex(await crypto.subtle.sign('HMAC', key,
      encoder.encode([postId, decision, issuedAt, nonce].join('|'))));
    let queued = false;
    let dispatchStatus = null;
    try {
      const response = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/approve-post.yml/dispatches`, {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`, Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'linkedin-approval' },
        body: JSON.stringify({ ref: env.GITHUB_DEFAULT_BRANCH || 'main', inputs: {
          post_id: postId, decision, issued_at: issuedAt, nonce, signature
        } })
      });
      dispatchStatus = response.status;
      queued = response.ok;
    } catch { /* A repeated dispatch is guarded by the persisted approval state. */ }
    console.log(JSON.stringify({ event: queued ? 'approval.dispatched' : 'approval.dispatch_failed', postId, decision, status: dispatchStatus }));
    if (!queued) {
      await telegram(env, 'sendMessage', { chat_id: env.TELEGRAM_CHAT_ID,
        text: 'The decision could not be queued. Check the receiver configuration and try the button again.' });
      return new Response('Dispatch failed', { status: 502 });
    }
    await telegram(env, 'editMessageReplyMarkup', { chat_id: callback.message.chat.id,
      message_id: callback.message.message_id, reply_markup: { inline_keyboard: [] } });
    await telegram(env, 'sendMessage', { chat_id: env.TELEGRAM_CHAT_ID,
      text: decision === 'approve' ? 'Approval queued. GitHub Actions will check and publish the saved post with its visual.'
        : 'Rejection queued. GitHub Actions will record the decision.' });
    return new Response('OK');
  }
};
