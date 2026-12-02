# Running UNAI in more than one Discord server

## What it was before

UNAI could be *invited* to several servers, but it was built for one. Everything (settings, role permissions, knowledge base, FAQ, sources, logs, nation links) sat in one shared database. A second server would have been answered from the first server's knowledge base and FAQ, and a second server's Administrator would have counted as an owner over the first server's data and settings. That is not safe, so it has been rebuilt.

## What it is now

**Every server gets its own database file** (`data/guilds/<serverId>.db`), created the first time the bot sees that server. One server cannot read, change or influence another's data.

| Per server (separate) | Bot-wide (shared) |
|---|---|
| Settings, lockdown, trigger mode, personality, thresholds | AI provider and quota settings (operator-only) |
| Allowed / blocked channels, topics | Gemini free-quota accounting (the quota belongs to your one API key) |
| Role permission levels (secgen, high government…) | Members' own language choices (a person, not a server) |
| Knowledge base, documents, sources, FAQ, reviews | Cached interface translations (static text) |
| Logs, analytics, security events, nation links | Translation cache (memory only, content-hashed) |
| Each server's own daily translation caps and usage view | The per-minute cap and the free-tier budget stop |
| Cooldowns and spam detection | |

How the isolation works: every command, button, message and reaction runs inside that server's data scope. Database access with **no** server in scope throws an error instead of guessing, so a missed spot fails loudly and can never leak data between servers. Prefer the details in `src/config/db.js`.

## Upgrading an existing single-server install

Nothing to do. On first start the old `data/unai.db` is **copied** to the server that owns it and the original is left untouched as a backup. The owner is found, in order, from `DISCORD_GUILD_ID`, from the server recorded in the old channel tables, or from the only server the bot is in. If that's ambiguous the bot says so in its log and copies nothing; set `DISCORD_GUILD_ID` to the right server and restart. No other server can ever receive the old data.

## Inviting it to another server

1. Use the same invite link (scopes `bot` + `applications.commands`; permissions: View Channels, Send Messages, Read Message History; add Manage Messages for removing 🌐 reactions).
2. **Unset `DISCORD_GUILD_ID`** so slash commands are registered globally and appear in every server. (Global registration can take up to an hour the first time.) The bot warns at startup if it is set while it is in more than one server.
3. That server's admins configure it exactly as before (`/ai …`, `/knowledge …`, `/faq …`, `/translation-settings …`). A new server starts from defaults: unconfigured channels, no knowledge, no roles. An Administrator there is the owner of **that server's** data only.
4. Removing the bot keeps that server's data (re-inviting restores it). To erase it, delete `data/guilds/<serverId>.db`.

## Controlling who can use it

- **`ALLOWED_GUILD_IDS`** (optional, comma-separated server IDs): if set, the bot ignores every other server and leaves it when invited. Unset = any server may use it. Strongly consider setting it, because anyone who can add the bot to a server can use your shared AI quota.
- **Operator** = the Discord application's owner (or team members) plus anyone in `BOT_OWNER_IDS`. Operator-only: `/translation-settings admin quota | model | resume`, `limits per_minute`, and `/ai provider`. These change things every server shares, so a server's own admins cannot touch them. Everything else stays with each server's admins.

## The free quota is shared

All servers draw on the **same** Gemini free quota (a few hundred requests a day). Each server has its own translation caps (150/day by default, 50 of them for writing) and the 90% budget stop and quota pause are bot-wide, but the first servers to use the quota can exhaust it for everyone until it resets. More servers means the pause happens sooner. If that matters, use `ALLOWED_GUILD_IDS`, lower `translation_global_daily_limit` per server, or accept first-come first-served. Nothing ever falls back to a paid provider.

## Settings and environment variables

| Variable | Purpose |
|---|---|
| `DISCORD_TOKEN`, `DISCORD_CLIENT_ID` | as before |
| `DISCORD_GUILD_ID` | Optional. Registers commands for ONE server only (instant, for testing) **and** names the owner of pre-multi-server data during upgrade. Unset for multi-server. |
| `ALLOWED_GUILD_IDS` | Optional allowlist of servers. |
| `BOT_OWNER_IDS` | Optional extra operators (the application owner is detected automatically). |
| `DATABASE_PATH` | Bot-wide database (default `./data/unai.db`). Server databases go in a `guilds` folder beside it. |
| `GUILD_DATA_DIR` | Optional override for where server databases live. |

On Railway keep `DATABASE_PATH` on the mounted volume (e.g. `/app/data/unai.db`); the `guilds` folder is created next to it, so the same volume holds everything.

## Known limits

- Members' language preferences and the translation cache are shared across servers by design.
- Not tested live: the unit tests simulate several servers with stubbed Discord and AI. Use the multi-server section of `docs/LIVE_TEST_CHECKLIST.md` with a second test server before relying on it.
- Direct messages are not supported for commands (they say so).
- Large numbers of servers would want a hosted database and a proper quota plan; a free-tier SQLite bot is sized for a handful.
