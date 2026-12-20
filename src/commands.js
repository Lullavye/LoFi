'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const store = require('./db');
const economy = require('./economy');
const companions = require('./companions');
const tickets = require('./tickets');
const moderation = require('./moderation');
const config = require('./config');

const pendingResets = new Map();

function embed(title, description, color = 0x7c5cff) {
  return new EmbedBuilder().setColor(color).setAuthor({ name: 'Ømni' }).setTitle(title).setDescription(description).setTimestamp();
}

function formatDuration(ms) {
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  return `${hours}h ${minutes}m`;
}

function resetButtons(nonce) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`hardreset:confirm:${nonce}`).setLabel('Confirm data wipe').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`hardreset:cancel:${nonce}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
  );
}

const commands = [
  {
    name: 'help', aliases: ['commands'], description: 'Show the command guide.', usage: '[command]',
    async run({ message, args, prefix }) {
      if (args[0]) {
        const command = registry.get(args[0].toLowerCase());
        if (!command) throw new Error('I could not find that command.');
        return message.reply({ embeds: [embed(`${prefix}${command.name}`, `${command.description}\n\n**Usage:** \`${prefix}${command.name} ${command.usage || ''}\``)] });
      }
      const visible = commands.filter((command) => !command.ownerOnly);
      const lines = visible.map((command) => `**${prefix}${command.name}** — ${command.description}`);
      lines.push(`**${prefix}hardreset** — Owner-only: confirm before wiping one user's data.`);
      return message.reply({ embeds: [embed('Command Guide', `All public commands are available to everyone.\n\n${lines.join('\n')}`)] });
    },
  },
  {
    name: 'balance', aliases: ['wallet', 'bal'], description: 'Check your credit balance.',
    async run({ message }) {
      const amount = store.balance(message.author.id);
      return message.reply({ embeds: [embed('Your Wallet', `💰 **${amount.toLocaleString()}** credits`)] });
    },
  },
  {
    name: 'daily', aliases: [], description: 'Claim 100 credits once every 24 hours.',
    async run({ message }) {
      const result = economy.daily(message.author.id);
      const text = result.claimed
        ? `🎁 You collected **100 credits**. Your balance is **${result.balance.toLocaleString()}**.`
        : `You already claimed today. Come back in **${formatDuration(result.remainingMs)}**.`;
      return message.reply({ embeds: [embed('Daily Reward', text)] });
    },
  },
  {
    name: 'pay', aliases: ['give'], description: 'Send credits to another member.', usage: '@user amount',
    async run({ message, args }) {
      const target = message.mentions.users.first();
      if (!target || target.bot) throw new Error('Mention a non-bot user to pay.');
      const result = economy.pay(message.author.id, target.id, args[1]);
      return message.reply({ embeds: [embed('Transfer Complete', `Transferred **${Number(args[1]).toLocaleString()} credits** to ${target}.\nYour new balance: **${result.senderBalance.toLocaleString()}**.`)] });
    },
  },
  {
    name: 'market', aliases: ['stocks'], description: 'View the market, or buy and sell shares.', usage: '[buy|sell SYMBOL shares]',
    async run({ message, args }) {
      if (args.length === 0) {
        const market = economy.market(message.author.id);
        const prices = Object.entries(market.prices).map(([symbol, price]) => `**${symbol}** — ${price} credits/share`).join('\n');
        const holdings = market.holdings.length
          ? market.holdings.map((item) => `${item.symbol}: ${item.shares} shares`).join('\n')
          : 'No shares yet.';
        return message.reply({ embeds: [embed('Ømni Stock Market', `${prices}\n\n**Your holdings**\n${holdings}\n\nWallet: **${market.balance.toLocaleString()} credits**\nTrade with \`!market buy OMNI 2\`.`)] });
      }
      if (!['buy', 'sell'].includes(args[0]?.toLowerCase()) || args.length !== 3) throw new Error('Use `!market buy OMNI 2` or `!market sell OMNI 2`.');
      const result = economy.trade(message.author.id, args[0], args[1], args[2]);
      return message.reply({ embeds: [embed('Trade Complete', `${args[0].toLowerCase() === 'buy' ? 'Bought' : 'Sold'} **${args[2]} ${args[1].toUpperCase()}** for **${result.cost.toLocaleString()} credits**.\nWallet: **${result.balance.toLocaleString()} credits**.`)] });
    },
  },
  {
    name: 'pet', aliases: ['companion'], description: 'Adopt, view, feed, or play with your companion.', usage: '[adopt name|care|play]',
    async run({ message, args }) {
      const action = (args[0] || '').toLowerCase();
      if (action === 'adopt') {
        const pet = companions.adopt(message.author.id, args.slice(1).join(' '));
        return message.reply({ embeds: [embed('A New Companion', `🐾 **${pet.name}** joined your family!\nLevel **${pet.level}** · Hunger **${pet.hunger}%** · Happiness **${pet.happiness}%**`)] });
      }
      if (action === 'care' || action === 'feed' || action === 'play') {
        const result = companions.care(message.author.id, action === 'care' || action === 'feed' ? 'feed' : 'play');
        const pet = result.pet;
        const levelText = result.leveledUp ? '\n✨ Your companion leveled up!' : '';
        return message.reply({ embeds: [embed(pet.name, `${result.reaction}\nLevel **${pet.level}** · Hunger **${pet.hunger}%** · Happiness **${pet.happiness}%**${levelText}`)] });
      }
      const pet = companions.getPet(message.author.id);
      if (!pet) return message.reply({ embeds: [embed('Your Companion', `You do not have a companion yet. Adopt one with \`${config.prefix}pet adopt name\`.`)] });
      return message.reply({ embeds: [embed(`🐾 ${pet.name}`, `Level **${pet.level}** · XP **${pet.xp}**\nHunger **${pet.hunger}%** · Happiness **${pet.happiness}%**\nCare with \`${config.prefix}pet care\` or \`${config.prefix}pet play\`.`)] });
    },
  },
  {
    name: 'bounty', aliases: [], description: 'Fund a bounty for a member in this server.', usage: '@user amount',
    async run({ message, args }) {
      if (!message.guild) throw new Error('Bounties can only be created in a server.');
      const target = message.mentions.users.first();
      if (!target || target.bot) throw new Error('Mention a non-bot user for the bounty.');
      const id = economy.bounty(message.guild.id, message.author.id, target.id, args[1]);
      return message.reply({ embeds: [embed('Bounty Posted', `Bounty **#${id}** is live for ${target}: **${Number(args[1]).toLocaleString()} credits**.`)] });
    },
  },
  {
    name: 'claim', aliases: [], description: 'Claim the next active bounty on you in this server.',
    async run({ message }) {
      if (!message.guild) throw new Error('Bounties can only be claimed in a server.');
      const bounty = economy.claim(message.guild.id, message.author.id);
      if (!bounty) throw new Error('There is no active bounty on you in this server.');
      return message.reply({ embeds: [embed('Bounty Claimed', `You claimed **${bounty.amount.toLocaleString()} credits**. Your balance is **${store.balance(message.author.id).toLocaleString()}**.`)] });
    },
  },
  {
    name: 'coinflip', aliases: ['flip'], description: 'Wager credits on a coin flip.', usage: 'amount [heads|tails]',
    async run({ message, args }) {
      const result = economy.flip(message.author.id, args[0], args[1]);
      const outcome = result.won ? `You won **${result.payout.toLocaleString()} credits**!` : 'You lost your wager.';
      return message.reply({ embeds: [embed('Coin Flip', `🪙 It landed **${result.result}**. ${outcome}\nBalance: **${result.balance.toLocaleString()} credits**.`)] });
    },
  },
  {
    name: 'ticket', aliases: ['support'], description: 'Create a private support channel.',
    async run({ message }) {
      const channel = await tickets.open(message);
      if (channel.id === message.channel.id) return;
      return message.reply({ embeds: [embed('Ticket Created', `Your private support channel is ${channel}.`)] });
    },
  },
  {
    name: 'close', aliases: ['ticketclose'], description: 'Close this ticket (creator or channel manager).',
    async run({ message }) {
      await tickets.close(message);
    },
  },
  {
    name: 'kick', aliases: [], description: 'Remove a member (requires Kick Members).', usage: '@user [reason]',
    async run({ message, args }) {
      const target = message.mentions.members.first();
      await moderation.moderate(message, 'kick', target, args.slice(1).join(' '));
      return message.reply({ embeds: [embed('Member Removed', `${target.user.tag} was kicked.`)] });
    },
  },
  {
    name: 'ban', aliases: [], description: 'Ban a member (requires Ban Members).', usage: '@user [reason]',
    async run({ message, args }) {
      const target = message.mentions.members.first();
      await moderation.moderate(message, 'ban', target, args.slice(1).join(' '));
      return message.reply({ embeds: [embed('Member Banned', `${target.user.tag} was banned.`)] });
    },
  },
  {
    name: 'clear', aliases: ['purge'], description: 'Delete 1–100 recent messages (requires Manage Messages).', usage: '1-100',
    async run({ message, args }) { await moderation.clear(message, args[0]); },
  },
  {
    name: 'count', aliases: [], description: 'Explain the per-channel counting game.',
    async run({ message }) {
      return message.reply({ embeds: [embed('Counting Game', 'Count upward by posting the next number in this channel. Different members must take consecutive turns; an incorrect number resets the count.') ] });
    },
  },
  {
    name: 'hardreset', aliases: [], description: 'Owner-only: request a confirmed wipe of one user’s Ømni data.', usage: '@user',
    ownerOnly: true,
    async run({ message }) {
      const target = message.mentions.users.first();
      if (!target || target.bot) throw new Error('Mention a non-bot user whose stored data should be erased.');
      const nonce = require('node:crypto').randomBytes(12).toString('hex');
      pendingResets.set(nonce, { ownerId: message.author.id, targetId: target.id, expiresAt: Date.now() + 60_000 });
      const prompt = await message.reply({
        embeds: [embed('Confirm Data Wipe', `This will permanently erase **all Ømni data** for ${target} across economy, pet, market, bounty, ticket, and counting records. This cannot be undone.`, 0xc0392b)],
        components: [resetButtons(nonce)],
      });
      setTimeout(() => {
        pendingResets.delete(nonce);
        prompt.edit({ components: [] }).catch(() => {});
      }, 60_000).unref?.();
    },
  },
];

