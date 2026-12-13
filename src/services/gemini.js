import { withStage } from './logger.js';
import { logEvent } from './logger.js';
import { getGeminiModels } from './modelPolicy.js';
import { validatePostText } from './postValidation.js';
import { buildWritingPrompt } from './writingPrompt.js';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import { loadEnv, loadConfig, loadInspiration, loadPosts } from '../config.js';

function getGeminiClient() {
  const env = loadEnv();
  if (!env.GEMINI_API_KEY) return null;
  return new GoogleGenAI({ apiKey: env.GEMINI_API_KEY, httpOptions: { timeout: 30000, retryOptions: { attempts: 1 } } });
}

function getOpenAIClient() {
  const env = loadEnv();
  if (!env.OPENAI_API_KEY) return null;
  return new OpenAI({ apiKey: env.OPENAI_API_KEY, timeout: 60000, maxRetries: 0 });
}

export function safeJsonParse(rawText) {
  if (!rawText) throw new Error('Empty AI response text');
  let text = String(rawText).trim();

  // Strip markdown code block wrappers
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '').trim();
  }

  try {
    return JSON.parse(text);
  } catch (err) {
    try {
      let inString = false;
      let escaped = false;
      let result = '';

      for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === '"' && !escaped) {
          inString = !inString;
          result += char;
        } else if (inString) {
          if (char === '\n') {
            result += '\\n';
          } else if (char === '\r') {
            result += '\\r';
          } else if (char === '\t') {
            result += '\\t';
          } else if (char.charCodeAt(0) < 32) {
            // Drop invalid ASCII control characters
          } else {
            result += char;
          }
        } else {
          result += char;
        }
        escaped = (char === '\\' && !escaped);
      }

      return JSON.parse(result);
    } catch (sanitizedErr) {
      const match = text.match(/\{[\s\S]*\}/);
      if (match) {
        return JSON.parse(match[0]);
      }
      throw err;
    }
  }
}

function normalizeGeneratedDraft(parsed, { topic, language, modelUsed }) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI response must be a JSON object.');
  }

  if (typeof parsed.postText !== 'string' || !parsed.postText.trim()) {
    throw new Error('AI response did not include post text.');
  }

  validatePostText(parsed.postText);
  return {
    ...parsed,
    success: true,
    topic,
    language,
    hook: typeof parsed.hook === 'string' ? parsed.hook : parsed.postText.split('\n')[0],
    firstCommentText: typeof parsed.firstCommentText === 'string' ? parsed.firstCommentText : '',
    charCount: parsed.postText.length,
    visualCard: parsed.visualCard && typeof parsed.visualCard === 'object' ? parsed.visualCard : {},
    modelUsed
  };
}

