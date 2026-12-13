import { withStage } from './logger.js';
import axios from 'axios';
import { loadEnv, loadPosts, savePosts } from '../config.js';

export async function refreshWorkflowPosts() {
  const env = loadEnv();
  const local = loadPosts();
  if (!env.GITHUB_REPOSITORY || !env.GITHUB_DISPATCH_TOKEN) return local;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(env.GITHUB_REPOSITORY)) throw new Error('Invalid GitHub repository.');
  let response;
  try {
    response = await axios.get(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/contents/data/posts.json`, {
      params: { ref: env.GITHUB_DEFAULT_BRANCH || 'main' }, timeout: 15000,
      headers: { Authorization: 'Bearer ' + env.GITHUB_DISPATCH_TOKEN, Accept: 'application/vnd.github+json' }
    });
  } catch {
    throw new Error('Could not refresh GitHub post history. The dashboard token needs Contents: read permission.');
  }
  const remote = JSON.parse(Buffer.from(response.data.content || '', 'base64').toString('utf8'));
  if (!Array.isArray(remote)) throw new Error('GitHub post history is invalid. Local history was preserved.');
  const merged = new Map(loadPosts().map(post => [post.id, post]));
  for (const post of remote) {
    const previous = merged.get(post.id);
    const metrics = Date.parse(previous?.metrics?.updatedAt || '') > Date.parse(post.metrics?.updatedAt || '1970-01-01')
      ? previous.metrics : post.metrics;
    merged.set(post.id, { ...post, metrics });
  }
  const posts = [...merged.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!savePosts(posts)) throw new Error('Could not save refreshed post history.');
  return posts;
}

const ALLOWED_WORKFLOWS = new Set(['queue-post.yml', 'approve-post.yml']);

async function dispatchWorkflowInternal(workflowFile, inputs) {
  const env = loadEnv();
  const repository = String(env.GITHUB_REPOSITORY || '').trim();
  const token = String(env.GITHUB_DISPATCH_TOKEN || '').trim();
  const branch = String(env.GITHUB_DEFAULT_BRANCH || 'main').trim();

  if (!ALLOWED_WORKFLOWS.has(workflowFile)) {
    throw new Error('This workflow cannot be triggered through the approval service.');
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error('Set GITHUB_REPOSITORY as owner/repository on the approval service.');
  }
  if (!token) {
    throw new Error('Telegram approval setup is incomplete: add GITHUB_DISPATCH_TOKEN to the dashboard .env. It needs Actions: write permission for this repository. The Cloudflare receiver must also be deployed before approval clicks can work.');
  }

  const url = 'https://api.github.com/repos/' + repository +
    '/actions/workflows/' + encodeURIComponent(workflowFile) + '/dispatches';

  try {
    const response = await axios.post(url, { ref: branch, inputs }, {
      timeout: 15000,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'linkedin-automation-approval'
      }
    });
    return { success: response.status >= 200 && response.status < 300, status: response.status };
  } catch (error) {
    const status = error.response?.status;
    throw new Error('GitHub could not queue the workflow' + (status ? ' (HTTP ' + status + ').' : '. Check the approval service connection.'));
  }
}

export async function dispatchWorkflow(...args) {
  return withStage('github.dispatch', () => dispatchWorkflowInternal(...args), { postId: args[1]?.post_id });
}
