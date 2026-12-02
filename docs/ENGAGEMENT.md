# Engagement Module — Phase 1

Jokes & wit, Daily Brain Challenge, Did You Know?, Word of the Day and TUN Trivia, in one module. Each activity switches on and off independently. **No AI of any kind**: no Gemini, no OpenAI, no Claude, no translation API, no network calls (except downloading a content file you upload yourself). It keeps working when the AI quota is exhausted or no API key is set.

## Setup (5 minutes)

1. `/engage setup channel:#general timezone:Europe/Berlin` — sets the default channel and your server timezone (daily posts, quiet hours and the daily/weekly/monthly boards follow it). This turns the module on but **switches on no activity**.
2. Switch on what you want: `/engage toggle feature:Jokes & Wit enabled:on` (repeat per activity).
3. Check everything: `/engage status` shows what is on, when each activity posts next, how much content it has, and any problem (for example a missing permission).
4. Give the bot **View Channel, Send Messages and Embed Links** in the channel.

Everything is off until you do this. After `/engage toggle`, the first automated post comes at a random future time; nothing posts instantly.

## What members can do

| Command | What it does |
|---|---|
| `/joke [category]` | A random joke from UNAI's collection |
| `/fact [category]` | A "Did you know?" fact |
| `/word` | Today's Word of the Day (the same word all day) |
| `/brain` | Today's Brain Challenge: status, your standing, a link to the post |
| `/trivia [category]` | A private TUN trivia question (buttons or a form) |
| `/leaderboard [period] [board] [share]` | Standings: today / this week / this month / all time, for Brain, Trivia or both |

Challenge posts have buttons: **A/B/C/D** for multiple choice (one guess), or **✍️ Submit answer** (opens a form, 3 attempts by default). Results are private to the member.

## The five activities

- **😏 Jokes & Wit** — 72 original one-liners (Politics & War, alliance life, diplomacy, economics, military, tech, general). Posted at random intervals (default every 8–20 h). Recent jokes are not repeated.
- **🧠 Daily Brain Challenge** — 68 questions (riddles, maths, logic, lateral thinking, strategy, general knowledge, history, geography, science). Posted once a day at your chosen time ± jitter. Correct answers earn points by difficulty (1/2/3) plus +1 for the first solver. The solution is revealed automatically after 20 h (configurable), or when you run `/engage reveal`; the post is edited to show the answer, the explanation and who solved it.
- **💡 Did You Know?** — 58 facts, each with a source note. Default every 12–30 h.
- **📖 Word of the Day** — 46 words (diplomacy, politics, advanced English, academic, commonly misused, foreign phrases) with part of speech, pronunciation respelling, definition, example and an optional "use it in a sentence" prompt. Once a day.
- **🏛️ TUN Trivia** — the engine is complete, but **it ships with no questions on purpose**. TUN's founding date, motto, institutions and constitution (and current Politics & War mechanics) are things only you can vouch for, and trivia that is wrong or out of date would do real harm. Add your own (below). Members get private questions with `/trivia`; you can also let UNAI post a public one every few days (`/engage toggle feature:TUN Trivia`).

### Making TUN trivia accurate
Each trivia question has a **context note** field. Use it: *"As of the current constitution"* for current rules, or *"Historical: founding era (no longer in force)"* for history. It is shown with the question. When the constitution changes, edit or switch off the affected questions (`/engage content edit` / `switch`); questions already posted keep their original wording.

## Managing content (no code, no redeploy)

