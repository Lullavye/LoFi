# Ømni Discord Bot

Ømni is a modular Discord bot with public prefix commands, a SQLite-backed economy, a 41-item persistent shop, companions, games, tickets, and moderation utilities. It has no email verification or sign-in flow. Owner-only commands are hidden from regular users in `!help`.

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
| `!shop [category|page]`, `!buy`, `!sell`, `!inventory`, `!use`, `!iteminfo`, `!gift` | Browse, trade, use, and gift shop items |
| `!shopadd`, `!shopremove` | Manage server custom items and role rewards (Manage Server) |
| `!pet [@user]` (`!petprofile`, `!petstats`, `!mypet`), `!adopt species name` | View a companion profile or adopt a fox, cat, dog, wolf, dragon, owl, slime, axolotl, bunny, or phoenix |
| `!feed`, `!play`, `!rest`, `!petbio text`, `!petrename name` | Care for and customize your companion; profile buttons also provide care actions |
| `!petequip item`, `!petunequip`, `!petlb`, `!petshop` | Equip an owned accessory, browse pet supplies, or view the global companion leaderboard |
| `!bounty @user amount [reason]`, `!bounties`, `!claimbounty id`, `!cancelbounty id` | Fund, view, claim, or cancel bounties |
| `!coinflip`, `!slots`, `!dice`, `!8ball`, `!rps`, `!trivia`, `!guess` | Play quick games and trivia |
| `!ticket`, `!ticketsetup`, `!adduser`, `!close` | Configure and manage private support tickets |
| `!count` | See the counting instructions; count by posting numbers in a guild channel |
| `!kick`, `!ban`, `!timeout`, `!unmute`, `!warn`, `!warnings`, `!clearwarns`, `!purge` | Moderation (requires the matching Discord permission) |
| `!ping`, `!stats`, `!serverinfo`, `!userinfo`, `!avatar`, `!profile`, `!rank` | Utility and account information |
| `!hardreset`, `!givecash`, `!giveitem`, `!eval`, `!reload` | Owner-only and omitted from public help |

Use the bot's prefix command in a server. Economy, companion, and market data are global per Discord account; bounties and tickets are guild-scoped.

## Notes

- Enable the **Message Content Intent** for the bot in the Developer Portal and grant it the permissions required by commands you want to use.
- SQLite uses WAL mode. Keep the database on persistent storage in hosted deployments.
- The shop catalog is seeded into `shop_items`; item ownership is stored in `user_inventory`. Purchases, sales, gifts, and consumable effects use SQLite transactions.
- `npm test` runs the focused database and event-deduplication tests.
