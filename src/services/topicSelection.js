import fs from 'node:fs';
import path from 'node:path';
import { rootDir } from '../config.js';
import { logEvent } from './logger.js';

const historyPath = path.join(rootDir, 'data', 'draft-history.json');
export const normalizeTopic = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const starterTopics = [
  'Why an API request needs a timeout', 'How to name an error so debugging is easier',
  'When a database index helps and when it adds work', 'Why retries need a limit and idempotency',
  'One useful Docker health check', 'How pagination keeps an API response small',
  'A small example of input validation', 'What happens when a cache entry expires',
  'Keeping secrets out of application logs', 'Why a background job should be safe to run twice',
  'A simple trade-off between SQL joins and extra API calls', 'How a unit test makes a bug easier to explain'
];

export function loadDraftHistory() {
  if (!fs.existsSync(historyPath)) return [];
  const history = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
  if (!Array.isArray(history)) throw new Error('Draft topic history is invalid. Repair it before generating another post.');
  return history;
}

export function selectTopic({ ideas = [], posts = [], history = [], language = 'EN', topicOverride, allowOtherLanguage = false }) {
  if (topicOverride?.trim()) {
    const idea = ideas.find(i => normalizeTopic(i.topic) === normalizeTopic(topicOverride) && i.language === language);
    return { topic: topicOverride.trim(), language, ideaId: idea?.id || null, source: 'explicit' };
  }
  const blocked = new Set([...posts, ...history].map(p => normalizeTopic(p.topic)));
  // Used ideas remain excluded even if their post was archived or has a different topic label.
  const candidates = ideas.filter(i => i.status === 'pending' && !blocked.has(normalizeTopic(i.topic)));
  const idea = candidates.find(i => i.language === language) || (allowOtherLanguage ? candidates[0] : null);
  if (idea) return { topic: idea.topic, language: idea.language || language, ideaId: idea.id, source: 'idea_bank' };
  const topic = starterTopics.find(t => !blocked.has(normalizeTopic(t)));
  if (!topic) throw new Error('All available topics have already been drafted. Add new ideas in the Idea Bank.');
  return { topic, language, ideaId: null, source: 'starter_rotation' };
}

export function chooseTopic(options) {
  const selected = selectTopic({ ...options, history: loadDraftHistory() });
  // Reserve synchronously before any AI/network await, so concurrent previews choose different topics.
  rememberDraft(selected);
  logEvent('info', 'topic.selected', { source: selected.source, language: selected.language, ideaId: selected.ideaId });
  return selected;
}

export function rememberDraft({ topic, language, ideaId }) {
  const records = [{ topic, language, ideaId, createdAt: new Date().toISOString() },
    ...loadDraftHistory().filter(item => normalizeTopic(item.topic) !== normalizeTopic(topic))].slice(0, 200);
  const temporary = historyPath + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(records, null, 2));
  fs.renameSync(temporary, historyPath);
}

export function releaseFailedTopic(topic) {
  const records = loadDraftHistory().filter(item => normalizeTopic(item.topic) !== normalizeTopic(topic));
  const temporary = historyPath + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(records, null, 2));
  fs.renameSync(temporary, historyPath);
}