async function generatePostWithAIInternal({ topic, language = 'EN', level = 'Mid', providerOverride = null }) {
  const config = loadConfig();
  const env = loadEnv();
  const inspiration = loadInspiration();
  // New posts are unshifted into the beginning of posts.json.
  const pastPosts = loadPosts().slice(0, 5);
  const profile = config.profile || {};
  const style = config.style || {};
  const isArabic = language === 'AR';

  const aiConfig = config.ai || { provider: 'gemini', geminiModel: 'gemini-2.5-pro', openaiModel: 'gpt-4o' };
  if (providerOverride && !['gemini', 'openai', 'openrouter'].includes(providerOverride)) throw new Error('Unsupported provider override.');
  const provider = providerOverride || aiConfig.provider || 'gemini';

  const systemInstruction = buildWritingPrompt({ profile, style, language, inspiration, pastPosts });

  const userPrompt = `
Generate a LinkedIn post about this topic:
Topic: "${topic}"
Technical Target Level: ${level}
Target Language: ${isArabic ? 'Arabic (مع الحفاظ الكامل على كافة المصطلحات التقنية بالحروف الإنجليزية)' : 'English'}

You MUST respond strictly in valid JSON matching this schema:
{
  "hook": "The first 1-2 lines of the post",
  "postText": "The complete full post text including hook, body, conclusion, and 2-3 hashtags",
  "firstCommentText": "The first comment text (empty string if no link requested)",
  "charCount": 1100,
  "visualCard": {
    "style": "editorial",
    "type": "code" or "takeaways" or "benchmark",
    "theme": "indigo" or "emerald" or "violet" or "amber" or "cyan",
    "title": "Short punchy card title (max 5 words, in English)",
    "subtitle": "Short punchy subtitle or core question (max 8 words, in English)",
    "language": "typescript / sql / bash / javascript",
    "codeSnippet": "3-7 short lines of realistic code, each at most 34 characters (if type is code, else empty string)",
    "takeaways": [
      { "tag": "ROOT CAUSE", "text": "Core insight (max 8 words)", "detail": "Context or impact (max 10 words)" },
      { "tag": "SYSTEM FIX", "text": "Core insight (max 8 words)", "detail": "Context or impact (max 10 words)" },
      { "tag": "GOLDEN RULE", "text": "Core insight (max 8 words)", "detail": "Context or impact (max 10 words)" }
    ],
    "comparison": {
      "beforeLabel": "Naive / Bottleneck",
      "beforeText": "One request at a time",
      "afterLabel": "Optimized Architecture",
      "afterText": "A bounded number of requests",
      "metric": "Leave empty unless a real measurement was supplied"
    }
  }
}
`;

  async function tryFreeFallback() {
    if (!env.OPENROUTER_API_KEY) return null;
    const client = new OpenAI({ apiKey: env.OPENROUTER_API_KEY, baseURL: 'https://openrouter.ai/api/v1', timeout: 60000, maxRetries: 0 });
    for (const model of ['google/gemma-4-26b-a4b-it:free', 'google/gemma-4-31b-it:free']) {
      try {
        logEvent('info', 'ai.free_fallback', { model, stage: 'ai.generate' });
        const completion = await client.chat.completions.create({
          model, max_tokens: 3000, reasoning: { enabled: false },
          messages: [{ role: 'system', content: systemInstruction }, { role: 'user', content: userPrompt }],
          response_format: { type: 'json_object' }
        });
        logEvent('info', 'ai.free_response', { model: completion.model || model, errorCode: completion.choices[0]?.finish_reason });
        return normalizeGeneratedDraft(safeJsonParse(completion.choices[0]?.message?.content), { topic, language, modelUsed: 'OpenRouter free · ' + (completion.model || model) });
      } catch (error) {
        logEvent('warn', 'ai.free_fallback_failed', { model, message: error.message });
      }
    }
    return null;
  }
  if (provider === 'openrouter') {
    return await tryFreeFallback() || { ...getFallbackDraft({ topic, language, level, profile, style }), warning: 'OpenRouter free generation is unavailable. Saved drafts remain usable.' };
  }

  // Path A: OpenAI ChatGPT
  if (provider === 'openai') {
    const openai = getOpenAIClient();
    if (!openai) {
      console.warn('[AI] OPENAI_API_KEY is missing. Using template fallback.');
      return {
        ...getFallbackDraft({ topic, language, level, profile, style }),
        warning: 'OpenAI is not configured. This template is a preview only and cannot be published.'
      };
    }

    try {
      const model = aiConfig.openaiModel || 'gpt-4o';
      console.log(`[AI] Generating post with OpenAI model: ${model}`);
      const completion = await openai.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.7
      });

      const parsed = safeJsonParse(completion.choices[0].message.content);
      return normalizeGeneratedDraft(parsed, { topic, language, modelUsed: `OpenAI ${model}` });
    } catch (error) {
      console.error('OpenAI generation failed:', error.status || 'request failed');
      const fallback = getFallbackDraft({ topic, language, level, profile, style });
      return {
        ...fallback,
        warning: `OpenAI API call failed: ${error.message}. Returned template preview.`
      };
    }
  }

  // Path B: Google Gemini
  const ai = getGeminiClient();
  if (!ai) {
    const free = await tryFreeFallback();
    if (free) return free;
    console.warn('[AI] GEMINI_API_KEY is missing. Using template fallback.');
    return {
      ...getFallbackDraft({ topic, language, level, profile, style }),
      warning: 'Gemini is not configured. This template is a preview only and cannot be published.'
    };
  }

  const candidateModels = getGeminiModels(aiConfig.geminiModel);

  let lastError = null;
  for (const model of candidateModels) {
    try {
      logEvent('info', 'ai.attempt', { stage: 'ai.generate', model });
      const response = await ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json'
        }
      });

      const parsed = safeJsonParse(response.text);
      logEvent('info', 'ai.completed', { stage: 'ai.generate', model });
      return normalizeGeneratedDraft(parsed, { topic, language, modelUsed: `Gemini ${model}` });
    } catch (error) {
      logEvent('warn', 'ai.fallback', { stage: 'ai.generate', model, message: error.message, errorCode: error.status || error.code });
      lastError = error;
    }
  }

  const free = await tryFreeFallback();
  if (free) return free;
  console.error('All Gemini candidate models failed.');
  const fallback = getFallbackDraft({ topic, language, level, profile, style });
  return {
    ...fallback,
    warning: `Gemini API call failed: ${lastError?.message}. Returned template preview.`
  };
}

