import { validatePostText } from '../services/postValidation.js';
import fs from 'fs';
import { loadConfig, loadPosts, savePosts } from '../config.js';

const value = name => String(process.env[name] || '').trim();
const post = {
  id: value('POST_ID'),
  topic: value('POST_TOPIC'),
  language: value('POST_LANGUAGE') || 'EN',
  hook: value('POST_HOOK'),
  postText: String(process.env.POST_TEXT || ''),
  firstCommentText: String(process.env.POST_FIRST_COMMENT || ''),
  mediaUrl: value('POST_MEDIA_URL'),
  isLocalMedia: false,
  cardType: value('POST_CARD_TYPE') || 'takeaways',
  approvalStatus: 'pending_approval',
  approvedAt: null,
  publishedToLinkedIn: false,
  postUrn: null,
  postUrl: null,
  firstCommentStatus: null,
  publishError: null,
  ideaId: value('POST_IDEA_ID') || null,
  source: 'dashboard',
  metrics: { impressions: 0, reactions: 0, comments: 0 },
  createdAt: new Date().toISOString()
};

if (!/^post_[0-9]{5,20}$/.test(post.id)) throw new Error('POST_ID is invalid.');
if (!post.postText.trim()) throw new Error('POST_TEXT is empty.');
validatePostText(post.postText);
if (!post.mediaUrl.startsWith('https://res.cloudinary.com/')) {
  throw new Error('A public Cloudinary HTTPS image is required for approval.');
}

const posts = loadPosts();
const existing = posts.find(item => item.id === post.id);
if (existing && existing.approvalStatus !== 'ready') {
  const sameDraft = ['topic', 'language', 'hook', 'postText', 'firstCommentText', 'mediaUrl', 'cardType', 'ideaId']
    .every(key => (existing[key] || '') === (post[key] || ''));
  if (existing.approvalStatus !== 'pending_approval' || !sameDraft) {
    throw new Error('This post ID already exists with different content or is no longer awaiting approval.');
  }
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'post_id=' + existing.id + '\n');
  console.log('Reusing unchanged pending draft ' + existing.id + ' to retry Telegram delivery.');
  process.exit(0);
}
const timezone = loadConfig().automation?.timezone || 'Africa/Cairo';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
const outstanding = posts.some(item =>
  ['pending_approval', 'publishing', 'needs_reconciliation'].includes(item.approvalStatus)
);
const alreadyPublishedToday = posts.some(item => {
  if (!item.publishedToLinkedIn) return false;
  const publishedAt = item.publishedAt || item.createdAt;
  if (!publishedAt) return false;
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date(publishedAt)) === today;
});
if (outstanding) throw new Error('Another post is still awaiting approval or reconciliation.');
if (alreadyPublishedToday) throw new Error('A LinkedIn post was already published today.');
if (posts.some(item => item.id === post.id && item.approvalStatus !== 'ready')) {
  throw new Error('This post ID already exists. The request was not duplicated.');
}
if (existing) posts[posts.indexOf(existing)] = post; else posts.unshift(post);
if (!savePosts(posts)) throw new Error('Could not save the post to data/posts.json.');

if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, 'post_id=' + post.id + '\n');
}
console.log('Saved dashboard draft ' + post.id + ' for Telegram approval.');
