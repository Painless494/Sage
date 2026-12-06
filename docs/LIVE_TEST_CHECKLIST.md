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

## D2. Writing in another language (/write and Reply in their language)
- [ ] `/write language:German`: a form with a big text box opens; submit an English message; the result arrives privately and long-press → Copy Text copies **only** the German text.
- [ ] Run `/write` again with no language: German is pre-selected (remembered). Choose another language: it works even though your saved preferences say something else.
- [ ] Try all three tones with the same message (`Keep original`, `Friendly`, `Formal / diplomatic`): formal uses formal address (Sie / vous / usted) and an official register.
- [ ] Press **Back-translate**: the meaning is shown in your language, and `/translation-settings view` shows your writing usage went up by one.
- [ ] Press **Another language** and type "Français": the same draft comes back in French.
- [ ] Long-press a German message → Apps → **Reply in their language**: the form opens with German pre-filled; type your reply in English; the result reads naturally in context. Change the language field to something invalid: your text is handed back, nothing is charged.
- [ ] `/write reply_to:<link to a message>`: with a message you can read, it's used as context; with one in a channel you can't see (or a blacklisted one) you get a note and it is ignored.
- [ ] A draft over 1,500 characters is refused with the count, never cut.
- [ ] Nothing is ever posted to the channel.
- [ ] Limits: `admin limits write_per_hour:1`, then write twice: second is refused with minutes remaining; reading translations still work. Restore afterwards.
- [ ] A blacklisted channel and lockdown both refuse `/write` and the Reply menu.

## H. Multiple servers (use a second, throw-away test server)
- [ ] Startup log shows each server it is in; `DISCORD_GUILD_ID` is unset (or you see the warning).
- [ ] Upgrade only: the log says your existing data was copied to your main server, and `/faq list`, `/knowledge list` there still show everything.
- [ ] Invite the bot to the test server. Commands appear there (global registration can take up to an hour).
- [ ] In the test server `/faq list` and `/knowledge list` are **empty**, `/ai status`-style settings are defaults; ask UNAI something only your main server's FAQ answers: it must NOT use it.
- [ ] Add an FAQ and a blocked channel in the test server: nothing changes in the main server, and vice versa. Lockdown in one server doesn't affect the other.
- [ ] As an Administrator of the test server (not the operator): `/ai provider`, `/translation-settings admin quota|model|resume` are refused; `/translation-settings admin limits per_user_hour:…` works.
- [ ] `/translation-settings admin status` in each server shows only that server's translation numbers; the free-quota meter is shared.
- [ ] Your own `/language` choice applies in both servers. A 🌐 reaction and Apps → Translate Message work in both.
- [ ] If you set `ALLOWED_GUILD_IDS` without the test server and re-invite: the bot leaves.

## I. Engagement module (no AI)
- [ ] `/engage setup channel:#test timezone:<yours>` then `/engage status`: module on, every activity still off.
- [ ] `/engage toggle` each activity on in turn and use `/engage post feature:…`: a joke, fact, word, challenge each appear in the channel with no pings. Run `/engage post feature:TUN Trivia`: it says there is nothing to post until you add questions.
- [ ] Add a trivia question with `/engage content add feature:TUN Trivia` (use a real, verified one) and answer it with `/trivia` on mobile: buttons work, result is private, explanation and context show, the question is not asked again.
- [ ] Brain Challenge: answer correctly (check +points and first-solver bonus), answer wrongly (attempts counted), try again quickly ("slow down"), have a second member answer. `/engage reveal`: the post is edited with the solution and solvers.
- [ ] Restart the bot, then press a button on an older challenge post: it still works.
- [ ] `/leaderboard` for today / this week / this month / all time and `share:true` (cooldown message if repeated quickly).
- [ ] `/engage pause`: nothing posts; `/joke` still works. `/engage resume`.
- [ ] Anti-spam: set `max_posts_per_day` to 1 and `min_gap_minutes` to 5 with two activities due: only one posts. Set quiet hours around now: nothing posts. Restore.
- [ ] **Your own documents:** `/engage content draft document:<your constitution>`: candidates appear with their heading and context; add one as a fact (check the pre-filled source and set the status), one as trivia. Open the post with `/engage post feature:Did You Know?` and check the status badge and source.
- [ ] Draft from an **older version** of a document and mark an item **superseded**; confirm its post says "Superseded — no longer in force".
- [ ] Try a government-only document: it is refused; with `include_restricted:true` it warns that the content becomes public.
- [ ] Edit your constitution document (or sync a changed Google Doc), run `/engage content audit`: the affected items switch off and `/engage status` says so; fix and switch one back on.
- [ ] `/engage status` shows "yours" versus "general" for each activity; raise `fact_own_percent` and confirm your facts dominate.
- [ ] `/engage content export`, edit, `import` (use `docs/engagement-content-template.json`: entries flagged `_example` are skipped).
- [ ] Run `/ai disable` or leave GEMINI_API_KEY empty on a test run: all of the above still works.
- [ ] A blacklisted channel and lockdown: commands refuse, nothing is posted there.

## E0. Generous limits and the safety stops (after the limits update)
- [ ] `/translation-settings view` shows 100/hour and 500/24 h for reading and writing, plus "Your share of today's free translations".
- [ ] `/translation-settings admin status` shows the quota meter with the soft limit and hard stop, this server's allocation (300 by default), and "requests avoided".
- [ ] Translate the same message twice, and translate an English message into English: both show up under "requests avoided" and cost nothing.
- [ ] Fire a burst of translations quickly: some wait a few seconds, none fail with a "busy" message.
- [ ] Lower the fair share (`limits member_share_percent:2`) and use it up: the message explains the fair share and when it resets; another member is unaffected. Restore it.
- [ ] As the operator, `quota stop_percent:50 soft_percent:40` with real usage above that: translation reports the hard stop and resumes time. Restore 90 / 75.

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
