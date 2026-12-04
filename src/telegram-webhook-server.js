import express from 'express';
import { loadEnv } from './config.js';
import { handleTelegramApprovalWebhook } from './services/telegramApprovalWebhook.js';

const app = express();
const env = loadEnv();
const port = Number(env.PORT || 3000);

app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
app.get('/health', (req, res) => res.json({ ok: true }));
app.post('/api/telegram/webhook', handleTelegramApprovalWebhook);

app.listen(port, '0.0.0.0', () => {
  console.log('Telegram approval webhook is listening on port ' + port + '.');
});