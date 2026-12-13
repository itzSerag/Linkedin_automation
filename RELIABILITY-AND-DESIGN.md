# Reliability and post design — 12 December 2026

## Confirmed causes

- Preview and scheduled generation each had a hard-coded default topic when no matching idea was available.
- Preview selected the first pending idea repeatedly. Ideas were only consumed on publication, so regeneration/rejection could select the same topic again.
- Preview and schedule had separate selection rules. The shared selector now excludes normalized topics already present in post history or recent local draft attempts, plus used ideas. An explicit user-selected topic can still be regenerated intentionally.
- A pending post is deliberately resent instead of replaced. This is approval recovery, not generation of a new post. Reject it to allow the next scheduled draft.
- The previous image was 1200 × 630 with a title on the left and a small panel on the right. It was a cover layout. The new renderer uses 1080 × 1350, large text, and full-width content blocks.
- SVG code previously collapsed whitespace. Code now uses `xml:space="preserve"`; shortened examples are visibly labeled as excerpts.

## Diagnostics now available

- Open **Activity & errors** in the local dashboard. Events update every five seconds.
- `logs/app.jsonl` persists structured events; at 5 MB it rotates to `app.jsonl.1`. Both are ignored by Git. This provides approximately 10 MB of bounded local log storage.
- API errors include a request reference and `X-Request-ID`. Match it to log records for model attempts/fallbacks, upload duration, rendering, GitHub dispatch, and HTTP completion.
- The local `/api/logs?limit=150` endpoint exposes only the structured diagnostic records. It does not return `.env`, post copy, or request bodies.
- Known environment secrets, bearer tokens, bot URLs, and URLs in error messages are redacted; event metadata uses an allowlist. Avoid adding request bodies or raw third-party request objects to logging.
- Workflow scripts emit structured events to GitHub logs. Workflow summaries include the latest 60 records, including fatal script errors.
- Worker source includes callback/configuration/dispatch events and enables Observability in Wrangler. These changes require redeploying the Worker; local logs do not automatically include Cloudflare or GitHub logs.
- Topic attempt history is stored locally in ignored `data/draft-history.json`. It blocks repeat selection before network calls, including simultaneous local previews. Scheduled workflow runs use committed post/idea history. Preview history is not shared across computers.

## Cloudflare storage recommendation

Use R2 for **image files** if reducing provider count is the goal. Keep the current JSON state writer in GitHub Actions during that migration. Replacing JSON state with R2 alone does not solve concurrent writes or approval state transitions.

R2 cannot be enabled by swapping the Cloudinary URL: approval and publishing currently validate Cloudinary URLs. A migration needs a media-provider adapter, upload authentication, an R2 bucket binding, stable public image delivery, and updated URL validation in every approval/publishing entry point. Existing Cloudinary URLs should remain readable for history and pending reviews.

Suggested next architecture:

1. The existing Worker receives authenticated image uploads and writes to a private R2 bucket using a separate upload secret.
2. Public read-only image URLs are served by the Worker, or by a custom domain attached to R2.
3. GitHub Actions remains the sole scheduled writer and publisher. Telegram approval stays mandatory.
4. Compare measured AI, upload, and dispatch durations before claiming a latency improvement. Most of the previously observed delay was AI generation/fallback, not a measured storage bottleneck.

Cloudflare documents that `r2.dev` is a rate-limited development endpoint, and custom domains support production caching: https://developers.cloudflare.com/r2/buckets/public-buckets/

No bucket, billing setting, storage migration, Worker deployment, or live publication was performed in this pass. New portrait cards are code-rendered static PNGs. Animation/carousels are separate publishing formats and should follow a working preview/reject/approve cycle.

## Other recommendations

- Give the user a full step-by-step status (generated, uploaded, queued, delivered, rejected/published), rather than treating a workflow dispatch as delivery success.
- Add an explicit retry-delivery action for pending drafts and a reconciliation action for uncertain publications.
- Add topic/category cooldowns if near-duplicate subjects still occur; current deduplication checks normalized topic text, not semantic similarity.
- Keep simple wording and light humor as defaults. Technical accuracy and user review still take priority over catchy claims.
- Review the portrait samples before deploying the new visual direction. A full shadcn migration remains independent of these fixes.
