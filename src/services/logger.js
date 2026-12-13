import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const logContext = new AsyncLocalStorage();
const logDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../logs');
const logFile = path.join(logDir, 'app.jsonl');
const allowed = new Set(['requestId', 'postId', 'stage', 'model', 'durationMs', 'status', 'message', 'method', 'route', 'source', 'language', 'ideaId', 'errorCode']);

export function redact(value) {
  let text = String(value ?? '').replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
    .replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot[REDACTED]')
    .replace(/https?:\/\/[^\s"']+/g, '[URL]');
  for (const [key, secret] of Object.entries(process.env)) {
    if (/TOKEN|SECRET|API_KEY|PASSWORD/i.test(key) && secret?.length >= 6) text = text.split(secret).join('[REDACTED]');
  }
  return text.slice(0, 800);
}

export function logEvent(level, event, fields = {}) {
  const record = { time: new Date().toISOString(), level, event, ...(process.env.GITHUB_RUN_ID ? { requestId: 'workflow:' + process.env.GITHUB_RUN_ID } : {}), ...logContext.getStore() };
  for (const [key, value] of Object.entries(fields)) {
    if (allowed.has(key) && value != null) record[key] = typeof value === 'number' ? value : redact(value);
  }
  const line = JSON.stringify(record);
  console.log(line);
  try {
    fs.mkdirSync(logDir, { recursive: true });
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5 * 1024 * 1024) {
      const old = logFile + '.1';
      fs.rmSync(old, { force: true });
      fs.renameSync(logFile, old);
    }
    fs.appendFileSync(logFile, line + '\n');
  } catch { console.error('Could not write diagnostic log.'); }
  return record;
}

export async function withStage(stage, work, fields = {}) {
  const start = Date.now();
  logEvent('info', 'stage.started', { stage, ...fields });
  try {
    const result = await work();
    logEvent('info', 'stage.completed', { stage, ...fields, durationMs: Date.now() - start });
    return result;
  } catch (error) {
    logEvent('error', 'stage.failed', { stage, ...fields, durationMs: Date.now() - start, message: error.message, errorCode: error.code || error.status });
    throw error;
  }
}

export function requestLogging(req, res, next) {
  if (req.path === '/api/logs') return next();
  const requestId = randomUUID();
  const started = Date.now();
  req.requestId = requestId;
  res.setHeader('X-Request-ID', requestId);
  const json = res.json.bind(res);
  res.json = data => {
    if (data?.error) {
      logEvent('error', 'request.error', { requestId, route: req.path, message: data.error });
      return json({ ...data, requestId });
    }
    return json(data);
  };
  logContext.run({ requestId }, () => {
    logEvent('info', 'request.started', { method: req.method, route: req.path });
    res.on('finish', () => logEvent(res.statusCode >= 400 ? 'error' : 'info', 'request.completed', {
      requestId, method: req.method, route: req.path, status: res.statusCode, durationMs: Date.now() - started
    }));
    next();
  });
}

export function readLogs(limit = 100) {
  if (!fs.existsSync(logFile)) return [];
  return fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-Math.min(200, Math.max(1, limit)))
    .flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
}

process.on('uncaughtExceptionMonitor', error => logEvent('error', 'process.failed', { message: error.message, errorCode: error.code }));
