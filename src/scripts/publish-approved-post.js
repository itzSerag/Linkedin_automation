import { loadConfig, loadIdeas, loadPosts, saveIdeas, savePosts } from '../config.js';
import { publishLinkedInPost } from '../services/linkedin.js';
import { sendTelegramMessage } from '../services/telegram.js';

const postId = process.env.POST_ID;
const posts = loadPosts();
const post = posts.find(item => item.id === postId);
if (!post) throw new Error('The approved post was not found.');
if (post.approvalStatus !== 'publishing' || post.approvalDecision !== 'approve') {
  throw new Error('The post has no valid saved approval. Nothing was published.');
}

let publicationSucceededRemotely = false;

try {
  if (!post.mediaUrl || !post.mediaUrl.startsWith('https://res.cloudinary.com/')) {
    throw new Error('The saved post visual is missing or is not a public Cloudinary image.');
  }

  const result = await publishLinkedInPost({
    text: post.postText,
    imageUrl: post.mediaUrl,
    firstCommentText: post.firstCommentText || null
  });
  publicationSucceededRemotely = true;

  post.approvalStatus = 'published';
  post.publishedToLinkedIn = true;
  post.postUrn = result.postUrn;
  post.postUrl = result.postUrl;
  post.publishedAt = result.publishedAt;
  post.firstCommentStatus = result.firstCommentStatus;
  post.publishError = null;

  if (!savePosts(posts)) {
    throw new Error('LinkedIn published the post, but data/posts.json could not record it. Do not retry this post.');
  }

  if (post.ideaId) {
    const ideas = loadIdeas();
    const idea = ideas.find(item => item.id === post.ideaId);
    if (idea) {
      idea.status = 'used';
      idea.usedAt = result.publishedAt;
      if (!saveIdeas(ideas)) console.error('Post published; its idea status could not be updated.');
    }
  }

  await sendTelegramMessage('✅ LinkedIn post published with its visual. ' + result.postUrl);
  console.log('Published approved post ' + post.id + ' with its visual.');
} catch (error) {
  if (post.approvalStatus === 'publishing' || publicationSucceededRemotely) {
    post.approvalStatus = publicationSucceededRemotely || error.publishOutcomeUncertain ? 'needs_reconciliation' : 'failed';
    post.publishError = String(error.message || 'Publishing failed').slice(0, 400);
    post.publishFailedAt = new Date().toISOString();
    if (!savePosts(posts)) {
      console.error('Could not save the post failure state.');
    }
  }

  await sendTelegramMessage(publicationSucceededRemotely || error.publishOutcomeUncertain
    ? '⚠️ LinkedIn returned an unclear result. This post will not be retried automatically. Check LinkedIn and the GitHub Actions run.'
    : '⚠️ The approved post could not be published. No text-only post was created. Check the GitHub Actions run.');
  throw error;
}
