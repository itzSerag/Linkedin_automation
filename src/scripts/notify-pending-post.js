import { loadPosts } from '../config.js';
import { sendPostForApproval } from '../services/telegram.js';

const postId = process.argv[2] || process.env.POST_ID;
const post = loadPosts().find(item => item.id === postId);
if (!post) throw new Error('The requested post is not present in data/posts.json.');
if (post.approvalStatus !== 'pending_approval') {
  throw new Error('Only a post awaiting approval can be sent to Telegram.');
}

const result = await sendPostForApproval(post);
console.log('Telegram approval request sent for post ' + post.id + '.');
if (result.postMessageId) {
  console.log('Telegram post message sent.');
}