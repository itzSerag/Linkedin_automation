# Ready drafts

Open **Ready drafts** in the dashboard. **Top up to 4 drafts** starts a background refill. The button shows progress and each completed draft appears immediately with its saved visual. Close the tab or restart the app later: the saved drafts remain in `data/posts.json` with `approvalStatus: ready`. A restart interrupts generation that was still running; click top-up again to fill only the remaining slots.

Generating a preview saves it to the queue and starts a top-up automatically. Top-up runs sequentially to limit bursts against free provider quotas. It chooses different topics through the shared selector and balances Arabic/English when alternate mode is selected. Explicitly regenerating a selected topic is still allowed.

**Review saved draft** opens the existing text and image without calling an AI provider. Sending it for approval removes it from the ready list and starts a top-up; the draft record stays in history. Rejected and published records also stay in history, so used topics do not return to the queue. Nothing is published automatically: Telegram approval is still required.

If generation or upload fails halfway through a refill, completed drafts are preserved and the refill stops with a visible error. Existing ready drafts do not depend on model availability. They still need their public image URL to be accessible and the approval/publishing integrations to be working.

Scheduled runs consume a matching ready draft before calling a model, then try topping the queue back up after Telegram delivery. The scheduled refill respects the automation pause setting. GitHub commits the ready drafts to the repository. Dashboard-generated drafts are saved locally; send a selected one through the existing queue workflow, or commit/push local history if you want the entire local queue available to scheduled runs while your PC is off. There is not yet a bidirectional queue/configuration sync.

## Optional free provider

OpenRouter is now the primary provider. Gemini remains an optional provider selection, with Hydrogen → 3.8 Flash → 3.5 Flash when selected. Add an `OPENROUTER_API_KEY` in Settings to try `openrouter/free` after those Gemini attempts fail, or select **OpenRouter · free models only** as the primary provider. The integration tries `google/gemma-4-26b-a4b-it:free` first, then `google/gemma-4-31b-it:free`, with reasoning disabled; it does not add a paid fallback. Model quality, availability, and free quotas vary. No claim is made that every routed model matches Gemini 4.

Create an OpenRouter key at https://openrouter.ai/keys and enter it through the dashboard's password field. For scheduled generation, add the same name as a GitHub Actions secret. Do not commit its value. Live testing confirmed authentication and a small free-model response. Full draft generation is checked separately and can still encounter free-provider limits.

Official provider references:

- OpenRouter free router: https://openrouter.ai/docs/guides/routing/routers/free-router
- Groq free limits (another option, not integrated here): https://console.groq.com/docs/rate-limits

Tests use injected generators and local in-memory post lists. They verify top-up capacity, partial failure persistence, removal from the ready list, and protection against a generator that fails to save. They send no messages or posts.
