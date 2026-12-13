import { prepareDraft, readyDrafts } from './draftPool.js';
import { logEvent } from './logger.js';
import { loadConfig, saveConfig, loadPosts, savePosts } from '../config.js';

let isPipelineRunning = false;

export async function executePostPipeline({
  isManual = false,
  topicOverride = null,
  languageOverride = null,
  forcePublish = false
} = {}) {
  if (isPipelineRunning) {
    console.warn('[Pipeline] Attempted to run pipeline while another run is active. Rejected duplicate process.');
    return {
      success: false,
      isDuplicate: true,
      message: 'A post generation or publishing pipeline is already active. Please wait for it to finish.'
    };
  }

  const config = loadConfig();
  const automation = config.automation || {};

  if (!isManual && !forcePublish && !automation.enabled) {
    return {
      success: true,
      skipped: true,
      message: 'Scheduled publishing is disabled in Settings.'
    };
  }

  // Keep one approval outstanding at a time and allow at most one LinkedIn post per configured local date.
  const pastPosts = loadPosts();
  const hasOutstandingApproval = pastPosts.some(post =>
    ['pending_approval', 'publishing', 'needs_reconciliation'].includes(post.approvalStatus)
  );
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: automation.timezone || 'Africa/Cairo' }).format(new Date());
  const publishedToday = pastPosts.some(post => {
    if (!post.publishedToLinkedIn) return false;
    const publishedAt = post.publishedAt || post.createdAt;
    if (!publishedAt) return false;
    const publishDate = new Intl.DateTimeFormat('en-CA', { timeZone: automation.timezone || 'Africa/Cairo' }).format(new Date(publishedAt));
    return publishDate === todayStr;
  });

  if (hasOutstandingApproval || publishedToday) {
    return {
      success: true,
      skipped: true,
      message: hasOutstandingApproval
        ? 'A post is still awaiting approval or needs reconciliation.'
        : 'A LinkedIn post has already been published today.'
    };
  }
  isPipelineRunning = true;
  try {
    // 1. Determine Language
    let targetLang = 'EN';
    if (['EN', 'AR'].includes(languageOverride)) {
      targetLang = languageOverride;
    } else if (automation.languageMode === 'EN') {
      targetLang = 'EN';
    } else if (automation.languageMode === 'AR') {
      targetLang = 'AR';
    } else {
      // Alternate mode
      targetLang = languageOverride || automation.nextLanguage || 'EN';
    }

    // Use the saved text and visual first; no model call is needed during an outage.
    const available = readyDrafts(loadPosts());
    const prepared = !topicOverride && (available.find(post => post.language === targetLang) ||
      (automation.languageMode === 'alternate' ? available[0] : null)) ||
      await prepareDraft({ topic: topicOverride, language: targetLang });
    targetLang = prepared.language;
    const currentPosts = loadPosts();
    const newPostRecord = currentPosts.find(post => post.id === prepared.id);
    if (!newPostRecord) throw new Error('The ready draft was not saved.');
    newPostRecord.approvalStatus = 'pending_approval';
    newPostRecord.firstCommentText = automation.autoPostFirstComment ? newPostRecord.firstCommentText : '';
    if (!savePosts(currentPosts)) throw new Error('Could not move the ready draft to approval.');
    // 9. Alternate next language in config
    if (automation.languageMode === 'alternate') {
      config.automation.nextLanguage = targetLang === 'AR' ? 'EN' : 'AR';
      if (!saveConfig(config)) {
        console.error('[Pipeline] Draft was saved, but the next-language setting could not be updated.');
      }
    }

    logEvent('info', 'draft.saved', { postId: newPostRecord.id, stage: 'draft.save' });
    return {
      success: true,
      post: newPostRecord,
      approvalRequired: true,
      message: 'The draft is saved and will publish only after Telegram approval.'
    };
  } finally {
    isPipelineRunning = false;
  }
}
