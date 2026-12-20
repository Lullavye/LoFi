'use strict';

const { db } = require('./db');

function count(message) {
  if (!message.guild || !/^\d{1,9}$/.test(message.content.trim())) return false;
  const number = Number(message.content.trim());
  const guildId = message.guild.id;
  const channelId = message.channel.id;
  const state = db.prepare(`
    SELECT last_number, last_user_id FROM counting_state WHERE guild_id = ? AND channel_id = ?
  `).get(guildId, channelId) || { last_number: 0, last_user_id: null };
  const expected = state.last_number + 1;
  if (number === expected && message.author.id !== state.last_user_id) {
    db.prepare(`
      INSERT INTO counting_state (guild_id, channel_id, last_number, last_user_id) VALUES (?, ?, ?, ?)
      ON CONFLICT(guild_id, channel_id) DO UPDATE SET last_number = excluded.last_number, last_user_id = excluded.last_user_id
    `).run(guildId, channelId, number, message.author.id);
    void message.react('✅').catch((error) => console.error('[Ømni] Counting reaction failed:', error));
    return true;
  }
  if (number === expected && message.author.id === state.last_user_id) {
    void message.react('↩️').catch((error) => console.error('[Ømni] Counting reaction failed:', error));
    return true;
  }
  db.prepare(`
    INSERT INTO counting_state (guild_id, channel_id, last_number, last_user_id) VALUES (?, ?, 0, NULL)
    ON CONFLICT(guild_id, channel_id) DO UPDATE SET last_number = 0, last_user_id = NULL
  `).run(guildId, channelId);
  void message.react('❌').catch((error) => console.error('[Ømni] Counting reaction failed:', error));
  return true;
}

module.exports = { count };
