'use strict';

const { Client, GatewayIntentBits, Partials } = require('discord.js');
const config = require('./src/config');
const dedupe = require('./src/dedupe');
const commands = require('./src/commands');
const games = require('./src/games');
const store = require('./src/db');
const { db } = store;
const companions = require('./src/companions');
const shop = require('./src/shop');
const { createApiServer } = require('./src/api/server');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel],
});

const apiServer = createApiServer({ client, commands, store, companions, shop });
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error('PORT must be an integer from 0 to 65535.');
apiServer.listen(port, '0.0.0.0', () => {
  const address = apiServer.address();
  console.log(`[Ømni API] Listening on port ${typeof address === 'object' && address ? address.port : port}`);
});

const loadedModules = ['config', 'dedupe', 'database', 'command-registry', 'economy', 'procedural-shop', 'api', 'ai', 'shop', 'companions', 'games', 'tickets', 'moderation'];

client.once('ready', () => {
  console.log(`[Ømni] Ready as ${client.user.tag} | pid=${process.pid} | modules=${loadedModules.join(',')}`);
});

client.on('messageCreate', async (message) => {
  if (dedupe.isDuplicate('message', message.id)) return;
  if (message.author.bot) return;
  try {
    await commands.dispatchMessage(message);
    if (![config.prefix, ',', ';', '-', "'"].some((prefix) => message.content.startsWith(prefix))) games.count(message);
  } catch (error) {
    console.error('[Ømni] Message handler failed:', error);
    if (message.guild && !message.author.bot) {
      await message.reply('Ømni could not process that message. Please try again.').catch((replyError) => {
        console.error('[Ømni] Failed to report message error:', replyError);
      });
    }
  }
});

client.on('interactionCreate', (interaction) => {
  if (dedupe.isDuplicate('interaction', interaction.id)) return;
  return commands.handleInteraction(interaction);
});

client.on('error', (error) => console.error('[Ømni] Discord client error:', error));

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

function shutdown() {
  console.log(`[Ømni] Shutting down | pid=${process.pid}`);
  dedupe.close();
  client.destroy();
  apiServer.close(() => {
    db.close();
    process.exit(0);
  });
}

client.login(config.token).catch((error) => {
  console.error('[Ømni] Discord login failed:', error);
  process.exitCode = 1;
});
