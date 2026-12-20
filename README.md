# Ømni Discord Bot

Ømni is a modular Discord bot with public prefix commands, a SQLite-backed economy and pet system, games, tickets, and moderation utilities. It has no email verification or sign-in flow. The only owner-restricted command is `!hardreset`.

## Requirements

- Node.js 24 or newer
- A Discord bot application and token
- Message Content Intent enabled in the Discord Developer Portal

Copy `.env.example` to `.env` and set `DISCORD_TOKEN`. `MASTER_OWNER_ID` defaults to `1441178282883289302`; `DB_PATH` defaults to `./bot_data_clean.db`. No AI or mail credentials are used.

```sh
npm ci
npm start
```

For Docker, mount a persistent volume at `/data`; the image stores its database at `/data/bot_data_clean.db`.

## Commands

Commands use `!` by default; set `PREFIX` to change it. All non-bot users can use public commands.

| Command | Description |
| --- | --- |
| `!help [command]` | Browse commands or see command details |
| `!balance` / `!wallet` | Check your balance |
| `!daily` | Claim 100 credits every 24 hours |
| `!pay @user amount` | Transfer credits |
| `!market` | View stock prices and your holdings |
| `!market buy SYMBOL shares` / `!market sell SYMBOL shares` | Trade OMNI, LOFI, or BEAT |
| `!pet` / `!pet adopt name` / `!pet care` / `!pet play` | Adopt and care for a companion |
| `!bounty @user amount` / `!claim` | Place and claim a bounty |
| `!coinflip amount [heads|tails]` | Wager on a coin flip |
| `!ticket` / `!close` | Open or close a private support ticket |
| `!count` | See the counting instructions; count by posting numbers in a guild channel |
| `!kick @user [reason]`, `!ban @user [reason]`, `!clear 1-100` | Moderation (requires the matching Discord permission) |
| `!hardreset @user` | Owner-only; requires confirmation before erasing that user's stored data |

Use the bot's prefix command in a server. Economy, companion, and market data are global per Discord account; bounties and tickets are guild-scoped.

## Notes

- Enable the **Message Content Intent** for the bot in the Developer Portal and grant it the permissions required by commands you want to use.
- SQLite uses WAL mode. Keep the database on persistent storage in hosted deployments.
- `npm test` runs the focused database and event-deduplication tests.
