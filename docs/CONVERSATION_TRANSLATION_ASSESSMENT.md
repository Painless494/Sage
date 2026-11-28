# Assessment: conversation-based translation ("catch up")

Status: **assessment only — nothing in this document has been built.** You asked for a feasibility check first.

## Verdict

The goal (follow foreign-language conversations without per-message translation, without DMs, without public posts, without channel setup, within free quota) is **mostly achievable**, but not in the "automatic" form originally imagined. Discord does not allow the automatic part. The best fit is **on-demand catch-up**: one command or one long-press that translates a whole stretch of conversation in a single private reply.

## What Discord does not allow

| Wish | Reality |
|---|---|
| Send a member a private (ephemeral) message on their own | Impossible. Ephemeral messages exist only as a reply to an interaction (command, button, menu) the member started. |
| Know what a member is currently viewing or has read | Impossible. Bots can't see read state or what's on someone's screen. |
| Notify a member privately without DMs | No such channel. |
| One-tap access with no clutter at all | A public message with a button is the only always-visible entry point, and you ruled out channel clutter. |

So UNAI can't "prepare a panel and push it". It can only make fetching one very quick and cheap when the member asks.

## Recommended design

**Entry points (both private, both ephemeral, both work on mobile):**
1. **`/catchup`** — translates the recent conversation in the current channel. Options: *new since my last catch-up* (default), *last 30 minutes*, *last 20 messages*, different channel, different language.
2. **Apps → "Translate conversation from here"** — long-press the first message you want to read from; UNAI translates it and everything after it (up to the cap). This is the best mobile experience and needs no typing.

**How a request works (one AI call for the whole batch):**
1. UNAI fetches the recent messages live from Discord at that moment. **No background listening and no stored message text.** The member only ever receives messages they can already read (their own channel permissions are checked).
2. Offline (no AI): drop bots, empty/attachment-only messages and UNAI's own replies; guess each line's language with the existing offline detector; drop lines clearly in a language the member understands.
3. Group consecutive messages by the same speaker (within ~2 minutes) into one turn, and split into separate conversations at long gaps or at reply chains. Keep the original order and label each turn with the speaker's display name.
4. Send **one** request containing all remaining turns (capped at about 3,000 characters / 40 turns) and receive the translated turns back.
5. Show a private, paginated panel: speaker, original time, translation; buttons *Next*, *Translate newer messages*, *Change language*.

**"Newer messages since last time":** stored as a message ID per member per channel (an ID only, no content). That is the entire state.

## Free-quota economics

The scarce free resource is **requests per day** (about 500 on Flash-Lite, shared with chat), not tokens. Batching is exactly what saves it: translating a 30-message conversation one message at a time costs 30 requests; as a batch it costs **1**. Proposed protections, reusing what exists:
- Same free-only gateway, locked to Gemini Flash-Lite, quota pause until reset, 90% budget stop.
- A separate, smaller allowance for catch-ups (suggest 40% of the server's daily translation budget) so they can't crowd out single-message translations; per-member limit around 3 per hour.
- Per-message result cache in memory (hashed key, hours-long expiry): overlapping catch-ups only send messages not already translated.
- Same hard cap on characters; older messages are dropped first.

**Background detection is not needed and I recommend against it.** Detecting language is free offline and takes microseconds at request time, so there is nothing to gain from scanning every message continuously — and it would mean UNAI reading and processing every channel all day. Not doing it also removes the "pause automatic translation" setting entirely, because nothing automatic exists.

## Privacy and risk (the important part)

1. **Free-tier data use.** Google's terms say content sent through the free tier may be used to improve its products and read by human reviewers, and advise against sending confidential information. A catch-up sends whole conversations, which is a much larger amount of potentially sensitive discussion than single messages. Strong recommendation: eligible channels = not blacklisted **and** visible to ordinary members; channels private to government or assembly-restricted roles should be excluded unless you explicitly allow them. I would make that the default.
2. **Other people's messages.** Members whose messages get translated can't opt out. Worth telling members once.
3. **Regional terms.** Same EEA/Switzerland/UK caution as in `docs/FREE_TIER.md`.
4. Everything else carries over: blacklists, lockdown, `translation_enabled`, no attachments read, mentions disabled, nothing stored.

## Effort and quality notes

- Roughly: one new service (fetch, filter, group, batch prompt, parse), one command, one context-menu command, one small table for the catch-up cursor, tests. Estimated at about the size of the reaction feature.
- Quality caveat: the offline language guess is reliable for non-Latin scripts and good for long-ish German/French/Spanish/Portuguese lines, weaker on very short messages ("ok", "si", "ja"). Short ambiguous lines would be kept and sent rather than dropped, trading a few tokens for not missing anything.
- Honest limit: it translates what's been said when you ask. It will not make a channel read as if it were already in your language.

## What I need from you to build it

1. OK with on-demand `/catchup` + "Translate conversation from here" instead of automatic?
2. Should channels hidden from ordinary members be excluded by default (my recommendation)?
3. A separate "languages I understand" list (e.g. English + German) so those lines are skipped? This adds one setting.
4. Do you want the optional 🌐 hint idea (UNAI adds a small 🌐 to foreign-language messages as a visible cue)? I recommend **no**: it's channel clutter, and it needs the bot to scan every message.
