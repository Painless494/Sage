# Free-only translation: how it works and what it can and can't guarantee

## The honest guarantee

UNAI's code makes it impossible for translation to *choose* a paid service. It cannot see your Google billing settings, so the hard $0 guarantee also needs one thing from you:

> **The Gemini API key must belong to a Google AI Studio project with NO Cloud Billing account linked.**

Google's terms say that once a billing account is activated, all use of that project's Gemini API becomes a Paid Service. With no billing account, going over the free limit produces an error ("quota exceeded"), never a charge. Check at https://aistudio.google.com (API keys → the key's project). If it shows a billing account, create a new key in a project without one.

## What the code enforces

| Safeguard | How |
|---|---|
| Translation can only use Gemini | `src/translation/freeAi.js` hard-codes the provider. No setting, no fallback. |
| Only Flash-Lite models | `translation_model` accepts only `…flash-lite…` ids; anything else is ignored. Pro and full Flash are never used for translation. |
| Everything else stays on Gemini too | `FREE_ONLY_MODE` (default **on**): even if `/ai provider` was set to OpenAI/Anthropic, every AI call is routed to Gemini, and `/ai provider` refuses paid providers. Set `FREE_ONLY_MODE=false` to opt out. |
| No fallback when the quota runs out | A quota error pauses translation (until midnight Pacific for the daily quota, about a minute for the per-minute one). Members are told when it resumes (shown in their own local time). Nothing switches provider. |
| Own budget before Google's | Translation stops at 90% of `free_tier_daily_requests`, leaving the rest for UNAI's normal answers. |
| Billing advice removed | The old error messages suggested enabling billing or switching provider. They no longer do. |

## Free-tier facts as of now (they change without notice)

- Quota is counted **per project and per model**, and the daily quota resets at **midnight Pacific**.
- Flash-Lite models currently have the most generous free daily quota (reported around 500 requests/day and 10–15 requests/minute); newer full Flash models are far lower (reported around 20/day). Check your own limits on Google's rate-limit page in AI Studio, then tell UNAI: `/translation-settings admin quota free_requests_per_day:<number>`.
- Chat (classifier + answers) and translation share one quota when they use the same model. If your key has a second Flash-Lite model with its own free quota, `/translation-settings admin model name:<id>` gives translation a separate bucket so it can never starve chat. UNAI pauses itself if that model turns out to have no free quota.

## Limits

The full, current list of every limit, what restricts members versus what protects the quota, and the recommended settings are in **`docs/TRANSLATION_LIMITS.md`**. In brief (sized for ~500 free requests a day):

| Limit | Default |
|---|---|
| Per member (reading and writing, each) | 100 / hour, 500 / 24 h: generous guardrails |
| Fair share per member | 25% of the server's daily allocation |
| Server allocation | 60% of the free quota (the rest stays for chat); writing 40% and automatic 20% of that, inside it |
| Per minute, whole bot | 8 (extra requests wait instead of failing) |
| Soft limit / hard stop | 75% / 90% of the quota |
| Length | 1,500 characters per request |

All counters are stored in the database (member ID, time, kind, server; never text), so restarting the bot doesn't reset anyone's limit.

## Saving requests

- One short prompt (about 300 tokens) instead of a long one, and the model answers "LANG: x" only when text is already in the target language.
- **Cache:** the same text into the same language costs nothing the second time (and costs the member nothing). If several people ask for the same message at once, they share a single call.
- Apps → Translate Message, 🌐 reactions and `/translate` all go through the same code, so they share limits and cache. Text that is clearly already in the target language is skipped locally, with no request at all.
- A fresh language costs one extra request, once, to translate UNAI's button/notice wording.
- Very long messages are cut at 1,500 characters rather than burning quota.

## Usage indicator

`/translation-settings admin status` shows: model and whether it shares chat's quota; free quota used today vs your allowance; translations today vs the server cap; cache hits; how many requests were blocked by limits or by quota; whether translation is paused and when it resumes. (UNAI's own tally — Google's AI Studio page is the source of truth.)

## Two things the free tier means for privacy and terms

1. **Google may use content sent through the free tier to improve its products, and human reviewers may read it.** Google's terms say not to submit sensitive, confidential or personal information to unpaid services. Anything members translate (and every AI answer) goes there. Blacklist sensitive channels with `/ai blacklist` — translation honours it. Tell members this once.
2. **Regional terms.** Google's terms have special rules for apps used in the EEA, Switzerland and the UK (earlier versions required paid services there; the current wording changes how data is used instead). If TUN has members there, read the current "Gemini API Additional Terms of Service" or ask someone qualified. I can't give legal advice.

## 🌐 reaction translation

- Discord doesn't allow a private reply to a reaction, so the translation arrives by **DM** (never in the channel). If DMs are closed, nothing is translated and a self-deleting notice appears with no translated text.
- Needs the Message Reactions intent (already requested; not privileged) and **Manage Messages** in each channel for UNAI to remove the member's 🌐 afterwards. Without it, everything works but the reaction stays.
- A reaction can't carry the member's Discord app language, so members without a saved preference receive English; the DM tells them to use `/language`.
- If you don't want any DMs, turn it off: `/translation-settings admin reactions enabled:false`. Apps → Translate Message is unaffected.

## Writing translations (outgoing) and the limits

`/write` and Apps → Reply in their language have their own allowance so they can't use up what reading translations need, and the overall caps still apply: reading and writing together can never exceed 150/day, and the 90% free-quota stop and quota pause stop writing exactly as they stop reading. Back-translate is a separate, explicit request that counts as one more writing translation. Drafts are never cached and never truncated (a too-long draft is refused), and are kept in memory only while the result's buttons are active (5 minutes). When any allowance is reached, the feature stops until that limit resets, and the member is told when.

## Several servers share one free quota

When UNAI is in more than one server, every server draws on the same Gemini free quota. Each server keeps its own translation caps and usage view; the per-minute cap, the 90% budget stop and the quota pause are bot-wide, and the quota settings (`quota`, `model`, `resume`, `limits per_minute`) can only be changed by the bot operator. See `docs/MULTI_SERVER.md`.