// Backward-compatible alias
export const generatePostWithGemini = generatePostWithAI;

function getFallbackDraft({ topic, language, level, profile, style = {} }) {
  const isArabic = language === 'AR';
  const endingStyle = style.endingStyle || 'strong_conclusion';
  const includeGithub = style.includeGithubInComment === true;

  if (isArabic) {
    const ending = endingStyle === 'strong_conclusion'
      ? 'الحل مش دائماً إنك تدفع أكتر لـ AWS. الحل إنك تفهم الـ Bottleneck الحقيقي وتعالجه في الـ Code والـ Database أولاً.'
      : 'إيه أكتر Performance Bottleneck قابلته في شغلك وكان حله مجرد سطر واحد؟';

    return {
      success: true,
      isMock: true,
      topic,
      language: 'AR',
      hook: 'أغلب المشاكل في الـ Backend مش بتتحل بسيرفرات أكبر، بتتحل بكود أحسن.',
      postText: `أغلب المشاكل في الـ Backend مش بتتحل بسيرفرات أكبر، بتتحل بكود أحسن.

أول ما الـ API يبدأ يستجيب ببطء مع ضغط الترافيك، أول حل بيخطر على البال: "نزود RAM أو نعمل Horizontal Scaling لسيرفرات جديدة".

بس لما تعمل Profiling حقيقي، بتكتشف 3 أسباب شائعة:

1. الـ N+1 Query Problem:
بدل ما تجيب البيانات بـ JOIN أو بـ Query واحد، الـ ORM بيبعت 150 استعلام للـ Database في كل Request.

2. غياب الـ Composite Indexes:
فلترة على أكتر من حقل بدون فهرس مركب بتجبر الـ Database تعمل Full Table Scan على ملايين السجلات.

3. غياب الـ Connection Pooling المناسب:
كل Request بيحاول يفتح TCP Connection جديد للـ Database بدل ما يستغل الـ Pool المفتوح مسبقاً.

${ending}

#backend #softwareengineering #databases`,
      firstCommentText: includeGithub && profile.githubUrl ? `لو حابب تشوف مشاريع عملية بنيتها، تصفح الـ GitHub بتاعي هنا: ${profile.githubUrl}` : '',
      charCount: 980,
      visualCard: {
        type: 'takeaways',
        title: 'Backend Scaling Bottlenecks',
        language: 'sql',
        codeSnippet: '',
        takeaways: [
          'Fix N+1 queries before scaling instances',
          'Add composite indexes for compound filters',
          'Tune database connection pool limits'
        ]
      }
    };
  } else {
    const ending = endingStyle === 'strong_conclusion'
      ? 'Writing clean, atomic primitives will always scale better than throwing hardware at concurrency bugs.'
      : 'What is your most non-standard use case for Redis in production?';

    return {
      success: true,
      isMock: true,
      topic,
      language: 'EN',
      hook: 'Most junior developers think Redis is just for caching.',
      postText: `Most junior developers think Redis is just for caching.

Here is how experienced backend engineers actually leverage it:

1. Distributed Locks (Redlock)
Preventing two background workers from charging the same credit card or modifying inventory simultaneously.

2. Sliding Window Rate Limiting
Protecting critical endpoints using atomic ZADD and ZREMRANGEBYSCORE.

3. Ephemeral Idempotency Keys
Storing deduplication tokens with a 120-second TTL to safely ignore duplicate network retries.

4. Pub/Sub & Lightweight Task Buffers
Handling high-throughput messaging before needing the operational overhead of Kafka.

Caching key-value pairs is merely 10% of Redis's power.
The real superpower is atomic, in-memory concurrency primitives.

${ending}

#backend #systemdesign #softwareengineering`,
      firstCommentText: includeGithub && profile.githubUrl ? `Check out full architectural implementations on my GitHub: ${profile.githubUrl}` : '',
      charCount: 950,
      visualCard: {
        type: 'code',
        title: 'Redis Distributed Locking',
        language: 'typescript',
        codeSnippet: `// Acquire atomic distributed lock with 5s TTL
const acquired = await redis.set(
  \`lock:\${resourceId}\`,
  workerId,
  'NX',
  'PX',
  5000
);

if (!acquired) {
  throw new ConcurrencyConflictError();
}

try {
  await processPayment(resourceId);
} finally {
  await releaseLock(resourceId, workerId);
}`,
        takeaways: []
      }
    };
  }
}

