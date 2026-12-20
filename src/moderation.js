'use strict';

const { PermissionFlagsBits } = require('discord.js');

const MODERATION = {
  kick: { permission: PermissionFlagsBits.KickMembers, action: 'kick' },
  ban: { permission: PermissionFlagsBits.BanMembers, action: 'ban' },
};

async function moderate(message, action, target, reason) {
  if (!message.guild) throw new Error('This command can only be used in a server.');
  const config = MODERATION[action];
  if (!config) throw new Error('Unknown moderation action.');
  if (!message.member.permissions.has(config.permission)) throw new Error(`You need the ${action} members permission.`);
  if (!message.guild.members.me.permissions.has(config.permission)) throw new Error(`Ømni needs the ${action} members permission.`);
  if (!target) throw new Error(`Mention a member to ${action}.`);
  if (target.id === message.author.id) throw new Error(`You cannot ${action} yourself.`);
  if (target.id === message.client.user.id) throw new Error(`Ømni cannot ${action} itself.`);
  if (!target.manageable) throw new Error(`I cannot ${action} that member due to role hierarchy.`);
  await target[action](reason || `Action requested by ${message.author.tag}`);
}

async function clear(message, rawAmount) {
  if (!message.guild) throw new Error('This command can only be used in a server.');
  if (!message.member.permissions.has(PermissionFlagsBits.ManageMessages)) throw new Error('You need the Manage Messages permission.');
  if (!message.guild.members.me.permissions.has(PermissionFlagsBits.ManageMessages)) throw new Error('Ømni needs the Manage Messages permission.');
  if (!/^(?:[1-9]|[1-9]\d|100)$/.test(rawAmount || '')) throw new Error('Use `!clear 1-100`.');
  const deleted = await message.channel.bulkDelete(Number(rawAmount), true);
  const response = await message.channel.send(`🧹 Ømni cleared ${deleted.size} messages.`);
  setTimeout(() => response.delete().catch(() => {}), 5000).unref?.();
}

module.exports = { moderate, clear };
