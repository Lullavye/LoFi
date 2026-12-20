'use strict';

const { Client, GatewayIntentBits, Partials } = require('discord.js');
const config = require('./src/config');
const dedupe = require('./src/dedupe');
const commands = require('./src/commands');
const games = require('./src/games');
const { db } = require('./src/db');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel],
});

const loadedModules = ['config', 'dedupe', 'database', 'command-registry', 'economy', 'shop', 'companions', 'games', 'tickets', 'moderation'];

client.once('ready', () => {
  console.log(`[Ømni] Ready as ${client.user.tag} | pid=${process.pid} | modules=${loadedModules.join(',')}`);
});

client.on('messageCreate', async (message) => {
  if (dedupe.isDuplicate('message', message.id)) return;
  if (message.author.bot) return;
  try {
    await commands.dispatchMessage(message);
    if (!message.content.startsWith(config.prefix)) games.count(message);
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
  db.close();
  client.destroy();
  process.exit(0);
}

client.login(config.token).catch((error) => {
  console.error('[Ømni] Discord login failed:', error);
  process.exitCode = 1;
});