const registry = new Map();
for (const command of commands) {
  for (const name of [command.name, ...command.aliases]) {
    if (registry.has(name)) throw new Error(`Duplicate command or alias registered: ${name}`);
    registry.set(name, command);
  }
}

async function dispatchMessage(message) {
  if (!message.guild || message.author.bot) return;
  const prefix = config.prefix;
  if (!message.content.startsWith(prefix)) return;
  const [name, ...args] = message.content.slice(prefix.length).trim().split(/\s+/);
  if (!name) return;
  const command = registry.get(name.toLowerCase());
  if (!command) return;
  if (command.ownerOnly && message.author.id !== config.ownerId) {
    await message.reply({ embeds: [embed('Owner Only', 'This command is restricted to the Ømni owner.', 0xc0392b)] });
    return;
  }
  try {
    await command.run({ message, args, prefix });
  } catch (error) {
    console.error(`[Ømni] Command ${command.name} failed:`, error);
    await message.reply({ embeds: [embed('Command Error', error.message || 'Something went wrong while running that command.', 0xc0392b)] }).catch((replyError) => {
      console.error('[Ømni] Failed to send command error:', replyError);
    });
  }
}

async function dispatchInteraction(interaction) {
  if (!interaction.isButton() || !interaction.customId.startsWith('hardreset:')) return;
  const [, action, nonce] = interaction.customId.split(':');
  const pending = pendingResets.get(nonce);
  if (!pending || pending.expiresAt <= Date.now()) {
    pendingResets.delete(nonce);
    await interaction.update({ embeds: [embed('Confirmation Expired', 'Run `!hardreset @user` again to request a new confirmation.', 0xc0392b)], components: [] });
    return;
  }
  if (interaction.user.id !== pending.ownerId || interaction.user.id !== config.ownerId) {
    await interaction.reply({ content: 'Only the Ømni owner can confirm this data wipe.', ephemeral: true });
    return;
  }
  pendingResets.delete(nonce);
  if (action === 'cancel') {
    await interaction.update({ embeds: [embed('Wipe Cancelled', 'No user data was changed.')], components: [] });
    return;
  }
  if (action !== 'confirm') {
    await interaction.update({ embeds: [embed('Invalid Confirmation', 'No user data was changed.', 0xc0392b)], components: [] });
    return;
  }
  store.hardResetUser(pending.targetId);
  await interaction.update({ embeds: [embed('Data Wipe Complete', `All stored Ømni data for <@${pending.targetId}> has been erased.`)], components: [] });
}

function handleInteraction(interaction) {
  return dispatchInteraction(interaction).catch(async (error) => {
    console.error('[Ømni] Interaction failed:', error);
    const response = { content: 'Ømni could not complete that confirmation. No further action was taken.', ephemeral: true };
    if (interaction.replied || interaction.deferred) await interaction.followUp(response).catch(() => {});
    else await interaction.reply(response).catch(() => {});
  });
}

module.exports = {
  commands: [...new Set(commands)],
  registry,
  dispatchMessage,
  handleInteraction,
  pendingResets,
};
