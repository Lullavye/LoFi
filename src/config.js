'use strict';

require('dotenv').config();

const config = {
  token: process.env.DISCORD_TOKEN,
  ownerId: process.env.MASTER_OWNER_ID || '1441178282883289302',
  dbPath: process.env.DB_PATH || './bot_data_clean.db',
  prefix: process.env.PREFIX || '!',
};

if (!config.token) {
  throw new Error('DISCORD_TOKEN is required. Set it in the environment or .env file.');
}

if (!/^\d{17,20}$/.test(config.ownerId)) {
  throw new Error('MASTER_OWNER_ID must be a Discord user ID.');
}

if (!config.prefix || /\s/.test(config.prefix)) {
  throw new Error('PREFIX must be a non-empty string without whitespace.');
}

module.exports = config;
