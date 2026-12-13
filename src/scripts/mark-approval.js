import { createHmac, timingSafeEqual } from 'crypto';
import { loadConfig, loadPosts, savePosts } from '../config.js';
import { logEvent } from '../services/logger.js';

const [postId, decision] = process.argv.slice(2);
const issuedAt = Number(process.env.APPROVAL_ISSUED_AT);
const nonce = String(process.env.APPROVAL_NONCE || '');
const signature = String(process.env.APPROVAL_SIGNATURE || '');
const signingSecret = String(process.env.APPROVAL_SIGNING_SECRET || '');

if (!/^post_[0-9]{5,20}$/.test(String(postId || ''))) throw new Error('A valid post ID is required.');
if (!['approve', 'reject'].includes(decision)) throw new Error('Decision must be approve or reject.');
if (!signingSecret || !Number.isInteger(issuedAt) || Math.abs(Date.now() / 1000 - issuedAt) > 600) {
  throw new Error('Telegram approval proof is missing or expired.');
}
if (!/^[a-f0-9]{32}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(signature)) {
  throw new Error('Telegram approval proof is malformed.');
}

const expectedSignature = createHmac('sha256', signingSecret)
  .update([postId, decision, String(issuedAt), nonce].join('|'))
  .digest('hex');
const expectedBuffer = Buffer.from(expectedSignature, 'hex');
const receivedBuffer = Buffer.from(signature, 'hex');
if (expectedBuffer.length !== receivedBuffer.length || !timingSafeEqual(expectedBuffer, receivedBuffer)) {
  throw new Error('Telegram approval proof is invalid.');
}

const posts = loadPosts();
const post = posts.find(item => item.id === postId);
if (!post) throw new Error('The approved post does not exist in data/posts.json.');
if (decision === 'approve') {
  const timezone = loadConfig().automation?.timezone || 'Africa/Cairo';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
  const anotherPostIsPublishing = posts.some(item =>
    item.id !== postId && ['publishing', 'needs_reconciliation'].includes(item.approvalStatus)
  );
  const alreadyPublishedToday = posts.some(item => {
    if (item.id === postId || !item.publishedToLinkedIn) return false;
    const publishedAt = item.publishedAt || item.createdAt;
    if (!publishedAt) return false;
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date(publishedAt)) === today;
  });
  if (anotherPostIsPublishing) throw new Error('Another post is publishing or needs reconciliation.');
  if (alreadyPublishedToday) throw new Error('A LinkedIn post was already published today. This approval will not publish a second post.');
}
if (post.approvalStatus !== 'pending_approval') {
  throw new Error('This post is no longer awaiting approval; publishing was not started.');
}

const now = new Date().toISOString();
post.approvalDecision = decision;
if (decision === 'approve') {
  post.approvalStatus = 'publishing';
  post.approvedAt = now;
} else {
  post.approvalStatus = 'rejected';
  post.rejectedAt = now;
}
post.publishError = null;

if (!savePosts(posts)) throw new Error('Could not save the approval state.');
logEvent('info', decision === 'approve' ? 'approval.approved' : 'approval.rejected', { postId, stage: 'approval.save' });
console.log(decision === 'approve'
  ? 'Signed Telegram approval saved. The next workflow step may publish this post.'
  : 'Signed Telegram rejection saved. The post will not be published.');
