# Multilingual Support & Universal Translation — architecture and assessment

Status: implemented. Your original brief asked for a plan before any changes; this document is that plan as built, plus what I could and couldn't verify. Every part can be switched off (see **Safety switches**).

## 1. Design in one picture

```
Member message ─► decisionEngine (unchanged gates: blocked channels, lockdown, injection,
                  cooldown, permissions)
                      │
                      ├─ language lookup (SQLite, 1 row)  ─► response_language | auto
                      ├─ classifier   (+ English rewrite of the question, same call)
                      ├─ answerEngine (+ LANGUAGE block in the prompt; reads English docs,
                      │                writes the answer in the member's language)
                      └─ fixed wording (deferrals, greetings…) ─► i18n cache (translated once, ever)

Long-press / right-click ─► Apps ─► Translate Message ─► private prompt ─► confirm
   ─► limits.reserve ─► translationService (free Gemini only) ─► private, paginated reply
```

Two **independent** settings per member (`member_language_prefs`):

| Setting | Controls | Default |
|---|---|---|
| `response_language` | the language UNAI answers *you* in | `NULL` = auto (match what you write) |
| `translation_language` | default target of Translate Message and `/translate` | `NULL` = your Discord app language, then English |

`/language` sets both by default (so they start identical, as you asked), but `applies_to` lets a member change either alone, and nothing in the code reads one to decide the other.

## 2. Does the existing AI provider handle multilingual conversations without a translation API?

Yes. Gemini Flash-Lite (current default), GPT-4o-mini and Claude all read and write well over 100 languages. So multilingual answering is **not** "translate in → English pipeline → translate out" (which would triple API calls and lose nuance). Instead:

- The classifier already runs on the member's own words, in any language, and now also returns an English rewrite (`search_query_en`) in the same call.
- Retrieval uses that rewrite (and the modern embedding models are multilingual anyway). FAQ keyword matching tries both the original wording and the rewrite.
- The answer model gets a `LANGUAGE` block: write the answer in the member's language (or match theirs in auto mode), read English sources freely, keep role titles / command names / game terms intact, and **every grounding, permission and confidence rule applies identically in every language**.
- Same number of AI calls per question as before. Extra cost is only output length (non-Latin scripts use more tokens).

Fixed wording around answers ("I'm not confident enough…", greetings, button labels) is translated **once per language, in a single call**, stored in `ui_translations`, and served from memory afterwards. English never calls the AI.

## 3. Provider decision (updated: free only)

Translation uses **only Gemini's free tier, Flash-Lite models**, with no paid fallback and no provider setting. The earlier admin option to route translation to OpenAI or Anthropic has been removed. Why LLM-based translation at all (rather than a classic engine): tone, slang, game jargon and the TUN glossary survive far better, and language detection is free in the same call. Google Cloud Translation and DeepL are not used: they need extra credentials and may bill. See `docs/FREE_TIER.md` for the guarantee, its one prerequisite (the API key's project must have no billing account), limits, caching and the usage indicator.

Honest limitation: for low-resource languages (e.g. Hausa, Quechua, Tigrinya) a Flash-Lite model can produce fluent but subtly wrong text. Members see the detected source language so they can sanity-check.

## 4. Cost

$0 by design. The only budget is requests per day on the free tier; see `docs/FREE_TIER.md` for how it is protected (limits, cache, 90% stop, pause until reset).

## 5. Storage and privacy

| Data | Where | Retained |
|---|---|---|
| Two language codes per member (+ Discord ID) | `member_language_prefs` | Until the member runs `/translation-settings reset` (also included in `/backup export`) |
| UNAI's own fixed wording, translated | `ui_translations` | Safe to wipe; regenerates. Contains no member content |
| Original message / translation | Held in memory only: while a prompt is open (max 2 minutes), and in a small hashed, expiring cache (default 6 h, 300 entries, cleared on restart) | Never logged, never written to disk |
| Usage | token counts in `api_usage` (existing) | No content |

