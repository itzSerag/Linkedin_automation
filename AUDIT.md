# Project audit — 4 December 2026

Reviewed the active React dashboard, API routes, JSON persistence, generation service, image renderer and upload, LinkedIn integration, Telegram receivers, and GitHub workflows. Legacy `src/public` dashboard files are not the active interface.

## Confirmed issues addressed

| Issue | Change |
| --- | --- |
| Settings rejected the editorial style offered by the UI | Added editorial to API validation |
| Writing prompt demanded personal production stories without supporting facts | Replaced it with simple, factual writing rules and explicitly labeled examples |
| Prompt examples suggested invented performance measurements | Removed those examples and retained factual constraints with custom directions |
| Custom prompt removed the default language, honesty, and visual instructions | Custom directions now extend the shared rules |
| Humor and simple wording were not explicit controls | Simple wording is the default; Settings offers light humor or no jokes |
| OpenAI idea generation requested an array with JSON-object mode | Prompt now requests an object containing an ideas array |
| OpenAI connection check used a different model from the selected model | Connection check uses the selected model |
| Post length validation differed between generation and approval | Shared 3,000-character guard and editor limit |
| Telegram HTML escaping inflated review size and combined comments could exceed limits | Send plain post text and the first comment separately; bounded request timeouts |
| Telegram delivery failure left a pending draft with no scheduled recovery | A later daily run resends the saved pending draft instead of generating another |
| Connect LinkedIn opened JSON; OAuth state was not checked | Redirect to LinkedIn and bind the callback to an expiring HttpOnly state cookie |
| OAuth could report success after credential persistence failed | Require complete account data and a successful credential save |
| Manual pipeline could ignore an explicit language | Honor valid language overrides |
| Preview drafts lost idea IDs | Keep the idea association when choosing a topic, including matching a selected idea |
| Local history retained obsolete approval states after Actions published | Refresh workflow post states from GitHub with a Contents: read token; preserve newer local metrics |
| Analytics included unpublished drafts | Filter analytics to published posts |
| Editorial accent control was ignored | Use the selected theme accent |
| Old, unreachable renderers contained invented measurement fallbacks | Removed the old renderers; keep three content-dependent editorial layouts |
| Visual headings used categories randomly derived from palette | Use a neutral label unless a category is supplied |
| Long code could spill out of its card | Bound displayed code length |
| Frontend loaded charts on first load | Lazy-load analytics; initial bundle reduced from roughly 714 KB to 324 KB |
| Lint scanned installed dependencies | Limit lint to application source; remove unused imports |
| Dependency audit reported a high-severity ws issue | Updated the transitive dependency within its allowed range; audit reported zero vulnerabilities |
| Arbitrary environment keys and multiline values could enter settings persistence | Allowlist credential updates and reject multiline values |

## Checks performed

- Four regression tests pass: post validation, prompt rules, real PNG rendering for three layouts, mocked Telegram review delivery.
- Frontend production build passes.
- Frontend lint passes with four remaining React development warnings about effect-driven form loading and mixed component/helper exports.
- JavaScript syntax and Git whitespace checks pass.
- Inspected a rendered visual sample. These are static PNGs whose content, layout, and accent change with each post. Animation is not required for the present image publishing flow.
- Local server starts. HTTP integration checks timed out in this execution environment, so API behavior has not been declared verified end to end.

## Remaining activation and limitations

- Deploy the Cloudflare Worker and configure matching Telegram/GitHub secrets. It has not been deployed.
- Real AI, Cloudinary, Telegram, and LinkedIn calls were not made during these checks. They still require a controlled integration run. No LinkedIn post was published.
- GitHub Actions must allow repository writes. The local dashboard token needs Actions: write plus Contents: read; the Worker token needs Actions: write only.
- GitHub history refresh updates posts; persona, ideas, prompts, and local metrics still need commit/push to become inputs to scheduled runs. There is no automatic bidirectional configuration sync.
- JSON storage assumes the workflows' shared concurrency group. GitHub concurrency is not a durable queue for arbitrarily many simultaneous dispatches. Keep one outstanding post and inspect failed/cancelled runs.
- An interrupted publish or unclear LinkedIn response needs manual reconciliation before another post can publish. This deliberately avoids blind retries.
- The UI currently uses local custom primitives, not an installed shadcn component system. A full shadcn migration remains a separate UI milestone.
- Prompt instructions improve wording but cannot guarantee output quality or engagement. Telegram review remains the final content check.