export async function testGeminiConnection() {
  const ai = getGeminiClient();
  const config = loadConfig();
  if (!ai) return { success: false, message: 'GEMINI_API_KEY is not set in .env' };

  const candidateModels = getGeminiModels(config.ai?.geminiModel);

  let lastError = null;
  for (const model of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: 'Ping test. Reply with: OK',
      });
      return { success: true, message: `Connected to Gemini (${model})!`, reply: response.text?.trim() };
    } catch (error) {
      lastError = error;
    }
  }

  return { success: false, message: lastError?.message || 'Gemini connection failed' };
}

export async function generateIdeasWithAI({ count = 5 } = {}) {
  const config = loadConfig();
  const profile = config.profile || {};
  const currentEnv = loadEnv();

  const prompt = `
Generate ${count} practical, easy-to-explain post topic ideas for a ${profile.currentRole || 'Backend/Fullstack'} engineer with stack: ${profile.primaryTechStack || 'Node, PostgreSQL, Docker, Redis'}.
Include a mix of:
- 2 topics in Arabic (العربية التقنية المتخصصة مع المصطلحات الإنجليزية)
- 3 topics in English
Each topic must explain one useful idea with a small example. Avoid invented personal stories and claims of guaranteed performance.

Return strictly a JSON object with an ideas array:
{"ideas": [
  {
    "topic": "...",
    "category": "Backend / Database / System Design",
    "level": "Junior/Mid" or "Mid/Senior",
    "language": "EN" or "AR"
  }
]}
`;

  if (config.ai?.provider === 'openrouter') {
    if (!currentEnv.OPENROUTER_API_KEY) throw new Error('Add the OpenRouter key in Settings first.');
    const client = new OpenAI({ apiKey: currentEnv.OPENROUTER_API_KEY, baseURL: 'https://openrouter.ai/api/v1', timeout: 60000, maxRetries: 0 });
    const response = await client.chat.completions.create({ model: 'google/gemma-4-26b-a4b-it:free', reasoning: { enabled: false }, max_tokens: 2000, messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_object' } });
    const parsed = safeJsonParse(response.choices[0].message.content);
    return parsed.ideas || parsed.topics || [];
  }
  if (config.ai?.provider === 'openai' && currentEnv.OPENAI_API_KEY) {
    const openai = getOpenAIClient();
    const comp = await openai.chat.completions.create({
      model: config.ai?.openaiModel || 'gpt-4o',
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' }
    });
    const parsed = safeJsonParse(comp.choices[0].message.content);
    return Array.isArray(parsed) ? parsed : (parsed.topics || parsed.ideas || []);
  }

  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in Settings');
  }

  const candidateModels = getGeminiModels(config.ai?.geminiModel);

  let lastError = null;
  for (const model of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: { responseMimeType: 'application/json' }
      });
      const parsed = safeJsonParse(response.text);
      return Array.isArray(parsed) ? parsed : (parsed.topics || parsed.ideas || []);
    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(lastError?.message || 'Failed to generate ideas with Gemini');
}

export async function testOpenAIConnection() {
  const openai = getOpenAIClient();
  const config = loadConfig();
  const model = config.ai?.openaiModel || 'gpt-4o';
  if (!openai) return { success: false, message: 'OPENAI_API_KEY is not set in .env' };
  try {
    const completion = await openai.chat.completions.create({
      model,
      messages: [{ role: 'user', content: 'Ping test. Reply with: OK' }],
      max_tokens: 10
    });
    return {
      success: true,
      message: `Connected to OpenAI (${model})!`,
      reply: completion.choices[0].message.content.trim()
    };
  } catch (error) {
    return { success: false, message: error.message || 'OpenAI connection failed' };
  }
}

export async function generatePostWithAI(...args) {
  return withStage('ai.generate', () => generatePostWithAIInternal(...args));
}