- Translations are ephemeral replies, with mentions disabled, so a translated `@everyone` can never ping anyone. UNAI never posts a translation to a channel.
- A member can only translate what they can already see: the context menu works on visible messages; `/translate message` re-checks that the member has View Channel + Read Message History and gives the same answer for "doesn't exist" and "no access".
- Translation respects `/ai blacklist`: messages in UNAI-blocked channels can't be translated unless an admin allows it, and lockdown stops translation too.
- API keys stay in environment variables exactly as before; nothing new is stored in the database. Translation is limited to Gemini's free tier, where Google may use submitted content to improve its products (see `docs/FREE_TIER.md`).
- Message text is sent to your AI provider to be translated. That is inherent to the feature; if a channel should never go to a third party, blacklist it.

## 6. Mobile and desktop behaviour

- **Reaction:** react with 🌐 — translation arrives by DM (reactions can't get private channel replies); see `docs/FREE_TIER.md`.
- **Desktop:** right-click a message → **Apps → Translate Message**.
- **Mobile (iOS/Android):** long-press a message → **Apps → Translate Message**.
- Both use Discord's native message context menu and ephemeral replies ("Only you can see this"). No buttons are added to channels.
- Context-menu commands can't take options, hence the flow: prompt → **Translate to \<your language\>** / **Other language…** (a small form where you type any language) / **Cancel**.
- Ephemeral messages vanish when Discord is restarted or the channel is reloaded; members should copy what they need.
- `/translate text` and `/translate message <link>` cover the same ground from the keyboard.
- Run `npm run deploy-commands` once. No new bot permissions or intents are needed. Global registration can take up to an hour; guild registration (with `DISCORD_GUILD_ID`) is instant.
- Arabic isn't one of Discord's interface languages, so Arabic speakers won't get an automatic default; they pick it once with `/language`.

## 7. How it integrates without disturbing existing behaviour

- Every existing gate (blocked channels, lockdown, `ai_enabled`, injection filter, abuse detection, cooldown, trigger mode, permission levels, document visibility) runs exactly as before and in the same order. Language only changes *what language the reply is written in*.
- The injection pre-filter now also covers the same attempts in German, French, Spanish, Portuguese, Italian, Russian, Turkish and Arabic, so multilingual input can't sidestep it. The answer prompt also refuses override attempts in any language.
- UNAI can explain its own commands in any language: a feature reference is generated from whichever commands are marked `memberFacing`, with admin subcommands excluded.
- **Kill switch:** `/translation-settings admin responses enabled:false` returns UNAI to byte-for-byte its previous prompts and wording (language preferences are kept). `/translation-settings admin toggle enabled:false` turns off Translate Message and `/translate`.

## 8. Known limitations

- In `tagged` trigger mode the classifier is skipped to save requests. It now runs anyway when an offline check (no AI call) says the question probably isn't English, so German/French/Spanish/Portuguese questions get the English rewrite for FAQ search. In the default `hybrid` mode the classifier always runs. FAQ entries can also carry multilingual keywords, which are matched accent-insensitively.
- In auto mode, a very short or ambiguous message ("tax?") is answered in English.
- Replies in a channel are public and in the asker's language by design; other members may not read it. They can use Translate Message on UNAI's reply.
- Escalation posts to the government channel are unchanged (the original question, as written).
- All translation limits are stored in the database and survive restarts.
- Verified with 107 automated checks using stubbed AI and a stand-in database. Live Discord and live Gemini testing is yours to run: `docs/LIVE_TEST_CHECKLIST.md` and `npm run test:live`.

## 9. Files

New: `src/i18n/{languages,uiStrings,i18n,languagePrefs}.js`, `src/translation/{translationService,translateFlow,limits}.js`, `src/engine/botCapabilities.js`, `src/commands/{languageCommand,translateCommand,translateMessageCommand,translationSettingsCommand}.js`, `test/multilingual.test.js`.
Changed: `decisionEngine`, `answerEngine`, `classifier`, `greetingDetector`, `securityMonitor`, `logger` (+ `language` column), `providerManager` (+ per-call provider/maxTokens), the three provider files (`maxTokens`), `configManager` (new defaults), `db` (new tables, migrations), `backupManager/backupCommand`, `helpCommand`, `index`, `deploy-commands`, `aiCommand` (analytics line), `faqManager`/`faqCommand`.