- `/engage content add feature:…` — opens a form (a modal) for that activity.
- `/engage content list feature:…` — your custom items and the built-in counts. `view`, `edit`, `remove` work from the ids shown.
- `/engage content switch key:… enabled:off` — switch **any** item off, including built-in ones (key like `b:joke:j001`).
- `/engage content export` / `import` — download your items as JSON, edit, and upload to add many at once (limit 500 per file, 500 KB). Start from `docs/engagement-content-template.json`; entries flagged `"_example"` are skipped.
- Fields: challenges and trivia take either accepted answers (one per line) or 2–5 choices (correct one FIRST; they are shuffled when posted). Category and difficulty go on one line (`logic | hard`; trivia adds the context note: `constitution | medium | As of the current constitution`).
- To add to the built-in collections themselves, append to the files in `src/engagement/content/` (add to the END so ids don't shift).

## Anti-spam

All configurable with `/engage set` (type "cooldown", "quiet", "max" to search):

- Off by default; one **master switch** and one **pause** (`/engage pause` / `resume`) that stops every automated post at once (commands keep working).
- **Quiet hours** (default 23:00–07:00 server time): no automated posts.
- **Maximum automated posts per day** (default 5, all activities together) and a **minimum gap** between any two (default 45 min).
- **One post per tick** even if several are due, so events never overlap. Priority: challenge, word, trivia, fact, joke.
- **Randomised timing**: interval activities wait a random time between their min and max; daily ones post at their time ± jitter; a slot missed by more than 6 h is skipped, never posted late.
- A new challenge/trivia question waits until the previous one has been revealed.
- **No repeats**: recent items are skipped until the pool is exhausted.
- **Cooldowns** on commands: per member (default 20 s), per channel (8 s), `/trivia` 4 s.
- Lockdown stops everything; UNAI-blocked channels are never posted in; `engage_commands_channel_id` can limit where public commands work.
- Quiet hours also hold back the "solution revealed" reply (the post is still edited on time).

## Scoring and fairness (all checked on the server)

- Button ids carry only "which question, which choice". Whether an answer is right, how many attempts remain and the points are all decided server-side; answers are never sent to the client.
- Multiple choice allows **one guess** (otherwise it could be brute-forced); written answers allow 3, with a 3-second gap between tries.
- A member can score on a question **once** (database-enforced). Rapid double clicks cannot double-score.
- `/trivia` pays once per question *ever*, with a daily cap (default 10 points), so it can't be farmed.
- Answers are matched forgivingly (case, accents, "the", number words, one typo in long words) but never loosely for numbers.
- Boards are kept per day / week / month / all-time in your timezone. Ties go to whoever reached the total first.
- Monthly winner: announced once on the 1st (turn off with `/engage set announce_monthly_winner off`).
- Admin tools: `/engage scores adjust` (add or remove points to fix a mistake) and `/engage scores reset` (behind a confirmation button).

## Settings reference

`/engage settings` lists every setting; change with `/engage set setting:… value:…`. Highlights: `max_posts_per_day`, `min_gap_minutes`, `quiet_start/end`, `joke_min_hours/max_hours`, `challenge_time`, `challenge_reveal_hours`, `challenge_max_attempts`, `points_easy/medium/hard`, `first_solver_bonus`, `trivia_daily_cap`, `*_categories` (limit an activity to chosen categories), `typo_tolerance`.

## Multiple servers

Each server has its own content, settings, schedule, questions and scores (see `docs/MULTI_SERVER.md`). A new server starts with everything off.

## Honest limits

- Verified with 50 automated checks using simulated Discord; **not yet run on live Discord**. Use the Engagement section of `docs/LIVE_TEST_CHECKLIST.md`.
- I wrote the built-in content myself and checked it carefully (every maths answer is recomputed by the tests; facts are phrased cautiously where a figure is debated), but please skim it before going live: you know your community better than I do. Anything can be switched off item by item.
- No TUN or Politics & War claims are built in. Those come from you.
- Not built yet (Phase 2 and 3): Two Truths and a Lie, Prediction Game, Debate Roulette, Word Association, Random Polls, Situation Room, On This Day in TUN History, Member Milestones, Community Awards. The module is structured so each is added as one more switchable activity with no changes to the core.
- Leaderboards and content are not part of `/backup export` yet (use `/engage content export` for content).
