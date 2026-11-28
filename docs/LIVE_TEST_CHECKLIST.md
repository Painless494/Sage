# Live test checklist (run on your server, with your real Gemini key)

I could not run these myself: my build environment has no Discord connection or AI access. The automated suite (`npm test`, 64 checks, stubbed AI) covers the logic; this list covers what only your live server can prove. Tick each box; anything that fails, tell me exactly what you saw.

**Setup:** update the files, `npm start` (installs and registers commands by itself). Make sure the bot has *Manage Messages* in the channels where you want 🌐 reactions removed. Pick a test channel and a blacklisted test channel.

## A. Free-only safety (do this first)
- [ ] Google AI Studio → your key's project shows **no billing account**.
- [ ] Startup log says `AI mode: FREE-ONLY (Gemini free tier; paid providers blocked)`.
- [ ] `/ai provider value:openai` is refused.
- [ ] `/translation-settings admin status` shows model, free quota meter, limits.
- [ ] `npm run test:live` prints translations; every case shows "✓ terminology preserved" (read the translations too).

## B. Conversations and language detection
- [ ] English, German and French questions to UNAI (`@UNAI …`) are each answered in the language asked.
- [ ] Ask about `UNGA`, `UNSC`, `MMR`, `MDP` in German: acronyms stay as written.
- [ ] Ask "Wie benutze ich UNAI?" — it explains member commands in German and doesn't mention admin commands.
- [ ] Greet with "Hallo" / "Bonjour": greeting comes back in that language.

## C. Preferences
- [ ] `/language language:German applies_to:responses` then `/language language:French applies_to:translations`: `/translation-settings view` shows both, independently.
- [ ] Restart the bot (`Ctrl+C`, `npm start`): `/translation-settings view` still shows them.
- [ ] `/language language:Auto-detect` returns responses to auto.

## D. Translation paths
- [ ] Apps → Translate Message (mobile and desktop): private prompt, then private result. Nobody else sees it.
- [ ] Same, choosing **Other language…** and typing "Español".
- [ ] React 🌐 on a message: a DM arrives with the translation and a link to the message; your 🌐 disappears; nothing posted in the channel.
- [ ] Close your DMs from server members, react 🌐: no translation, a short notice appears and deletes itself.
- [ ] Repeat the same translation (menu or 🌐): `admin status` shows cache hits going up and the day's translation count unchanged.
- [ ] Message of 3,000+ characters: translated first 1,500, with the "(Only the first …)" line; long output arrives in several private messages.
- [ ] Message with an `@everyone` in it: translation doesn't ping anyone.

## E. Limits and free-quota protection
- [ ] `/translation-settings admin limits per_user_hour:1`, then translate twice: second is refused with minutes remaining. Restart the bot: still refused.
- [ ] `/translation-settings admin quota free_requests_per_day:10`, translate ~9 different texts: translation stops with "free translation allowance has been reached … resumes <time>" and no more AI calls happen. Reset your values afterwards.
- [ ] Cached translations still work while paused.
- [ ] `/translation-settings admin status` after the above shows quota blocks and the pause time.

## F. Security and existing functions
- [ ] A channel blocked with `/ai blacklist`: Apps → Translate Message and 🌐 both refuse (🌐 silently).
- [ ] `/ai disable` / lockdown: translation stops too.
- [ ] `/help`, `/faq list`, `/faq edit`, `/faq delete ids:…`, `/faq clear` (on a copy), `/knowledge`, `/pnw`, `/backup export` all behave as before.
- [ ] A normal English question to UNAI is answered exactly as before.
