# Ømni Discord Bot

Ømni is a modular Discord bot with a 253-command prefix atlas, a SQLite-backed economy, a deterministic 275-item shop, companions, games, tickets, and moderation utilities. It has no email verification or sign-in gate. Owner-only and hidden commands are omitted from regular users’ `!help`.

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
| `!daily`, `!weekly`, `!work`, `!beg`, `!crime`, `!rob` | Earn credits using cooldown-based activities |
| `!deposit` / `!withdraw`, `!pay @user amount`, `!leaderboard` | Bank, transfer, and compare balances |
| `!market` | View stock prices and your holdings |
| `!stockbuy SYMBOL shares` / `!stocksell SYMBOL shares`, `!portfolio` | Trade OMNI, LOFI, or BEAT |
| `!shop [category|page]`, `!buy`, `!sell`, `!inv`, `!remove`, `!use`, `!iteminfo`, `!gift` | Browse, trade, use, discard, and gift items in the 275-item catalog; sales return 60% |
| `!shopadd`, `!shopremove` | Manage server custom items and role rewards (Manage Server) |
| `!pet [@user]` (`!petprofile`, `!petstats`, `!mypet`), `!adopt species name`, `!owo` | View a companion profile, adopt directly, or use the 3-step species/details/avatar wizard |
| `!feed`, `!play`, `!rest`, `!petbio text`, `!petrename name` | Care for and customize your companion; profile buttons also provide care actions |
| `!petequip item`, `!petunequip`, `!petlb`, `!petshop` | Equip an owned accessory, browse pet supplies, or view the global companion leaderboard |
| `!bounty @user amount [reason]`, `!bounties`, `!claimbounty id`, `!cancelbounty id` | Fund, view, claim, or cancel bounties |
| `!coinflip`, `!slots`, `!dice`, `!8ball`, `!rps`, `!trivia`, `!guess` | Play quick games and trivia |
| `!ticket`, `!ticketsetup`, `!adduser`, `!close` | Configure and manage private support tickets |
| `!count` | See the counting instructions; count by posting numbers in a guild channel |
| `!kick`, `!ban`, `!timeout`, `!unmute`, `!warn`, `!warnings`, `!clearwarns`, `!purge` | Moderation (requires the matching Discord permission) |
| `!ping`, `!stats`, `!serverinfo`, `!userinfo`, `!avatar`, `!profile`, `!rank`, `!help` | Utility, profile, and command atlas |
| `!help owner` | Owner Atlas; owner-only and hidden commands are never shown to regular users |

The atlas includes supported Ømni commands and safe placeholders for features whose external service is not configured; placeholders report that state instead of failing silently. `!friend` accepts `!`, `,`, `;`, or `-`; `!jail` also accepts `'`. Use the bot in a server. Economy, companion, and market data are global per Discord account; bounties and tickets are guild-scoped.

## Notes

- Enable the **Message Content Intent** for the bot in the Developer Portal and grant it the permissions required by commands you want to use.
- SQLite uses WAL mode. Keep the database on persistent storage in hosted deployments.
- The shop catalog is seeded into `shop_items`; item ownership is stored in `user_inventory`. Purchases, sales, gifts, and consumable effects use SQLite transactions.
- `npm test` runs the focused database and event-deduplication tests.
