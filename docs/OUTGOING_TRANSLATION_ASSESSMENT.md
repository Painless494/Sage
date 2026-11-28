# Assessment: outgoing message translation ("write in their language")

Status: **Phase 1 is implemented** (`/write` and Apps → *Reply in their language*, with the three tones, optional Back-translate, and the separate writing allowance of 6/hour, 15/day per member and 50/day server-wide inside the overall 150). **Phase 2 (public posting of attributed translations) is deferred** until Phase 1 has been tested. The assessment below is kept as written.

## Verdict

Feasible, cheap, and fully compatible with the free-only rules. **A basic version already exists:** `/translate text text:<your message> to:German` returns the translation privately (ephemeral), into any supported language, regardless of your saved preferences, through the same free-only gateway, limits, glossary and blocked-channel checks. You can use it today.

What is missing is polish, not capability. Recommended: a small Phase 1 that makes it pleasant, and an optional, off-by-default Phase 2 for posting.

## What Discord does and doesn't allow

| Wish | Reality |
|---|---|
| Put the translation into the member's own message box, ready to send | Impossible. Bots cannot fill or edit a member's composer. Copy and paste (long-press → Copy Text on mobile) is the only route. |
| Post as the member | Not possible without impersonation (a webhook can fake name/avatar). Not recommended; you asked for clear attribution anyway. |
| Multi-line input and a language choice in one step | A slash command option is single-line. A **modal** (pop-up form) gives a multi-line box and works on mobile and desktop. |
| Language picker inside a modal | Depends on the installed discord.js/Discord version. Safe route: pick the language in the slash command (searchable list) and type the message in the modal. |

## Recommended implementation

### Phase 1 — private output (recommended, small)

1. **`/write`** (name open to change)
   - Options: `language` (searchable, any supported language; remembers your last choice), `tone` (optional: *keep as is*, *friendly*, *formal/diplomatic*), `context` (optional: a message link being replied to).
   - Opens a **modal with a large multi-line box**; you type or paste your message.
   - UNAI replies privately with the translation as plain text (easy to copy), plus buttons: **Back-translate** (translates the result back into your language so you can sanity-check German you can't read), **Another language**, and (Phase 2) **Post**.
2. **Apps → "Reply in their language"** (long-press a message)
   - Detects that message's language offline, uses the message itself as **conversational context**, and opens the same modal. The common case needs no language choice at all: long-press their message, type your reply in English, get German. A button changes the language when the guess is uncertain.
3. **Natural, not literal:** the prompt is told it is writing *as the sender*, preserving meaning, tone and intent, adapting idioms and politeness (e.g. German *du/Sie*, Spanish *tú/usted*) to the chosen tone, and keeping the TUN glossary (UNGA, UNSC, SG, MILCOM, FA, IA, MDP, ODP, MMR) untouched. The replied-to message (up to ~500 characters) is the conversational context; it adds tokens, not requests.

Changes versus today's `/translate text`:
- **Outgoing text must never be silently cut.** Today over-long text is truncated with a note, which is wrong for something you're about to send. Outgoing would refuse with "too long, shorten to N characters" instead.
- **No caching of drafts.** Drafts are rarely repeated and can be private; only in-flight sharing remains.
- Tone control, reply context, back-translation, and "last used language".

### Phase 2 — post it as a labelled translation (optional, **off by default**)

An admin switch plus a confirm step: UNAI posts a normal bot message (optionally as a reply to the message being answered):

> 🌐 **Translation from @Anne** (English → German)
> *translated text*
> *Original: …* (included by default so bilingual members and moderators can check it)

Never impersonation; mentions disabled (no @everyone, roles or users pinged). Safeguards I'd require before enabling it:
- The **member** must have Send Messages in that channel and not be timed out (UNAI must not become a way around a mute).
- Bot posts **bypass slowmode** and may bypass AutoMod, so it needs its own tight limit (suggest 5 posts/member/day) and the same blocked-channel, lockdown and length rules.
- Admins can turn it off server-wide at any time.
This is the one part with real abuse potential (laundering rude or spammy text through the bot), which is why I recommend shipping Phase 1 first and deciding on Phase 2 afterwards.

## Free-quota and limits

- Same single gateway: Gemini Flash-Lite only, no paid fallback, quota pause until reset, 90% budget stop. Nothing new can bill.
- One request per translation; back-translation is one more, only when the member presses the button.
- It shares the per-member limits with other translations. Today's default of **4 per hour** is tight for composing (drafts and revisions), so I'd raise the outgoing allowance modestly (e.g. 6/hour, 15/day) and give outgoing its own slice of the server's 150/day (e.g. 50 of 150) so it can't crowd out inbound translation. Admins can tune all of it.

## Privacy, security, terms

- Drafts can be private or sensitive. On the free tier **Google may use submitted content to improve its products and human reviewers may read it** (see `docs/FREE_TIER.md`). Members should be told not to put confidential diplomacy through it.
- Nothing is stored: no drafts, no results. Only counters (member ID + time) as with every translation.
- In blocked channels the command refuses; lockdown and the translation switch apply. The reply-context message is only read if the member can see it.
- Results are ephemeral. Phase 2 posts are public by definition and clearly attributed.
- Regional-terms caution (EEA/Switzerland/UK) applies as before.

## Effort

Phase 1: about the size of the reaction feature (one command, one context-menu command, one prompt, tests). Phase 2: small on top, plus admin settings and tests for the safeguards.

## Decisions I need from you

1. Go ahead with Phase 1 as described (`/write` + "Reply in their language")? Preferred command name?
2. Tone options: just *keep as is / friendly / formal*, or something else?
3. Phase 2: build it now (off by default), build it later, or skip?
4. If Phase 2: include the original text in the public post (my recommendation), and use the 5/day limit?
5. Should outgoing get its own limits (6/hour, 15/day, 50 of the 150 daily) as suggested?
