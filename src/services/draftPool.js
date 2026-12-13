import { loadConfig, loadIdeas, loadPosts, savePosts } from '../config.js';
import { chooseTopic, releaseFailedTopic, normalizeTopic } from './topicSelection.js';
import { generatePostWithAI } from './gemini.js';
import { generateVisualCard } from './visualCard.js';
import { uploadImageToCloudinary } from './cloudinary.js';
import { logEvent } from './logger.js';

export const readyDrafts = posts => posts.filter(post => post.approvalStatus === 'ready' && !post.publishedToLinkedIn);
export const refillState = { running: false, completed: 0, target: 4, error: null, finishedAt: null };

export async function prepareDraft({ topic, language, providerOverride } = {}) {
  const config = loadConfig();
  const automation = config.automation || {};
  const selection = chooseTopic({ ideas: loadIdeas(), posts: loadPosts(), topicOverride: topic,
    language: language || (automation.languageMode === 'AR' ? 'AR' : automation.languageMode === 'EN' ? 'EN' : automation.nextLanguage || 'EN'),
    allowOtherLanguage: !language && automation.languageMode === 'alternate' });
  try {
  const generated = await generatePostWithAI({ topic: selection.topic, language: selection.language, level: config.profile?.yearsOfExperience || 'Mid', providerOverride });
  if (generated.isMock || generated.warning) throw new Error('AI generation is unavailable. Your existing ready drafts are still usable.');
  const card = generated.visualCard || {};
  const image = await generateVisualCard({ ...card, title: card.title || selection.topic,
    theme: config.style?.visualTheme === 'auto' ? card.theme : config.style?.visualTheme,
    authorName: config.profile?.name || 'Serag' });
  const uploaded = await uploadImageToCloudinary(image, 'ready_' + Date.now(), { requireRemote: true });
  const draft = { ...generated, id: 'post_' + Date.now(), topic: selection.topic, language: selection.language,
    ideaId: selection.ideaId, mediaUrl: uploaded.secure_url || uploaded.url, cardType: card.type || 'takeaways',
    approvalStatus: 'ready', publishedToLinkedIn: false, source: 'ready_queue', createdAt: new Date().toISOString(),
    metrics: { impressions: 0, reactions: 0, comments: 0 } };
  const posts = loadPosts();
  posts.push(draft);
  if (!savePosts(posts)) throw new Error('Could not save the ready draft.');
  logEvent('info', 'draft.ready_saved', { postId: draft.id, language: draft.language });
  return draft;
  } catch (error) {
    // Outages must not consume unsaved ideas; keep reservations for any existing real draft.
    if (!loadPosts().some(post => normalizeTopic(post.topic) === normalizeTopic(selection.topic))) {
      releaseFailedTopic(selection.topic);
    }
    throw error;
  }
}

// Dependency injection keeps refill behavior testable without AI, uploads, or real storage.
export async function fillReadyDrafts({ target = 4, list = loadPosts, generate = prepareDraft, onProgress = () => {} } = {}) {
  target = Math.max(1, Math.min(4, Number(target) || 4));
  let completed = 0;
  while (readyDrafts(list()).length < target) {
    try {
      const config = loadConfig();
      const mode = config.automation?.languageMode;
      const existing = readyDrafts(list());
      const language = mode === 'AR' || mode === 'EN' ? mode :
        existing.filter(post => post.language === 'EN').length <= existing.filter(post => post.language === 'AR').length ? 'EN' : 'AR';
      const before = readyDrafts(list()).length;
      await generate({ language });
      if (readyDrafts(list()).length <= before) throw new Error('Refill did not save a new ready draft.');
      completed++;
      onProgress(completed);
    } catch (error) {
      logEvent('warn', 'draft.refill_paused', { stage: 'draft.refill', message: error.message });
      return { completed, ready: readyDrafts(list()).length, error: error.message };
    }
  }
  return { completed, ready: readyDrafts(list()).length, error: null };
}

export function startRefill() {
  if (refillState.running) return;
  Object.assign(refillState, { running: true, completed: 0, error: null, finishedAt: null });
  fillReadyDrafts({ onProgress: completed => { refillState.completed = completed; } })
    .then(result => { refillState.error = result.error; })
    .catch(error => { refillState.error = error.message; })
    .finally(() => { refillState.running = false; refillState.finishedAt = new Date().toISOString(); });
}
