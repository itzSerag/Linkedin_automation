import { fillReadyDrafts } from '../services/draftPool.js';
import { loadConfig } from '../config.js';
if (!loadConfig().automation?.enabled) {
  console.log('Scheduled refill skipped: automation is paused.');
  process.exit(0);
}
const result = await fillReadyDrafts();
console.log(JSON.stringify({ event: 'draft.refill_finished', ...result }));
// A provider outage must not turn successful delivery of an existing draft into a failed daily run.
if (result.error) console.log('Refill paused; existing drafts remain saved.');
