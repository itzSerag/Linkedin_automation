import { loadConfig, saveConfig, loadIdeas, saveIdeas, loadPosts, savePosts } from '../config.js';
import { generatePostWithGemini } from './gemini.js';
import { generateVisualCard } from './visualCard.js';
import { uploadImageToCloudinary } from './cloudinary.js';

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
  const profile = config.profile || {};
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
    const ideas = loadIdeas();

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

    // 2. Pick Topic
    const reservedIdeaIds = new Set(
      loadPosts()
        .filter(post => ['pending_approval', 'publishing', 'needs_reconciliation'].includes(post.approvalStatus))
        .map(post => post.ideaId)
        .filter(Boolean)
    );
    let selectedIdea = null;
    let topic = topicOverride;

    if (!topic) {
      selectedIdea = ideas.find(i => i.status === 'pending' && !reservedIdeaIds.has(i.id) && i.language === targetLang) ||
                     (automation.languageMode === 'alternate' ? ideas.find(i => i.status === 'pending' && !reservedIdeaIds.has(i.id)) : null);

      if (selectedIdea) {
        topic = selectedIdea.topic;
        if (automation.languageMode === 'alternate') {
          targetLang = selectedIdea.language || targetLang;
        }
      } else {
        topic = targetLang === 'AR'
          ? 'أهمية معالجة Concurrency و Race Conditions في قواعد البيانات وأنظمة الـ Backend'
          : 'Designing High-Throughput REST APIs: Lessons from Database Connection Pooling and Caching';
      }
    }

    // 3. Generate Post Content with Gemini
    console.log(`[Pipeline] Generating post for topic: "${topic}" (${targetLang})`);
    const draft = await generatePostWithGemini({
      topic,
      language: targetLang,
      level: profile.yearsOfExperience || 'Mid'
    });

    if (!draft || typeof draft.postText !== 'string' || !draft.postText.trim()) {
      throw new Error('The AI provider returned an empty post. Nothing was published.');
    }

    if (draft.isMock) {
      throw new Error(draft.warning || 'The AI provider returned a fallback preview. Nothing was published.');
    }

    // 4. Generate Visual Card
    console.log('[Pipeline] Generating technical visual card...');
    const cardData = draft.visualCard || {};
    const cardBuffer = await generateVisualCard({
      style: config.style?.visualStyle && config.style.visualStyle !== 'auto'
        ? config.style.visualStyle
        : cardData.style || null,
      type: cardData.type || 'takeaways',
      theme: config.style?.visualTheme && config.style.visualTheme !== 'auto'
        ? config.style.visualTheme
        : cardData.theme || null,
      title: cardData.title || topic,
      subtitle: cardData.subtitle || '',
      codeSnippet: cardData.codeSnippet || '',
      language: cardData.language || 'typescript',
      takeaways: cardData.takeaways || [],
      comparison: cardData.comparison || null,
      authorName: profile.name || 'Serag',
      authorRole: profile.currentRole || 'Backend & Fullstack Software Engineer',
      isArabic: targetLang === 'AR'
    });

    // 5. Upload to Cloudinary
    console.log('[Pipeline] Uploading card to Cloudinary...');
    const uploadResult = await uploadImageToCloudinary(cardBuffer, 'post_' + Date.now(), { requireRemote: true });
    const mediaUrl = uploadResult.secure_url || uploadResult.url;

    // Saving a draft never publishes it. The GitHub workflow sends it to Telegram after committing this record.
    const newPostRecord = {
      id: 'post_' + Date.now(),
      topic,
      language: targetLang,
      hook: draft.hook,
      postText: draft.postText,
      firstCommentText: automation.autoPostFirstComment ? (draft.firstCommentText || '') : '',
      mediaUrl,
      isLocalMedia: false,
      cardType: cardData.type || 'takeaways',
      approvalStatus: 'pending_approval',
      approvedAt: null,
      publishedToLinkedIn: false,
      postUrn: null,
      postUrl: null,
      firstCommentStatus: null,
      publishError: null,
      ideaId: selectedIdea?.id || null,
      source: isManual ? 'dashboard' : 'schedule',
      metrics: { impressions: 0, reactions: 0, comments: 0 },
      createdAt: new Date().toISOString()
    };

    const currentPosts = loadPosts();
    currentPosts.unshift(newPostRecord);
    if (!savePosts(currentPosts)) {
      throw new Error('The visual draft could not be saved to data/posts.json. It was not sent for approval.');
    }
    // 9. Alternate next language in config
    if (automation.languageMode === 'alternate') {
      config.automation.nextLanguage = targetLang === 'AR' ? 'EN' : 'AR';
      if (!saveConfig(config)) {
        console.error('[Pipeline] Draft was saved, but the next-language setting could not be updated.');
      }
    }

    console.log('[Pipeline] Completed successfully!');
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
