# Translation limits: what restricts members, and what restricts the free quota

Short version: **the shared free Gemini quota is the only real ceiling.** Member limits are now generous guardrails, server limits are derived from the quota instead of being arbitrary, and a safety stop sits before the quota can run out. Nothing can fall back to a paid provider.

## 1. The real constraint (assuming Google's free Flash-Lite limits)

| Limit | Value | Where it comes from |
|---|---|---|
| Free requests per day, whole bot | about **500** (set yours with `/translation-settings admin quota`) | Google, per project and per model; resets midnight Pacific |
| Free requests per minute | about 10–15, shared with chat | Google |
| Free tokens per minute | hundreds of thousands | Google. A translation is roughly 1–2 thousand tokens, so tokens are **never** the bottleneck |
| Usable before our hard stop | 90% = **450 per day**, shared with chat | UNAI's own safety stop |

Everything else below is how those ~450 daily requests are shared out. Check your real numbers on Google AI Studio's rate-limit page; if they differ, tell UNAI once and every cap rescales automatically.

## 2. Is 100 per hour and 500 per day sensible?

As limits, yes: they are now the defaults for both **reading** (Apps → Translate Message, 🌐, `/translate`) and **writing** (`/write`, Reply in their language, Back-translate). But they are not a promise of capacity: the whole bot has ~450 requests a day, so one member using 500 would be more than everything. Nobody will ever *hit* these numbers in normal use, which is the point: they stop being the thing members run into.

What actually protects the shared pool is a **fair share**: no member may use more than **25% of the server's daily translation allocation** (75 a day at the defaults), counted across reading and writing together. That is a share of the real quota, not an arbitrary small number, and it is adjustable (`member_share_percent`, 100 = off). Members who hit it are told why and when it resets.

## 3. The layers, in the order they are checked

| # | Layer | Default | Adjust with `/translation-settings admin limits …` |
|---|---|---|---|
| 1 | Member, reading | 100 / hour, 500 / 24 h | `per_user_hour`, `per_user_day` |
| 1 | Member, writing (`/write`, Reply, Back-translate) | 100 / hour, 500 / 24 h | `write_per_hour`, `write_per_day` |
| 2 | **Fair share** per member per day, all kinds | 25% of the allocation = 75 | `member_share_percent` |
| 3 | Pool: writing | 40% of the allocation = 120 / day | `write_share_percent`, or exact `write_per_server_day` |
| 3 | Pool: automatic translation | 20% of the allocation = 60 / day | `auto_share_percent` |
| 4 | **Server allocation** (reading + writing + automatic together) | 60% of the free quota = 300 / day | `server_share_percent`, or exact `per_server_day` |
| 5 | Per minute, whole bot | 8 / minute. Extra requests **wait up to 20 s** instead of failing | `per_minute` (operator) |
| 6 | **Soft limit** | 75% of the quota (375): automatic translation stops, manual continues | `quota soft_percent` (operator) |
| 6 | **Hard stop** | 90% of the quota (450): all translation pauses until the reset | `quota stop_percent` (operator) |
| 6 | Google says "quota exceeded" | translation pauses until midnight Pacific (about a minute for the per-minute limit) | automatic |
| – | One translation in flight per member; 1,500 characters per request | | `max_chars` |

Writing and automatic counts sit **inside** the server allocation: nothing adds on top of it. Each server has its own allocation, fair shares and counters; the per-minute cap, the soft/hard stops and the quota pause are bot-wide because the quota belongs to your one API key. All counters are stored in the database (member ID, time, kind, server; never text), so a restart resets nothing.

### Which feature uses which limits

