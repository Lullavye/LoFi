'use strict';

const { PermissionFlagsBits } = require('discord.js');
const { db } = require('./db');

async function open(message) {
  if (!message.guild) throw new Error('Tickets can only be opened in a server.');
  const existing = db.prepare('SELECT channel_id FROM tickets WHERE guild_id = ? AND user_id = ?').get(message.guild.id, message.author.id);
  if (existing) {
    const channel = await message.guild.channels.fetch(existing.channel_id).catch(() => null);
    if (channel) return channel;
    db.prepare('DELETE FROM tickets WHERE channel_id = ?').run(existing.channel_id);
  }
  const safeName = message.author.username.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').slice(0, 40);
  const settings = db.prepare('SELECT ticket_category_id, ticket_staff_role_id FROM guild_settings WHERE guild_id = ?').get(message.guild.id);
  const permissionOverwrites = [
    { id: message.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: message.author.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
    { id: message.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] },
  ];
  if (settings?.ticket_staff_role_id) {
    permissionOverwrites.push({
      id: settings.ticket_staff_role_id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
    });
  }
  const channel = await message.guild.channels.create({
    name: `ticket-${safeName || message.author.id.slice(-6)}`,
    topic: `Ømni support ticket for ${message.author.id}`,
    parent: settings?.ticket_category_id || undefined,
    permissionOverwrites,
  });
  db.prepare('INSERT INTO tickets (channel_id, guild_id, user_id, created_at) VALUES (?, ?, ?, ?)').run(
    channel.id, message.guild.id, message.author.id, Date.now(),
  );
  return channel;
}

async function addUser(message, member) {
  if (!message.guild || !message.channel) throw new Error('Tickets can only be updated in a server.');
  const ticket = db.prepare('SELECT user_id FROM tickets WHERE channel_id = ? AND guild_id = ?').get(message.channel.id, message.guild.id);
  if (!ticket) throw new Error('This channel is not an Ømni ticket.');
  if (ticket.user_id !== message.author.id && !message.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
    throw new Error('Only the ticket creator or a channel manager can add members.');
  }
  await message.channel.permissionOverwrites.edit(member.id, {
    ViewChannel: true,
    SendMessages: true,
    ReadMessageHistory: true,
  });
}

async function close(message) {
  if (!message.guild || !message.channel) throw new Error('Tickets can only be closed in a server.');
  const ticket = db.prepare('SELECT user_id FROM tickets WHERE channel_id = ? AND guild_id = ?').get(message.channel.id, message.guild.id);
  if (!ticket) throw new Error('This channel is not an Ømni ticket.');
  if (ticket.user_id !== message.author.id && !message.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
    throw new Error('Only the ticket creator or a channel manager can close this ticket.');
  }
  db.prepare('DELETE FROM tickets WHERE channel_id = ?').run(message.channel.id);
  await message.channel.delete(`Ømni ticket closed by ${message.author.tag}`);
}

module.exports = { open, close, addUser };
