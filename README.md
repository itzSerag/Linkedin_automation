# LinkedIn Growth Studio

A local React dashboard and Node.js API for drafting, previewing, and publishing LinkedIn posts, with a GitHub Actions workflow for scheduled publishing.

## Run locally

Requires Node.js 22 or later.

From the project root:

```bash
npm run dev
```

Open `http://localhost:3000`. The Vite frontend proxies API and media requests to the Node server on port `3001`.

Other commands:

- `npm run build` builds the React frontend into `frontend/dist`.
- `npm run server` starts the Node server and serves `frontend/dist` when it has been built.
- `npm run client` starts only the Vite frontend; it expects the API server on port `3001`.

## Scheduled publishing

GitHub Actions is the sole scheduled runner. The local server does not start a second timer. The schedule is defined in `.github/workflows/daily-post.yml` using UTC; edit that workflow to change the run time. The **Automated Publishing** setting in the dashboard enables or pauses the workflow’s publishing pipeline.

Workflow runs share a concurrency group, and the pipeline skips scheduled runs when automation is disabled, LinkedIn is disconnected, or the AI provider only returns fallback text. Fallback text remains available as a preview and cannot be published.

The workflows need LinkedIn, AI provider, Cloudinary, and Telegram credentials configured as GitHub repository secrets. Cloudinary and Telegram are required for approval publishing. They commit updated post history, ideas, and language rotation back to the repository. Commit and push `config.json` after changing the persona, writing prompt, or visual preferences if you want scheduled posts to use them.

## Project layout

```text
src/
  server.js               Express API and local static serving
  config.js               JSON and environment persistence
  services/
    gemini.js             Gemini/OpenAI generation and connection checks
    scheduler.js          Shared scheduled and manual post pipeline
    linkedin.js           OAuth and LinkedIn publishing
    visualCard.js         Post image generation
    cloudinary.js         Image upload and local fallback
    telegram.js           Notifications
  scripts/cli-post.js     GitHub Actions entry point
  public/media/           Generated local media files
frontend/
  src/                    React dashboard and components
data/
  ideas.json              Topic idea bank
  posts.json              Post history and engagement metrics
  inspiration.md          Imported reference posts
.github/workflows/
  daily-post.yml          Scheduled GitHub Actions runner
```

The older standalone HTML files under `src/public` are no longer served as a dashboard fallback; the React app is the active UI.

## Telegram approval publishing

The scheduled workflow creates a visual post draft, commits it to data/posts.json, and then sends the image and full post text to Telegram. LinkedIn publishing starts only after you press **Approve & publish**. **Reject** records the decision without publishing.

The public Telegram receiver is separate from the dashboard API. Use the Cloudflare Worker below to receive clicks while your PC is off, without a VPS. An optional Node receiver remains available through `npm run start:webhook`.

### Deploy without a VPS

1. Create a Cloudflare account and open Workers & Pages. Create a Worker, then replace its code with `worker/index.js` and deploy. No dependencies or build command are needed. Alternatively, from `worker/`, use `npx wrangler deploy` with the provided `wrangler.jsonc`.
2. In the Worker's Settings → Variables and Secrets, add the variables listed below. Store bot tokens, dispatch tokens, webhook secrets, and signing secrets as encrypted secrets. `PORT` is only needed for the optional Node receiver.
3. Push these workflows to the GitHub default branch and configure the repository's Actions secrets listed below.
4. Set `TELEGRAM_WEBHOOK_URL` in your local `.env` to `https://<worker-name>.<your-subdomain>.workers.dev/api/telegram/webhook`. Set the matching bot token and webhook secret locally, then run `npm run setup:telegram-webhook` after installing project dependencies. The setup script also requires the receiver configuration values listed below.
5. Trigger the daily workflow with automation enabled to receive a draft. Reject it first; then generate another draft and approve it when you are ready for a real LinkedIn publication.

The Worker stores no post data and needs no database. GitHub Actions retains the schedule and writes the JSON files. Keep the Worker's `APPROVAL_SIGNING_SECRET` identical to the GitHub Actions secret.

Configure these environment variables on that service:

- PORT
- TELEGRAM_BOT_TOKEN
- TELEGRAM_CHAT_ID (use your private chat with the bot)
- TELEGRAM_WEBHOOK_SECRET
- APPROVAL_SIGNING_SECRET
- GITHUB_DISPATCH_TOKEN
- GITHUB_REPOSITORY as owner/repository
- GITHUB_DEFAULT_BRANCH if the default branch is not main

Use a fine-grained GitHub token restricted to this repository with Actions: write permission. The service uses it only to dispatch the approval workflow. The approval signing secret must also be saved as the GitHub Actions secret APPROVAL_SIGNING_SECRET; this lets the workflow reject manual or unsigned approval runs.

The GitHub repository also needs these Actions secrets:

- TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, APPROVAL_SIGNING_SECRET
- LINKEDIN_ACCESS_TOKEN, LINKEDIN_MEMBER_ID
- GEMINI_API_KEY (and OPENAI_API_KEY if OpenAI is selected)
- CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET

For dashboard-created drafts, give the local GitHub token Actions: write and Contents: read permissions. The dashboard refreshes post states from GitHub before showing history or generating a queued post. Add GITHUB_DISPATCH_TOKEN, GITHUB_REPOSITORY, and GITHUB_DEFAULT_BRANCH to the local dashboard .env as well. The dashboard sends the draft to the queue-post.yml workflow; the workflow saves it and sends it to Telegram.

After the public service is running, set TELEGRAM_WEBHOOK_URL to its full HTTPS callback URL, for example https://your-service.example/api/telegram/webhook, then run npm run setup:telegram-webhook.

Run Telegram chat ID auto-detection before setting the webhook. Telegram webhooks and getUpdates polling cannot be used at the same time. Never commit .env or any token values.

### Delivery plan

1. Reliability: require a saved visual, persist approval before publishing, serialize workflow writes, and stop automatic retries when LinkedIn's result is unclear.
2. Activation: deploy the webhook, configure secrets, push the workflows, and exercise reject and approve using a real preview. Approval publishes immediately; the schedule prepares drafts.
3. Creative controls: expose the writing brief, tone, humor, forbidden phrases, and visual content together in the editor. Changes after approval must require a new approval.
4. Dashboard: migrate the existing custom UI primitives to shadcn/ui and apply the bright editorial design across draft editing, history, and settings.
5. State visibility: add an explicit GitHub history refresh so the local dashboard reflects workflow results. Until then, pull repository changes to refresh local post history; GitHub's JSON files are the authoritative workflow state.

The current visual renderer produces PNG images with layouts for code, comparisons, and takeaways. Animated media and carousels are future work. New visuals alone cannot guarantee engagement.