| Feature | Member pool | Counts toward | Notes |
|---|---|---|---|
| Apps → Translate Message | reading | allocation, fair share | cached repeats cost nothing |
| 🌐 reaction | reading | allocation, fair share | DM delivery; same cache |
| `/translate text` / `message` | reading | allocation, fair share | |
| `/write` | writing | writing pool, allocation, fair share | never cached (privacy) |
| Reply in their language | writing | same as `/write` | |
| Back-translate | writing | same as `/write`, one extra request, only when pressed | |
| Conversation / batch translation | not built (assessment only) | | design in `docs/CONVERSATION_TRANSLATION_ASSESSMENT.md` |
| Automatic translation | **none exists**; the "automatic" pool and the soft limit are in place so it can never crowd out manual translation when it is added | | |
| UNAI's button/notice text in a member's language | n/a | 1 request per language, ever (cached forever) | can be switched off; failing languages back off |
| AI answers and the classifier (chat) | n/a | the same free quota, but outside the translation allocation | the 40% not allocated to translation, plus the last 10% below the hard stop, stay for chat |

Before this change: reading 4/hour and 10/day, writing 6/hour and 15/day, server 150/day (50 writing), 4/minute with failures, hard stop 90%. Existing servers are upgraded once, and **only values still exactly at those old defaults are raised**, so a limit an admin set on purpose is kept.

## 4. How the free quota is protected, step by step

1. Every translation first checks the quota guard: quota pause, hard stop, then (for automatic only) the soft limit.
2. Then the member's own limits, the fair share, the per-minute cap, the pool caps and the server allocation.
3. A slot is reserved **before** the AI call and refunded if the call fails on our side.
4. Only Gemini Flash-Lite can be used; there is no provider setting and no fallback. If the quota guard says no, the member is told when translation resumes, and nothing else is tried. `FREE_ONLY_MODE` keeps even a stored "openai" or "anthropic" setting from being used.
5. The one prerequisite you control: the API key must belong to a Google project **with no billing account** (see `docs/FREE_TIER.md`).

## 5. How requests are saved (what costs nothing)

| Technique | Status |
|---|---|
| Cache: the same text into the same language is reused (memory only, 6 h) | existing |
| Same message requested by several members at once = one request | existing |
| **Local same-language check:** text clearly already in the target language (English, German, French, Spanish, Portuguese, Italian, Dutch) makes no request. Conservative: needs 6+ words and a clear lead; unsure means it asks the AI | **new** |
| Language detection is free: it happens inside the translation request, never as a separate one | existing |
| **Per-minute cap waits a few seconds instead of failing** (fewer retries, fewer failed attempts) | **new** |
| Menus, settings, `/language`, `/translation-settings`, `/help`: **no AI at all** | confirmed by tests |
| Interface-text localisation: once per language ever, can be switched off (`quota localize_ui:off`), failing languages retry after 10 min, then 1 h, 6 h, 24 h instead of every 10 min | **improved** |
| Back-translate and Another language only on an explicit press | existing |
| Over-long text is cut at 1,500 characters; drafts over the limit are refused | existing |
| Conversation batching: one request for a whole conversation instead of one per message | recommended, not built (see the assessment document) |
| Manual translation takes priority over automatic: automatic stops at the soft limit and has its own small pool | **new** |

## 6. Recommended settings

At the defaults, with ~450 usable requests a day: translation can use up to 300, so if chat uses about 150 a day everything fits. If members hit the fair share often and the quota has room, raise `member_share_percent` (to 40–50) before anything else. If chat uses more than ~150, lower `server_share_percent`.

To get substantially more free capacity at no cost, give translation **its own Flash-Lite model** (`/translation-settings admin model`): Google counts quota per model, so translation then has its own daily allowance and can no longer eat into chat. If you do, translation's budget is no longer shared with chat, so you can raise `server_share_percent` to about 90.

## 7. Seeing it work

`/translation-settings admin status` shows: quota used today against the soft limit and hard stop, the state (🟢 normal / 🟠 constrained / ⛔ stopped / ⏸️ paused with the resume time), this server's allocation and writing/automatic usage, every per-member limit, and the requests avoided today (cache hits, already-in-language skips) and blocked (by limits, by quota). Members see their own usage and fair share in `/translation-settings view`.
