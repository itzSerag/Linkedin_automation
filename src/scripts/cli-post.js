import fs from 'fs';
import { loadPosts } from '../config.js';
import { executePostPipeline } from '../services/scheduler.js';

console.log('========================================================');
console.log('Preparing the scheduled LinkedIn post for Telegram approval...');
console.log('Timestamp:', new Date().toISOString());
console.log('========================================================\n');

try {
  const result = await executePostPipeline({
    isManual: false,
    forcePublish: process.argv.includes('--force')
  });

  if (result.skipped || result.isDuplicate) {
    console.log('Scheduled draft skipped:', result.message);
    const pending = loadPosts().find(post => post.approvalStatus === 'pending_approval');
    if (pending && process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'post_id=' + pending.id + '\n');
    process.exitCode = 0;
  } else if (result.post) {
    console.log('Saved for Telegram approval:', result.post.id);
    console.log('Topic:', result.post.topic);
    console.log('Media URL:', result.post.mediaUrl);
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, 'post_id=' + result.post.id + '\n');
    }
  } else {
    throw new Error('The pipeline finished without saving a post or skip reason.');
  }
} catch (error) {
  console.error('Scheduled draft generation failed:', error.message || error);
  process.exitCode = 1;
}