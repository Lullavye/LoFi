'use strict';

const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, ModalBuilder,
  PermissionFlagsBits, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const crypto = require('node:crypto');
const vm = require('node:vm');
const store = require('./db');
const economy = require('./economy');
const companions = require('./companions');
const tickets = require('./tickets');
const moderation = require('./moderation');
const shop = require('./shop');
const config = require('./config');
const mint = require('./modules/ai');

const pendingResets = new Map();
const pendingPetWizards = new Map();
const commandCooldowns = new Map();
const gameRounds = new Map();
const CATEGORY_NAMES = {
  economy: '💰 Economy',
  shop: '🛍️ Shop & Items',
  stocks: '📈 Stocks',
  pets: '🐾 Companions',
  bounties: '🎯 Bounties',
  games: '🎲 Games',
  tickets: '🎫 Tickets',
  moderation: '🛡️ Moderation',
  utility: '✨ Utility & Info',
  casino: '🎰 Casino',
  social: '💞 Social',
  farm: '🌱 Farm',
  profile: '🪪 Profile',
  staff: '🛡️ Staff',
  owner: '🔒 Owner Atlas',
};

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

function progressBar(value, max = 100, width = 12) {
  const filled = Math.round(Math.max(0, Math.min(max, value)) / max * width);
  return `${'▓'.repeat(filled)}${'░'.repeat(width - filled)} **${Math.round(value)}%**`;
}

function petProfileEmbed(pet, ownerId) {
  const embedCard = new EmbedBuilder()
    .setColor(0x9b7bff)
    .setAuthor({ name: 'Ømni · Companion Profile' })
    .setTitle(`${pet.speciesEmoji} ${pet.name} · ${pet.rarity || 'Common'} ${pet.species}`)
    .setDescription(`**${pet.stage}** · ${pet.personality || 'Curious'} · ${pet.mood}\nOwner: <@${ownerId}>${pet.bio ? `\n\n> ${pet.bio}` : ''}`)
    .addFields(
      { name: '❤️ Health', value: progressBar(pet.health), inline: true },
      { name: '🍖 Hunger', value: progressBar(pet.hunger), inline: true },
      { name: '💖 Happiness', value: progressBar(pet.happiness), inline: true },
      { name: '⚡ Energy', value: progressBar(pet.energy), inline: true },
      { name: `✨ XP · ${pet.xpToNextLevel} to next level`, value: progressBar(pet.xpIntoLevel, 100), inline: true },
      { name: 'Companion Details', value: `**Level:** ${pet.level} · **Age:** ${pet.ageDays} day(s)\n**Fed:** ${pet.times_fed} · **Played:** ${pet.times_played} · **Rested:** ${pet.times_rested}\n**Care streak:** ${pet.care_streak} day(s)\n**Equipped:** ${pet.equipped_item || 'Nothing'}\n**Motto:** ${pet.bio || 'Not set — use `!petbio <text>`'}` },
    )
    .setFooter({ text: `Trait: ${pet.personality || 'Curious'} · Stats decay over time` })
    .setTimestamp();
  return embedCard;
}

function petCareButtons(ownerId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`petcare:feed:${ownerId}`).setLabel('Feed').setEmoji('🍖').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`petcare:play:${ownerId}`).setLabel('Play').setEmoji('🎾').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`petcare:rest:${ownerId}`).setLabel('Rest').setEmoji('💤').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`petcare:item:${ownerId}`).setLabel('Equip / Use Item').setEmoji('✨').setStyle(ButtonStyle.Secondary),
  );
}

function speciesWizardRows(nonce) {
  const species = Object.keys(companions.SPECIES);
  return [0, 1].map((rowIndex) => new ActionRowBuilder().addComponents(
    ...species.slice(rowIndex * 5, rowIndex * 5 + 5).map((name) => new ButtonBuilder()
      .setCustomId(`petwizard:species:${nonce}:${name}`)
      .setLabel(name[0].toUpperCase() + name.slice(1))
      .setEmoji(companions.SPECIES[name])
      .setStyle(ButtonStyle.Secondary)),
  ));
}

function petDetailsModal(nonce) {
  return new ModalBuilder()
    .setCustomId(`petwizard:details:${nonce}`)
    .setTitle('Companion Details')
    .addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('name').setLabel('Companion name').setStyle(TextInputStyle.Short).setMaxLength(24).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('age').setLabel('Age (0–99)').setStyle(TextInputStyle.Short).setMaxLength(2).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('personality').setLabel('Personality trait').setPlaceholder(companions.PERSONALITIES.join(', ')).setStyle(TextInputStyle.Short).setMaxLength(24).setRequired(true)),
    );
}

function petAvatarModal(nonce) {
  return new ModalBuilder()
    .setCustomId(`petwizard:avatar-url:${nonce}`)
    .setTitle('Companion Avatar')
    .addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('avatar').setLabel('HTTPS image URL (leave blank to skip)')
        .setStyle(TextInputStyle.Short).setMaxLength(500).setRequired(false),
    ));
}

function formatBondTime(value) {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 'Not bonded yet';
  const seconds = Math.floor(timestamp > 1_000_000_000_000 ? timestamp / 1000 : timestamp);
  if (seconds < 946_684_800) return 'Not bonded yet';
  return `<t:${seconds}:R>`;
}

function wizardPetCard(pet, ownerId) {
  const card = new EmbedBuilder()
    .setColor(0x9b7bff)
    .setAuthor({ name: 'Ømni · Companion Card' })
    .setTitle(`${pet.speciesEmoji} ${pet.name}`)
    .setDescription(`Owner: <@${ownerId}>\n**${pet.species}** · Age ${pet.pet_age} · **${pet.personality}**\n${pet.quirk}`)
    .addFields(
      { name: '🍖 Hunger', value: progressBar(pet.hunger), inline: true },
      { name: '💗 Happiness', value: progressBar(pet.happiness), inline: true },
      { name: '🎁 Bond Bonus', value: progressBar(pet.bond_bonus || 0), inline: true },
      { name: 'Latest noise', value: pet.latest_noise || 'A happy little chirp', inline: true },
      { name: 'Bond', value: formatBondTime(pet.bond_at), inline: true },
    )
    .setFooter({ text: `Ømni · ${pet.rarity} companion` })
    .setTimestamp();
  if (pet.avatar_url) card.setThumbnail(pet.avatar_url);
  return card;
}

async function completePetWizard(interaction, nonce, avatarUrl = null) {
  const wizard = pendingPetWizards.get(nonce);
  if (!wizard || wizard.expiresAt <= Date.now()) throw new Error('This adoption session expired. Run `!owo` to start again.');
  if (interaction.user.id !== wizard.ownerId) {
    await interaction.reply({ content: 'Only the person who started this adoption can complete it.', ephemeral: true });
    return;
  }
  const pet = store.db.transaction(() => {
    companions.adopt(wizard.ownerId, wizard.name, wizard.species);
    store.db.prepare(`
      UPDATE pets SET pet_age = ?, personality = ?, avatar_url = ?, quirk = ?,
        bond_bonus = 0, bond_at = NULL, latest_noise = ?
      WHERE owner_id = ?
    `).run(wizard.age, wizard.personality, avatarUrl, companions.SPECIES_QUIRKS[wizard.species], companions.SPECIES_NOISES[wizard.species], wizard.ownerId);
    return companions.getPet(wizard.ownerId);
  })();
  const card = wizardPetCard(pet, wizard.ownerId);
  if (interaction.channel?.send) await interaction.channel.send({ embeds: [card] });
  pendingPetWizards.delete(nonce);
  await interaction.reply({
    content: 'Your companion card is ready!',
    embeds: interaction.channel?.send ? [] : [card],
    ephemeral: true,
  });
}

async function dispatchPetWizardInteraction(interaction) {
  const [, step, nonce, species] = interaction.customId.split(':');
  const wizard = pendingPetWizards.get(nonce);
  if (!wizard || wizard.expiresAt <= Date.now()) {
    pendingPetWizards.delete(nonce);
    if (interaction.isRepliable()) await interaction.reply({ content: 'This adoption session expired. Run `!owo` to start again.', ephemeral: true });
    return;
  }
  if (interaction.user.id !== wizard.ownerId) {
    await interaction.reply({ content: 'Only the person who started this adoption can use these controls.', ephemeral: true });
    return;
  }
  if (interaction.isButton()) {
    if (step === 'species' && Object.hasOwn(companions.SPECIES, species)) {
      wizard.species = species;
      await interaction.showModal(petDetailsModal(nonce));
      return;
    }
    if (step === 'avatar') {
      await interaction.showModal(petAvatarModal(nonce));
      return;
    }
    if (step === 'skip') {
      await completePetWizard(interaction, nonce);
      return;
    }
  }
  if (interaction.isModalSubmit() && step === 'details') {
    const name = interaction.fields.getTextInputValue('name').trim();
    const ageText = interaction.fields.getTextInputValue('age').trim();
    const personality = interaction.fields.getTextInputValue('personality').trim();
    const age = Number(ageText);
    if (!/^(?:0|[1-9]\d?)$/.test(ageText) || age > 99) throw new Error('Age must be a whole number between 0 and 99.');
    const selectedPersonality = companions.PERSONALITIES.find((trait) => trait.toLowerCase() === personality.toLowerCase());
    if (!selectedPersonality) throw new Error(`Choose a personality from: ${companions.PERSONALITIES.join(', ')}.`);
    wizard.name = name;
    wizard.age = age;
    wizard.personality = selectedPersonality;
    await interaction.reply({
      content: `**Step 3 of 3 · Avatar**\n${wizard.name} the ${wizard.species} — ${companions.SPECIES_QUIRKS[wizard.species]}`,
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`petwizard:avatar:${nonce}`).setLabel('Add avatar URL').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`petwizard:skip:${nonce}`).setLabel('Skip').setStyle(ButtonStyle.Secondary),
      )],
      ephemeral: true,
    });
    return;
  }
  if (interaction.isModalSubmit() && step === 'avatar-url') {
    const text = interaction.fields.getTextInputValue('avatar').trim();
    let avatarUrl = null;
    if (text) {
      let parsed;
      try { parsed = new URL(text); } catch { throw new Error('Enter a valid HTTPS avatar image URL, or leave it blank.'); }
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Avatar URLs must use HTTPS and cannot include credentials.');
      avatarUrl = parsed.toString();
    }
    await completePetWizard(interaction, nonce, avatarUrl);
  }
}

const commands = [
  {
    name: 'help', aliases: ['commands'], description: 'Show the command guide.', usage: '[command]',
    category: 'utility',
    async run({ message, args, prefix, isOwner }) {
      if (args[0]) {
        const category = Object.keys(CATEGORY_NAMES).find((key) => key === args[0].toLowerCase() || CATEGORY_NAMES[key].toLowerCase().includes(args[0].toLowerCase()));
        if (category) {
          if (category === 'owner' && !isOwner) return message.reply({ embeds: [embed('Command Guide', 'That command category is not available.')] });
          const visible = getVisibleCommands(message.author.id).filter((command) => command.category === category);
          if (!visible.length) return message.reply({ embeds: [embed('Command Guide', 'No commands are available in that category.')] });
          const lines = visible.map((command) => `**${prefix}${command.name}** — ${command.description}`);
          return message.reply({ embeds: [embed(CATEGORY_NAMES[category], lines.join('\n'))] });
        }
        const command = registry.get(args[0].toLowerCase());
        if ((command?.ownerOnly || command?.hidden) && !isOwner) return message.reply({ embeds: [embed('Command Guide', 'That command is not available.')] });
        if (!command) throw new Error('I could not find that command.');
        return message.reply({ embeds: [embed(`${prefix}${command.name}`, `${command.description}\n\n**Usage:** \`${prefix}${command.name} ${command.usage || ''}\``)] });
      }
      const visible = getVisibleCommands(message.author.id);
      const sections = Object.keys(CATEGORY_NAMES)
        .filter((category) => category !== 'owner' || isOwner)
        .map((category) => {
          const entries = visible.filter((command) => command.category === category);
          return entries.length ? `**${CATEGORY_NAMES[category]}**\n${entries.map((command) => `\`${prefix}${command.name}\``).join(' · ')}` : null;
        })
        .filter(Boolean);
      return message.reply({ embeds: [embed('Ømni Command Guide', `Welcome! Commands start with \`${prefix}\`. Choose a category to explore.\n\n${sections.join('\n\n')}`)] });
    },
  },
  {
    name: 'mint', aliases: [], category: 'utility', description: 'Chat with Mint, Ømni’s cozy AI companion.', usage: '<message|clear>',
    async run({ message, args }) {
      if (args[0]?.toLowerCase() === 'clear') {
        mint.clearMemory(message.author.id);
        return message.reply('Mint’s chat memory is cleared. Fresh lo-fi page, fresh start. 🌙');
      }
      let prompt = args.join(' ').replace(/<@!?\d+>/g, '').trim();
      if (!prompt && message.reference) {
        const referenced = await message.fetchReference().catch(() => null);
        if (referenced?.author?.id === message.client.user.id && referenced.content) {
          prompt = `Continue our conversation, responding to this message: "${referenced.content.slice(0, 1000)}"`;
        }
      }
      if (!prompt) {
        return message.reply(`Tell Mint what’s on your mind: \`${config.prefix}mint <message>\`. Reply to Mint with \`${config.prefix}mint\` to continue a thread.`);
      }
      const result = await mint.respond({ userId: message.author.id, prompt });
      await message.reply(result.chunks[0]);
      for (const chunk of result.chunks.slice(1)) await message.channel.send(chunk);
    },
  },
  {
    name: 'site', aliases: ['website'], category: 'utility', description: 'Open the Ømni website and live marketplace.',
    async run({ message }) {
      const url = process.env.WEBSITE_URL || 'https://sylkin.cfd/lofi';
      return message.reply({
        content: `Explore Ømni online: ${url}`,
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel('Open Ømni Website').setStyle(ButtonStyle.Link).setURL(url),
        )],
      });
    },
  },
  {
    name: 'remove', aliases: [], category: 'shop', description: 'Discard an item from your inventory.', usage: '<item|id> [qty]',
    async run({ message, args }) {
      const quantity = /^\d+$/.test(args.at(-1) || '') ? args.pop() : 1;
      const removed = shop.removeInventory(message.author.id, args.join(' '), quantity, message.guildId);
      return message.reply({ embeds: [embed('Item Removed', `Discarded **${removed.quantity} × ${removed.item.name}** from your inventory.`)] });
    },
  },
  {
    name: 'balance', aliases: ['wallet', 'bal'], description: 'Check your credit balance.',
    category: 'economy',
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
    name: 'market', aliases: [], description: 'View the market, or buy and sell shares.', usage: '[buy|sell SYMBOL shares]',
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
    name: 'pet', aliases: ['companion', 'pets', 'petprofile', 'petstats', 'mypet', 'petinfo', 'petstatus', 'petlist'], description: 'View your companion profile, or view another member’s companion.', usage: '[@user]',
    async run({ message }) {
      const owner = message.mentions.users.first() || message.author;
      const pet = companions.getPet(owner.id);
      if (!pet) throw new Error(`${owner.id === message.author.id ? 'You do' : `${owner.username} does`} not have a companion yet.`);
      return message.reply({
        embeds: [petProfileEmbed(pet, owner.id)],
        components: [petCareButtons(owner.id)],
      });
    },
  },
  {
    name: 'bounty', aliases: [], description: 'Fund a bounty for a member in this server.', usage: '@user amount',
    async run({ message, args }) {
      if (!message.guild) throw new Error('Bounties can only be created in a server.');
      const target = message.mentions.users.first();
      if (!target || target.bot) throw new Error('Mention a non-bot user for the bounty.');
      const reason = args.slice(2).join(' ');
      const id = economy.bounty(message.guild.id, message.author.id, target.id, args[1], reason);
      return message.reply({ embeds: [embed('Bounty Posted', `Bounty **#${id}** is live for ${target}: **${Number(args[1]).toLocaleString()} credits**.${reason ? `\nReason: ${reason}` : ''}`)] });
    },
  },
  {
    name: 'coinflip', aliases: ['flip', 'cf'], description: 'Wager credits on a coin flip.', usage: 'amount [heads|tails]',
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
    category: 'games',
    async run({ message }) {
      return message.reply({ embeds: [embed('Counting Game', 'Count upward by posting the next number in this channel. Different members must take consecutive turns; an incorrect number resets the count.') ] });
    },
  },
  {
    name: 'shop', aliases: [], category: 'shop', description: 'Browse over one million deterministic items by page, search, category, or rarity.', usage: '[page] [--q text] [--category name] [--rarity tier]',
    async run({ message, args, prefix }) {
      let page = 1;
      let query = '';
      let category = '';
      let rarity = '';
      for (let index = 0; index < args.length; index += 1) {
        const [flag, inlineValue] = args[index].split(/=(.*)/s, 2);
        if (flag === '--q' || flag === '--category' || flag === '--rarity') {
          const value = inlineValue ?? args[++index] ?? '';
          if (flag === '--q') query = value;
          if (flag === '--category') category = value;
          if (flag === '--rarity') rarity = value;
        } else if (index === 0 && /^\d+$/.test(args[index])) page = Number(args[index]);
        else query = [query, args[index]].filter(Boolean).join(' ');
      }
      const result = shop.browseProcedural({ page, limit: 8, q: query, category, rarity });
      if (!result.items.length) throw new Error('No procedural items matched those filters.');
      const lines = result.items.map((item) => `${item.emoji} **${item.name}** · \`${item.id}\`\n${item.rarity} · **${item.price.toLocaleString()}** credits · resale **${item.resaleValue.toLocaleString()}** — ${item.description}`);
      const url = process.env.WEBSITE_URL || 'https://sylkin.cfd/lofi';
      return message.reply({
        embeds: [embed(`🛍️ Ømni Procedural Shop · ${category || rarity || query || 'All Items'}`, `${lines.join('\n\n')}\n\nPage **${result.page}/${result.pages}** · **${result.total.toLocaleString()}** matches · **${result.catalogTotal.toLocaleString()}** generated items\nBuy with \`${prefix}buy <itemId|name> [qty]\` · Search with \`${prefix}shop --q mint --rarity Rare\`.`)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel('Browse Ømni Online').setStyle(ButtonStyle.Link).setURL(url),
        )],
      });
    },
  },
  {
    name: 'buy', aliases: [], category: 'shop', description: 'Purchase an item atomically.', usage: '<item|id> [qty]',
    async run({ message, args }) {
      const quantity = /^\d+$/.test(args.at(-1) || '') ? args.pop() : 1;
      if (!args.length) throw new Error('Use `!buy <item name or ID> [quantity]`.');
      const purchase = shop.buy(message.author.id, args.join(' '), quantity, message.guildId);
      if (purchase.item.role_id) {
        const role = await message.guild.roles.fetch(purchase.item.role_id).catch(() => null);
        const member = await message.guild.members.fetch(message.author.id).catch(() => null);
        if (!role || !member) {
          store.db.transaction(() => {
            store.db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(purchase.cost, message.author.id);
            store.db.prepare('DELETE FROM user_inventory WHERE user_id = ? AND item_id = ?').run(message.author.id, purchase.item.id);
          })();
          throw new Error('The role could not be found or assigned; your purchase was refunded.');
        }
        try {
          await member.roles.add(role, 'Purchased from the Ømni shop');
        } catch (error) {
          store.db.transaction(() => {
            store.db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(purchase.cost, message.author.id);
            store.db.prepare('DELETE FROM user_inventory WHERE user_id = ? AND item_id = ?').run(message.author.id, purchase.item.id);
          })();
          throw new Error(`Could not assign the role; your purchase was refunded. ${error.message}`);
        }
      }
      return message.reply({ embeds: [embed('Purchase Complete', `${purchase.item.emoji} Bought **${purchase.quantity} × ${purchase.item.name}** for **${purchase.cost.toLocaleString()} credits**.\nBalance: **${purchase.balance.toLocaleString()} credits**.`)] });
    },
  },
  {
    name: 'sell', aliases: [], category: 'shop', description: 'Sell owned items back for 60% of shop price.', usage: '<item|id> [qty]',
    async run({ message, args }) {
      const quantity = /^\d+$/.test(args.at(-1) || '') ? args.pop() : 1;
      const sale = shop.sell(message.author.id, args.join(' '), quantity, message.guildId);
      return message.reply({ embeds: [embed('Sale Complete', `Sold **${sale.quantity} × ${sale.item.name}** for **${sale.payout.toLocaleString()} credits**.\nBalance: **${sale.balance.toLocaleString()} credits**.`)] });
    },
  },
  {
    name: 'inventory', aliases: ['inv', 'bag'], category: 'shop', description: 'View your items grouped by category.',
    async run({ message }) {
      const items = shop.inventory(message.author.id, message.guildId);
      if (!items.length) return message.reply({ embeds: [embed('Your Inventory', 'Your bag is empty. Browse `!shop` to find something you like.')] });
      const groups = new Map();
      for (const item of items) {
        if (!groups.has(item.category)) groups.set(item.category, []);
        groups.get(item.category).push(`${item.emoji} **${item.name}** × ${item.quantity} · \`${item.item_id}\``);
      }
      return message.reply({ embeds: [embed('Your Inventory', [...groups.entries()].map(([category, lines]) => `**${category}**\n${lines.join('\n')}`).join('\n\n').slice(0, 4000))] });
    },
  },
  {
    name: 'use', aliases: [], category: 'shop', description: 'Consume or activate an item in your inventory.', usage: '<item|id> [new pet name]',
    async run({ message, args }) {
      if (!args.length) throw new Error('Use `!use <item name or ID>`.');
      let itemName = args[0];
      let petName = args.slice(1).join(' ');
      for (let length = 1; length <= args.length; length += 1) {
        const candidate = args.slice(0, length).join(' ');
        if (shop.resolveItem(candidate, message.guildId)) {
          itemName = candidate;
          petName = args.slice(length).join(' ');
        }
      }
      const result = shop.use(message.author.id, itemName, message.guildId, petName);
      return message.reply({ embeds: [embed(`Used ${result.item.emoji} ${result.item.name}`, result.message)] });
    },
  },
  {
    name: 'iteminfo', aliases: [], category: 'shop', description: 'See item details, price, rarity, and effect.', usage: '<item|id>',
    async run({ message, args }) {
      const item = shop.resolveItem(args.join(' '), message.guildId);
      if (!item) throw new Error('I could not find that item.');
      return message.reply({ embeds: [embed(`${item.emoji} ${item.name}`, `**ID:** \`${item.id}\`\n**Category:** ${item.category}\n**Rarity:** ${item.rarity}\n**Price:** ${item.price.toLocaleString()} credits\n**Effect:** ${item.description}${item.role_id ? `\n**Role reward:** <@&${item.role_id}>` : ''}`)] });
    },
  },
  {
    name: 'gift', aliases: [], category: 'shop', description: 'Give an owned item to another member.', usage: '@user <item|id> [qty]',
    async run({ message, args }) {
      const recipient = message.mentions.users.first();
      if (!recipient || recipient.bot) throw new Error('Mention a non-bot member to receive the gift.');
      const quantity = /^\d+$/.test(args.at(-1) || '') ? args.pop() : 1;
      const itemName = args.filter((arg) => !/^<@!?\d+>$/.test(arg)).join(' ');
      const result = shop.gift(message.author.id, recipient.id, itemName, quantity, message.guildId);
      return message.reply({ embeds: [embed('Gift Sent', `🎁 Sent **${result.quantity} × ${result.item.name}** to ${recipient}.`)] });
    },
  },
  {
    name: 'shopadd', aliases: [], category: 'shop', description: 'Add a server custom item or role reward (Manage Server).', usage: '<price> <name> | role @role <price> <name>',
    async run({ message, args }) {
      if (!message.guild || !message.member.permissions.has(PermissionFlagsBits.ManageGuild)) throw new Error('This command requires Manage Server permission.');
      const role = message.mentions.roles.first();
      let item;
      if (args[0]?.toLowerCase() === 'role') {
        if (!role || !/^\d+$/.test(args[2] || '')) throw new Error('Use `!shopadd role @role <price> <name>`.');
        item = shop.addCustom({ guildId: message.guild.id, name: args.slice(3).join(' ') || role.name, price: args[2], description: `Purchasable server role: ${role.name}`, roleId: role.id, createdBy: message.author.id });
      } else {
        if (!/^\d+$/.test(args[0] || '') || args.length < 2) throw new Error('Use `!shopadd <price> <item name and description>`.');
        const label = args.slice(1).join(' ');
        item = shop.addCustom({ guildId: message.guild.id, name: label.split('|')[0].trim(), price: args[0], description: label.split('|')[1]?.trim() || 'A custom server shop item.', createdBy: message.author.id });
      }
      return message.reply({ embeds: [embed('Custom Item Added', `${item.emoji} **${item.name}** is available for **${item.price} credits**.\nID: \`${item.id}\``)] });
    },
  },
  {
    name: 'shopremove', aliases: [], category: 'shop', description: 'Remove a server custom shop item (Manage Server).', usage: '<item|id>',
    async run({ message, args }) {
      if (!message.guild || !message.member.permissions.has(PermissionFlagsBits.ManageGuild)) throw new Error('This command requires Manage Server permission.');
      const item = shop.removeCustom(message.guild.id, args.join(' '));
      return message.reply({ embeds: [embed('Custom Item Removed', `${item.name} was removed from this server’s shop.`)] });
    },
  },
  {
    name: 'weekly', aliases: [], category: 'economy', description: 'Claim your 500-credit weekly reward.', cooldownMs: 1000,
    async run({ message }) { return rewardReply(message, economy.timed(message.author.id, 'weekly'), 'Weekly Reward'); },
  },
  {
    name: 'work', aliases: [], category: 'economy', description: 'Work a shift for credits (one-hour cooldown).', cooldownMs: 1000,
    async run({ message }) { return rewardReply(message, economy.timed(message.author.id, 'work'), 'Work Shift'); },
  },
  {
    name: 'beg', aliases: [], category: 'economy', description: 'Ask around for a few credits (30-minute cooldown).', cooldownMs: 1000,
    async run({ message }) { return rewardReply(message, economy.timed(message.author.id, 'beg'), 'A Kind Stranger'); },
  },
  {
    name: 'crime', aliases: [], category: 'economy', description: 'Attempt a risky credit heist (two-hour cooldown).', cooldownMs: 1000,
    async run({ message }) { return rewardReply(message, economy.timed(message.author.id, 'crime'), 'Risky Business'); },
  },
  {
    name: 'rob', aliases: [], category: 'economy', description: 'Attempt to rob a member (four-hour cooldown).', usage: '@user',
    async run({ message }) {
      const target = message.mentions.users.first();
      if (!target || target.bot) throw new Error('Mention a non-bot user to target.');
      if (target.id === message.author.id) throw new Error('You cannot rob yourself.');
      return rewardReply(message, economy.timed(message.author.id, 'rob', target.id), 'Robbery Attempt');
    },
  },
  {
    name: 'deposit', aliases: ['dep'], category: 'economy', description: 'Move wallet credits into your bank.', usage: '<amount|all>',
    async run({ message, args }) {
      const result = economy.bank(message.author.id, 'deposit', args[0]);
      return message.reply({ embeds: [embed('Deposit Complete', `Wallet: **${result.balance.toLocaleString()}** · Bank: **${result.bank.toLocaleString()}**`)] });
    },
  },
  {
    name: 'withdraw', aliases: ['with'], category: 'economy', description: 'Move bank credits into your wallet.', usage: '<amount>',
    async run({ message, args }) {
      const result = economy.bank(message.author.id, 'withdraw', args[0]);
      return message.reply({ embeds: [embed('Withdrawal Complete', `Wallet: **${result.balance.toLocaleString()}** · Bank: **${result.bank.toLocaleString()}**`)] });
    },
  },
  {
    name: 'leaderboard', aliases: ['lb'], category: 'economy', description: 'Show the top ten wallets and banks.',
    async run({ message }) {
      const rows = store.leaderboard(10);
      const lines = rows.map((row, index) => `**${index + 1}.** <@${row.user_id}> — **${row.total.toLocaleString()} credits**`);
      return message.reply({ embeds: [embed('Ømni Rich List', lines.join('\n') || 'No balances yet.')] });
    },
  },
  {
    name: 'stocks', aliases: [], category: 'stocks', description: 'View current stock prices and your holdings.',
    async run({ message }) {
      const market = economy.market(message.author.id);
      return message.reply({ embeds: [embed('Stock Board', `${Object.entries(market.prices).map(([symbol, price]) => `**${symbol}** · ${price} credits/share`).join('\n')}\n\nBuy with \`!stockbuy OMNI 2\`.`)] });
    },
  },
  {
    name: 'stockbuy', aliases: [], category: 'stocks', description: 'Buy stock shares.', usage: '<symbol> <shares>',
    async run({ message, args }) {
      const trade = economy.trade(message.author.id, 'buy', args[0], args[1]);
      return message.reply({ embeds: [embed('Shares Purchased', `Bought ${args[1]} **${String(args[0]).toUpperCase()}** for **${trade.cost} credits**.`)] });
    },
  },
  {
    name: 'stocksell', aliases: [], category: 'stocks', description: 'Sell stock shares.', usage: '<symbol> <shares>',
    async run({ message, args }) {
      const trade = economy.trade(message.author.id, 'sell', args[0], args[1]);
      return message.reply({ embeds: [embed('Shares Sold', `Sold ${args[1]} **${String(args[0]).toUpperCase()}** for **${trade.cost} credits**.`)] });
    },
  },
  {
    name: 'portfolio', aliases: ['pf'], category: 'stocks', description: 'View your current stock portfolio.',
    async run({ message }) {
      const portfolio = economy.portfolio(message.author.id);
      return message.reply({ embeds: [embed('Your Portfolio', `${portfolio.holdings.map((row) => `**${row.symbol}** × ${row.shares} · ${(row.shares * portfolio.prices[row.symbol]).toLocaleString()} credits`).join('\n') || 'No shares owned.'}\n\nMarket value: **${portfolio.value.toLocaleString()} credits**`)] });
    },
  },
  {
    name: 'adopt', aliases: [], category: 'pets', description: 'Adopt a companion species and give it a name.', usage: '<species> <name>',
    async run({ message, args }) {
      const species = args.shift();
      const pet = companions.adopt(message.author.id, args.join(' '), species);
      return message.reply({ embeds: [embed('A New Companion', `${pet.speciesEmoji} **${pet.name}** the ${pet.species} joined your family!\nPersonality: **${pet.personality}** · Rarity: **${pet.rarity}**\nUse \`!pet\` to see their profile card.`)] });
    },
  },
  {
    name: 'feed', aliases: [], category: 'pets', description: 'Feed your companion.', cooldownMs: 10_000,
    async run({ message }) {
      const result = companions.care(message.author.id, 'feed');
      return message.reply({ embeds: [embed('Pet Fed', `${result.reaction} **${result.pet.name}** is now at ${result.pet.hunger}% hunger and earned ${10 + result.bonusXp} XP.`)] });
    },
  },
  {
    name: 'play', aliases: [], category: 'pets', description: 'Play with your companion.', cooldownMs: 10_000,
    async run({ message }) {
      const result = companions.care(message.author.id, 'play');
      return message.reply({ embeds: [embed('Play Time', `${result.reaction} **${result.pet.name}** earned ${15 + result.bonusXp} XP.`)] });
    },
  },
  {
    name: 'rest', aliases: [], category: 'pets', description: 'Let your companion rest.',
    async run({ message }) {
      const result = companions.care(message.author.id, 'rest');
      return message.reply({ embeds: [embed('Rest Time', `${result.reaction} **${result.pet.name}** recovered energy and earned ${8 + result.bonusXp} XP.`)] });
    },
  },
  {
    name: 'petrename', aliases: [], category: 'pets', description: 'Rename your companion (or use a Rename Tag).', usage: '<name>',
    async run({ message, args }) {
      const name = args.join(' ').trim().slice(0, 24);
      if (!name) throw new Error('Provide a new name.');
      const pet = companions.getPet(message.author.id);
      if (!pet) throw new Error('Adopt a companion first with `!adopt <species> <name>`.');
      const stored = store.db.prepare('SELECT rename_used FROM pets WHERE owner_id = ?').get(message.author.id);
      if (!stored.rename_used) {
        const renamed = companions.rename(message.author.id, name);
        return message.reply({ embeds: [embed('Name Changed', `${renamed.speciesEmoji} Your companion is now **${renamed.name}**. Your free rename was used.`)] });
      }
      const tag = shop.inventory(message.author.id).find((item) => item.effect === 'rename');
      if (!tag) throw new Error('You need a Rename Tag from `!petshop` or `!shop` to rename your companion.');
      const result = shop.use(message.author.id, tag.item_id, message.guildId, name);
      store.db.prepare('UPDATE pets SET rename_used = 1 WHERE owner_id = ?').run(message.author.id);
      return message.reply({ embeds: [embed('Name Changed', result.message)] });
    },
  },
  {
    name: 'petbio', aliases: [], category: 'pets', description: 'Set a short custom bio or motto for your companion.', usage: '<text>',
    async run({ message, args }) {
      const pet = companions.setBio(message.author.id, args.join(' '));
      return message.reply({ embeds: [embed('Companion Motto Updated', `**${pet.name}**\n> ${pet.bio}`)] });
    },
  },
  {
    name: 'petequip', aliases: [], category: 'pets', description: 'Equip an accessory from your inventory.', usage: '<item>',
    async run({ message, args }) {
      const query = args.join(' ').trim().toLowerCase();
      if (!query) throw new Error('Provide an accessory name from your inventory.');
      const item = shop.inventory(message.author.id, message.guildId).find((entry) => entry.item_id.toLowerCase() === query || entry.name.toLowerCase() === query);
      const pet = companions.equip(message.author.id, item);
      return message.reply({ embeds: [embed('Accessory Equipped', `✨ **${pet.name}** is wearing **${pet.equipped_item}** (+5 health, happiness, and energy while equipped).`)] });
    },
  },
  {
    name: 'petunequip', aliases: [], category: 'pets', description: 'Remove your companion’s equipped accessory.',
    async run({ message }) {
      const pet = companions.unequip(message.author.id);
      return message.reply({ embeds: [embed('Accessory Removed', `**${pet.name}** is no longer wearing an accessory.`)] });
    },
  },
  {
    name: 'petlb', aliases: [], category: 'pets', description: 'View the global companion leaderboard.',
    async run({ message }) {
      const leaders = companions.leaderboard();
      const lines = leaders.map((pet, index) => `**${index + 1}.** <@${pet.owner_id}> · ${pet.speciesEmoji || companions.SPECIES[pet.species] || '🐾'} **${pet.name}** — Lv. ${pet.level} · ${pet.happiness}% happiness`);
      return message.reply({ embeds: [embed('Global Companion Leaderboard', lines.join('\n') || 'No companions have been adopted yet.')] });
    },
  },
  {
    name: 'petshop', aliases: [], category: 'pets', description: 'Browse supplies for your companion.',
    async run({ message }) {
      const result = shop.listItems({ guildId: message.guildId, category: 'Pet Supplies & Companions', pageSize: 20 });
      return message.reply({ embeds: [embed('Companion Shop', result.items.map((item) => `${item.emoji} **${item.name}** · ${item.price} credits — \`${item.id}\``).join('\n'))] });
    },
  },
  {
    name: 'owo', aliases: ['owostatus', 'owomute', 'owounmute', 'owocollect', 'owotalk', 'playpet', 'cfeed', 'cplay'],
    category: 'social', description: 'Start Ømni’s three-step companion setup wizard.', cooldownMs: 3000,
    async run({ message }) {
      if (store.db.prepare('SELECT 1 FROM pets WHERE owner_id = ?').get(message.author.id)) {
        throw new Error('You already have a companion. View their card with `!pet`.');
      }
      const nonce = crypto.randomBytes(8).toString('hex');
      pendingPetWizards.set(nonce, { ownerId: message.author.id, expiresAt: Date.now() + 10 * 60_000 });
      setTimeout(() => pendingPetWizards.delete(nonce), 10 * 60_000).unref?.();
      const choices = Object.entries(companions.SPECIES_QUIRKS)
        .map(([species, quirk]) => `${companions.SPECIES[species]} **${species}** — ${quirk}`)
        .join('\n');
      return message.reply({
        embeds: [embed('Companion Setup · Step 1 of 3', `Choose a species to begin. Each companion has a little quirk:\n\n${choices}\n\nThen add a name, age, personality, and optional avatar.`)],
        components: speciesWizardRows(nonce),
      });
    },
  },
  {
    name: 'bounties', aliases: [], category: 'bounties', description: 'List active bounties in this server.',
    async run({ message }) {
      if (!message.guildId) throw new Error('Bounties are server-only.');
      const list = store.getBounties(message.guildId);
      return message.reply({ embeds: [embed('Active Bounties', list.map((item) => `**#${item.id}** · <@${item.target_id}> · ${item.amount} credits · by <@${item.creator_id}>${item.reason ? `\n↳ ${item.reason}` : ''}`).join('\n') || 'No active bounties.')] });
    },
  },
  {
    name: 'claimbounty', aliases: ['claim'], category: 'bounties', description: 'Claim a bounty placed on you.', usage: '<id>',
    async run({ message, args }) {
      if (!message.guildId) throw new Error('Bounties are server-only.');
      const bountyId = economy.integer(args[0], 'Bounty ID');
      const bounty = store.claimBountyById(message.guildId, bountyId, message.author.id, Date.now());
      if (!bounty) throw new Error('That active bounty could not be found.');
      return message.reply({ embeds: [embed('Bounty Claimed', `You claimed **${bounty.amount} credits**.`)] });
    },
  },
  {
    name: 'cancelbounty', aliases: [], category: 'bounties', description: 'Cancel your bounty and reclaim its escrow.', usage: '<id>',
    async run({ message, args }) {
      if (!message.guildId) throw new Error('Bounties are server-only.');
      const bounty = store.cancelBounty(message.guildId, economy.integer(args[0], 'Bounty ID'), message.author.id);
      return message.reply({ embeds: [embed('Bounty Cancelled', `Bounty #${bounty.id} cancelled; **${bounty.amount} credits** returned.`)] });
    },
  },
  {
    name: 'counting', aliases: [], category: 'games', description: 'Set this channel as counting channel or view its status.',
    async run({ message }) {
      if (!message.guildId) throw new Error('Counting is server-only.');
      const result = store.db.prepare(`
        INSERT INTO counting_state (guild_id, channel_id, last_number) VALUES (?, ?, 0)
        ON CONFLICT(guild_id, channel_id) DO NOTHING
      `).run(message.guildId, message.channelId);
      const status = store.db.prepare('SELECT last_number FROM counting_state WHERE guild_id = ? AND channel_id = ?').get(message.guildId, message.channelId);
      return message.reply({ embeds: [embed('Counting Channel', `${result.changes ? 'Counting is set up' : 'Counting status'} in this channel. Current number: **${status.last_number}**. Start with **1**.`)] });
    },
  },
  {
    name: 'slots', aliases: [], category: 'games', description: 'Spin the slots for a chance to win.', usage: '<wager>',
    cooldownMs: 2000,
    async run({ message, args }) {
      const symbols = ['🍒', '🍋', '🍇', '⭐', '💎'];
      const reels = Array.from({ length: 3 }, () => symbols[crypto.randomInt(symbols.length)]);
      const won = reels.every((symbol) => symbol === reels[0]);
      const result = store.transactCoinflip(message.author.id, economy.integer(args[0], 'Wager'), won, Date.now());
      return message.reply({ embeds: [embed('Slots', `${reels.join('  ')}\n${won ? `Jackpot! Paid ${result.payout} credits.` : 'No match this time.'}\nBalance: **${result.balance}**`)] });
    },
  },
  {
    name: 'dice', aliases: ['roll'], category: 'games', description: 'Roll a die; six wins your wager.', usage: '<wager>',
    cooldownMs: 2000,
    async run({ message, args }) {
      const roll = crypto.randomInt(1, 7);
      const result = store.transactCoinflip(message.author.id, economy.integer(args[0], 'Wager'), roll === 6, Date.now());
      return message.reply({ embeds: [embed('Dice Roll', `🎲 You rolled **${roll}**. ${roll === 6 ? `Won ${result.payout} credits!` : 'A six wins the wager.'}\nBalance: **${result.balance}**`)] });
    },
  },
  {
    name: '8ball', aliases: [], category: 'games', description: 'Ask the magic 8-ball a question.',
    async run({ message }) {
      const answers = ['Certainly.', 'It is looking good.', 'Ask again in a little while.', 'The signs are unclear.', 'Probably not.', 'Absolutely not.'];
      return message.reply({ embeds: [embed('🎱 Ømni 8-ball', answers[crypto.randomInt(answers.length)])] });
    },
  },
  {
    name: 'rps', aliases: [], category: 'games', description: 'Play rock-paper-scissors.', usage: '<rock|paper|scissors>',
    async run({ message, args }) {
      const choices = ['rock', 'paper', 'scissors'];
      const player = args[0]?.toLowerCase();
      if (!choices.includes(player)) throw new Error('Choose rock, paper, or scissors.');
      const bot = choices[crypto.randomInt(choices.length)];
      const outcome = player === bot ? 'It is a tie!' : (choices.indexOf(player) - choices.indexOf(bot) + 3) % 3 === 1 ? 'You win!' : 'Ømni wins this round.';
      return message.reply({ embeds: [embed('Rock, Paper, Scissors', `You chose **${player}**; Ømni chose **${bot}**.\n${outcome}`)] });
    },
  },
  {
    name: 'trivia', aliases: [], category: 'games', description: 'Start a trivia question in this channel.',
    async run({ message }) {
      const questions = [
        { question: 'What is the largest planet in our solar system?', answer: 'jupiter' },
        { question: 'How many sides does a hexagon have?', answer: '6' },
        { question: 'What is the chemical symbol for gold?', answer: 'au' },
      ];
      const item = questions[crypto.randomInt(questions.length)];
      gameRounds.set(`trivia:${message.channelId}`, { answer: item.answer, expiresAt: Date.now() + 60_000 });
      return message.reply({ embeds: [embed('Trivia', `${item.question}\nAnswer with \`!guess <answer>\` within 60 seconds.`)] });
    },
  },
  {
    name: 'guess', aliases: [], category: 'games', description: 'Guess the current trivia answer or start a number round.', usage: '<answer|1-10>',
    async run({ message, args }) {
      const round = gameRounds.get(`trivia:${message.channelId}`);
      if (round && round.expiresAt > Date.now()) {
        if (args.join(' ').toLowerCase() !== round.answer) throw new Error('Not quite—try again before the trivia round expires.');
        gameRounds.delete(`trivia:${message.channelId}`);
        return message.reply({ embeds: [embed('Correct!', '🎉 You got it! Here are 50 credits.') ] }).then(() => {
          store.db.prepare('INSERT OR IGNORE INTO accounts (user_id) VALUES (?)').run(message.author.id);
          store.db.prepare('UPDATE accounts SET balance = balance + 50 WHERE user_id = ?').run(message.author.id);
        });
      }
      const key = `number:${message.channelId}`;
      const numberRound = gameRounds.get(key);
      if (!numberRound || numberRound.expiresAt <= Date.now()) {
        const target = crypto.randomInt(1, 11);
        gameRounds.set(key, { answer: String(target), expiresAt: Date.now() + 60_000 });
        return message.reply({ embeds: [embed('Number Guess', 'I picked a number from **1 to 10**. Use `!guess <number>` within 60 seconds.')] });
      }
      const guess = economy.integer(args[0], 'Guess');
      if (guess !== Number(numberRound.answer)) return message.reply({ embeds: [embed('Number Guess', 'Not quite—try another number from 1 to 10.')] });
      gameRounds.delete(key);
      store.db.prepare('INSERT OR IGNORE INTO accounts (user_id) VALUES (?)').run(message.author.id);
      store.db.prepare('UPDATE accounts SET balance = balance + 75 WHERE user_id = ?').run(message.author.id);
      return message.reply({ embeds: [embed('Correct!', '🎉 You guessed it and earned **75 credits**!')] });
    },
  },
  {
    name: 'ticketsetup', aliases: [], category: 'tickets', description: 'Set the ticket category and optional staff role (Manage Channels).', usage: '[@category] [@staff-role]',
    async run({ message }) {
      if (!message.guild || !message.member.permissions.has(PermissionFlagsBits.ManageChannels)) throw new Error('This command requires Manage Channels permission.');
      const category = message.mentions.channels.first();
      const role = message.mentions.roles.first();
      if (category && category.type !== ChannelType.GuildCategory) throw new Error('Mention a category channel, not a text or voice channel.');
      store.db.prepare(`
        INSERT INTO guild_settings (guild_id, ticket_category_id, ticket_staff_role_id) VALUES (?, ?, ?)
        ON CONFLICT(guild_id) DO UPDATE SET ticket_category_id = COALESCE(excluded.ticket_category_id, ticket_category_id),
          ticket_staff_role_id = COALESCE(excluded.ticket_staff_role_id, ticket_staff_role_id)
      `).run(message.guildId, category?.id || null, role?.id || null);
      return message.reply({ embeds: [embed('Ticket Setup', `Ticket settings saved.${category ? ` Category: ${category}.` : ''}${role ? ` Staff role: ${role}.` : ''}`)] });
    },
  },
  {
    name: 'adduser', aliases: [], category: 'tickets', description: 'Add a member to the current ticket.', usage: '@user',
    async run({ message }) {
      const target = message.mentions.members.first();
      if (!target) throw new Error('Mention a member to add.');
      await tickets.addUser(message, target);
      return message.reply({ embeds: [embed('Ticket Updated', `${target} can now view this ticket.`)] });
    },
  },
  {
    name: 'timeout', aliases: ['mute'], category: 'moderation', description: 'Timeout a member (requires Moderate Members).', usage: '@user <duration> [reason]',
    async run({ message, args }) {
      const target = message.mentions.members.first();
      if (!target) throw new Error('Mention a member to timeout.');
      if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers) || !message.guild.members.me.permissions.has(PermissionFlagsBits.ModerateMembers)) throw new Error('Both you and Ømni need Moderate Members permission.');
      const duration = parseDuration(args[1]);
      if (!target.moderatable) throw new Error('I cannot timeout that member due to role hierarchy.');
      await target.timeout(duration, args.slice(2).join(' ') || `Requested by ${message.author.tag}`);
      return message.reply({ embeds: [embed('Member Timed Out', `${target.user.tag} was timed out for ${args[1]}.`)] });
    },
  },
  {
    name: 'unmute', aliases: [], category: 'moderation', description: 'Remove a member timeout (requires Moderate Members).', usage: '@user',
    async run({ message }) {
      const target = message.mentions.members.first();
      if (!target) throw new Error('Mention a member to unmute.');
      if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers) || !message.guild.members.me.permissions.has(PermissionFlagsBits.ModerateMembers)) throw new Error('Both you and Ømni need Moderate Members permission.');
      await target.timeout(null, `Timeout removed by ${message.author.tag}`);
      return message.reply({ embeds: [embed('Timeout Removed', `${target.user.tag} may speak again.`)] });
    },
  },
  {
    name: 'warn', aliases: [], category: 'moderation', description: 'Record a moderation warning.', usage: '@user [reason]',
    async run({ message, args }) {
      if (!message.guild || !message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) throw new Error('This command requires Moderate Members permission.');
      const target = message.mentions.users.first();
      if (!target || target.bot) throw new Error('Mention a non-bot member.');
      const reason = args.slice(1).join(' ') || 'No reason provided';
      store.db.prepare('INSERT INTO warnings (guild_id, user_id, moderator_id, reason, created_at) VALUES (?, ?, ?, ?, ?)').run(message.guildId, target.id, message.author.id, reason, Date.now());
      return message.reply({ embeds: [embed('Warning Recorded', `${target} has been warned.\nReason: ${reason}`)] });
    },
  },
  {
    name: 'warnings', aliases: [], category: 'moderation', description: 'List a member’s warnings.', usage: '@user',
    async run({ message }) {
      const target = message.mentions.users.first() || message.author;
      if (target.id !== message.author.id && !message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) throw new Error('Viewing another member’s warnings requires Moderate Members permission.');
      const warnings = store.db.prepare('SELECT id, reason, created_at FROM warnings WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT 10').all(message.guildId, target.id);
      return message.reply({ embeds: [embed(`Warnings · ${target.username}`, warnings.map((warning) => `**#${warning.id}** · ${warning.reason}`).join('\n') || 'No warnings on record.')] });
    },
  },
  {
    name: 'clearwarns', aliases: [], category: 'moderation', description: 'Clear warnings for a member (requires Moderate Members).', usage: '@user',
    async run({ message }) {
      if (!message.guild || !message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) throw new Error('This command requires Moderate Members permission.');
      const target = message.mentions.users.first();
      if (!target) throw new Error('Mention a member.');
      const result = store.db.prepare('DELETE FROM warnings WHERE guild_id = ? AND user_id = ?').run(message.guildId, target.id);
      return message.reply({ embeds: [embed('Warnings Cleared', `Removed ${result.changes} warning(s) for ${target}.`)] });
    },
  },
  {
    name: 'ping', aliases: [], category: 'utility', description: 'Check Ømni’s gateway latency.',
    async run({ message }) { return message.reply({ embeds: [embed('Pong!', `Gateway latency: **${Math.max(0, Math.round(message.client.ws.ping))} ms**`)] }); },
  },
  {
    name: 'stats', aliases: ['botinfo'], category: 'utility', description: 'View Ømni runtime and server statistics.',
    async run({ message }) { return message.reply({ embeds: [embed('Ømni Status', `Servers: **${message.client.guilds.cache.size}**\nUsers cached: **${message.client.users.cache.size}**\nUptime: **${formatDuration(message.client.uptime || 0)}**\nProcess: \`${process.pid}\``)] }); },
  },
  {
    name: 'serverinfo', aliases: [], category: 'utility', description: 'Show information about this server.',
    async run({ message }) {
      if (!message.guild) throw new Error('Use this command in a server.');
      return message.reply({ embeds: [embed(`ℹ️ ${message.guild.name}`, `Members: **${message.guild.memberCount}**\nChannels: **${message.guild.channels.cache.size}**\nCreated: <t:${Math.floor(message.guild.createdTimestamp / 1000)}:D>\nOwner: <@${message.guild.ownerId}>`)] });
    },
  },
  {
    name: 'userinfo', aliases: ['whois'], category: 'utility', description: 'Show information about a member.', usage: '[@user]',
    async run({ message }) {
      const user = message.mentions.users.first() || message.author;
      const member = message.guild ? await message.guild.members.fetch(user.id).catch(() => null) : null;
      return message.reply({ embeds: [embed(`👤 ${user.tag}`, `ID: \`${user.id}\`\nCreated: <t:${Math.floor(user.createdTimestamp / 1000)}:R>${member ? `\nJoined: <t:${Math.floor(member.joinedTimestamp / 1000)}:R>` : ''}`)] });
    },
  },
  {
    name: 'avatar', aliases: [], category: 'utility', description: 'Show a member’s avatar.', usage: '[@user]',
    async run({ message }) {
      const user = message.mentions.users.first() || message.author;
      return message.reply({ embeds: [new EmbedBuilder().setColor(0x7c5cff).setAuthor({ name: 'Ømni' }).setTitle(`${user.username}’s Avatar`).setImage(user.displayAvatarURL({ size: 1024 })).setTimestamp()] });
    },
  },
  {
    name: 'profile', aliases: [], category: 'utility', description: 'View your Ømni profile.',
    async run({ message }) {
      const balance = store.balance(message.author.id);
      const pet = companions.getPet(message.author.id);
      const items = shop.inventory(message.author.id).reduce((sum, item) => sum + item.quantity, 0);
      return message.reply({ embeds: [embed(`${message.author.username} · Ømni Profile`, `Wallet: **${balance.toLocaleString()} credits**\nItems: **${items}**${pet ? `\nCompanion: **${pet.name}** · Level **${pet.level}**` : '\nNo companion adopted yet.'}`)] });
    },
  },
  {
    name: 'rank', aliases: [], category: 'utility', description: 'See your global economy rank.',
    async run({ message }) {
      store.balance(message.author.id);
      const rank = store.db.prepare('SELECT COUNT(*) + 1 AS rank FROM accounts WHERE balance + bank > (SELECT balance + bank FROM accounts WHERE user_id = ?)').get(message.author.id).rank;
      return message.reply({ embeds: [embed('Your Rank', `You are **#${rank}** on the Ømni economy leaderboard.`)] });
    },
  },
  {
    name: 'givecash', aliases: [], category: 'owner', ownerOnly: true, description: 'Owner-only: grant credits to a user.', usage: '<user id|@user> <amount>',
    async run({ message, args }) {
      const target = message.mentions.users.first();
      const id = target?.id || args[0];
      const amount = economy.integer(target ? args[0] : args[1], 'Amount');
      if (!/^\d{17,20}$/.test(id || '')) throw new Error('Provide a valid user ID or mention a user.');
      store.db.transaction(() => {
        store.db.prepare('INSERT OR IGNORE INTO accounts (user_id) VALUES (?)').run(id);
        store.db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(amount, id);
        store.db.prepare('INSERT INTO transactions (actor_id, recipient_id, amount, kind, created_at) VALUES (?, ?, ?, ?, ?)').run(message.author.id, id, amount, 'owner-grant', Date.now());
      })();
      return message.reply({ embeds: [embed('Credits Granted', `Added **${amount.toLocaleString()} credits** to <@${id}>.`)] });
    },
  },
  {
    name: 'giveitem', aliases: [], category: 'owner', ownerOnly: true, description: 'Owner-only: grant an item to a user.', usage: '<user id|@user> <item|id> [qty]',
    async run({ message, args }) {
      const target = message.mentions.users.first();
      const userId = target?.id || args.shift();
      if (target) args.shift();
      if (!/^\d{17,20}$/.test(userId || '')) throw new Error('Provide a valid user ID or mention a user.');
      const quantity = /^\d+$/.test(args.at(-1) || '') ? args.pop() : 1;
      const result = shop.resolveItem(args.join(' '), message.guildId);
      if (!result) throw new Error('Item not found.');
      const count = shop.positiveInteger(quantity, 'Quantity');
      store.db.prepare(`
        INSERT INTO user_inventory (user_id, item_id, quantity) VALUES (?, ?, ?)
        ON CONFLICT(user_id, item_id) DO UPDATE SET quantity = quantity + excluded.quantity
      `).run(userId, result.id, count);
      return message.reply({ embeds: [embed('Item Granted', `Granted **${count} × ${result.name}** to <@${userId}>.`)] });
    },
  },
  {
    name: 'eval', aliases: [], category: 'owner', ownerOnly: true, description: 'Owner-only: evaluate a JavaScript expression in an isolated sandbox.', usage: '<expression>',
    async run({ message, args }) {
      const output = vm.runInNewContext(args.join(' '), Object.create(null), { timeout: 500, contextCodeGeneration: { strings: false, wasm: false } });
      const text = typeof output === 'string' ? output : require('node:util').inspect(output, { depth: 2, maxArrayLength: 25 });
      return message.reply({ embeds: [embed('Evaluation', `\`\`\`js\n${String(text).slice(0, 1800)}\n\`\`\``)] });
    },
  },
  {
    name: 'reload', aliases: [], category: 'owner', ownerOnly: true, description: 'Owner-only: request a clean process restart.', cooldownMs: 5000,
    async run({ message }) {
      await message.reply({ embeds: [embed('Restarting', 'Ømni will restart under its process manager.') ] });
      setTimeout(() => process.exit(0), 250).unref?.();
    },
  },
  {
    name: 'hardreset', aliases: [], description: 'Owner-only: request a confirmed wipe of one user’s Ømni data.', usage: '@user',
    category: 'owner',
    ownerOnly: true,
    async run({ message }) {
      const target = message.mentions.users.first();
      const targetId = target?.id || message.content.match(/\b\d{17,20}\b/)?.[0];
      if (!targetId || target?.bot) throw new Error('Mention a non-bot user or provide a user ID.');
      const targetUser = target || await message.client.users.fetch(targetId).catch(() => null);
      if (!targetUser || targetUser.bot) throw new Error('Choose a valid non-bot user.');
      const nonce = crypto.randomBytes(12).toString('hex');
      pendingResets.set(nonce, { ownerId: message.author.id, targetId, expiresAt: Date.now() + 60_000 });
      const prompt = await message.reply({
        embeds: [embed('Confirm Data Wipe', `This will permanently erase **all Ømni data** for <@${targetId}> across economy, pet, market, bounty, ticket, inventory, and counting records. This cannot be undone.`, 0xc0392b)],
        components: [resetButtons(nonce)],
      });
      setTimeout(() => {
        pendingResets.delete(nonce);
        prompt.edit({ components: [] }).catch(() => {});
      }, 60_000).unref?.();
    },
  },
];

const atlasEntries = [
  ['8ball', ['8b'], 'utility'], ['airdrop', [], 'utility'], ['app', [], 'utility'], ['avatar', ['pfp'], 'utility'],
  ['charge', ['charging'], 'utility'], ['club', [], 'utility'], ['define', [], 'utility'],
  ['event', ['worldevent', 'worldevents'], 'utility'], ['help', ['commands'], 'utility'],
  ['highroller', [], 'utility'], ['lounge', [], 'utility'], ['mint', [], 'utility'], ['nick', ['n'], 'utility'],
  ['note', [], 'utility'], ['phone', ['lofi'], 'utility'], ['ping', [], 'utility'],
  ['rs', [',rs'], 'utility', { multiPrefixes: [','] }], ['s', [',s'], 'utility', { multiPrefixes: [','] }],
  ['se', [], 'utility'], ['snap', ['selfie'], 'utility'], ['title', [], 'utility'],
  ['tr', [',tr', 'translate'], 'utility', { multiPrefixes: [','] }], ['userinfo', ['whois'], 'utility'],

  ['achievements', ['badges', 'trophies'], 'casino'], ['attack', ['cast', 'hit'], 'casino'],
  ['bj', ['blackjack', 'cards', '21'], 'casino'], ['boss', ['worldboss'], 'casino'],
  ['bounty', [], 'casino'], ['cbounty', [], 'casino'], ['coinflip', ['flip', 'toss', 'coin', 'flipcoin', 'heads'], 'casino'],
  ['crime', [], 'casino'], ['equipbadge', [], 'casino'], ['gohunting', [], 'casino'],
  ['hunt', ['claimbounty'], 'casino'], ['invest', [], 'casino'], ['market', ['trade'], 'casino'],
  ['raid', [], 'casino'], ['rbounty', [], 'casino', { ownerOnly: true }],
  ['rob', [], 'casino'], ['slots', [], 'casino'],
  ['stocks', ['stock', 'holdings', 'positions', 'portfolio'], 'casino'],
  ['unequipbadge', [], 'casino'], ['watdoumeme', ['wdym'], 'casino'], ['weather', ['forecast'], 'casino'],
  ['zoo', ['owodex'], 'casino'],

  ['afk', [], 'social'], ['cuddle', ['hug', 'cuddles'], 'social'], ['divorce', [], 'social'],
  ['editowo', [], 'social'], ['fkiss', ['makeout', 'frenchkiss'], 'social'], ['flex', [], 'social'],
  ['friend', [], 'social', { multiPrefixes: [',', ';', '-'] }], ['friends', [], 'social'],
  ['kiss', ['smooch', 'kissu'], 'social'], ['lbite', ['hickey', 'lovebite'], 'social'],
  ['love', ['lovemeter'], 'social'], ['marry', [], 'social'], ['nibble', ['nibbles'], 'social'],
  ['owo', ['owostatus', 'owomute', 'owounmute', 'owocollect', 'owotalk', 'playpet', 'cfeed', 'cplay'], 'social'],
  ['pat', ['pattt'], 'social'], ['pin', [], 'social'], ['rep', [], 'social'], ['rings', ['ring', 'setring', 'ringset'], 'social'],
  ['ship', [], 'social'], ['straddle', ['straddl'], 'social'], ['syndicate', ['clan'], 'social'],
  ['tease', ['teasee'], 'social'], ['ticket', ['support'], 'social'], ['titles', ['aura', 'auras'], 'social'],
  ['unfriend', [], 'social'], ['vault', [], 'social'],

  ['bal', ['balance', 'cowoncy', 'money', 'wallet', 'cash'], 'shop'],
  ['buy', [], 'shop'], ['buytitle', [], 'shop'], ['daily', [], 'shop'], ['dep', ['deposit'], 'shop'],
  ['feedpet', ['feed', 'feedpets'], 'shop'], ['give', ['pay'], 'shop'], ['inv', ['inventory', 'items'], 'shop'],
  ['pet', ['pets', 'mypet', 'petinfo', 'petstatus', 'petlist'], 'pets'], ['remove', [], 'shop'],
  ['sell', [], 'shop'], ['sharerole', ['sharetitle'], 'shop'], ['shop', ['goods', 'store'], 'shop'],
  ['streak', [], 'shop'], ['subscribe', ['premium'], 'shop'], ['top', ['lb'], 'shop'], ['use', [], 'shop'],
  ['with', ['withdraw'], 'shop'],

  ['cashout', [], 'economy'], ['chop', [], 'economy'], ['coingift', ['tip'], 'economy'],
  ['crash', ['crashgame'], 'economy'], ['crewheist', [], 'economy'], ['dice', ['dicee'], 'casino'],
  ['duel', [], 'economy'], ['enchant', [], 'economy'], ['fish', [], 'economy'], ['heist', [], 'economy'],
  ['highlow', ['hl', 'hilo', 'higherlower'], 'economy'], ['leaderboard', ['tycoon', 'rich'], 'economy'],
  ['loan', [], 'economy'], ['lottery', ['lotto'], 'economy'], ['mine', [], 'economy'], ['mines', [], 'economy'],
  ['repay', [], 'economy'], ['roulette', ['spin', 'wheel'], 'economy'],

  ['craft', ['cook'], 'farm'], ['farm', ['crops', 'fields'], 'farm'],
  ['harvest', ['reap', 'harvestall'], 'farm'], ['plant', ['grow'], 'farm'], ['water', [], 'farm'],
  ['petrace', [], 'pets'],

  ['profile', [], 'profile'], ['setbio', ['bio'], 'profile'], ['setcolor', ['colour'], 'profile'],
  ['setdislikes', ['dislikes'], 'profile'], ['setlikes', ['likes'], 'profile'],
  ['setpronouns', ['pronoun'], 'profile'], ['trivia', [], 'games'],

  ['ban', [], 'staff'], ['setprefix', ['serprefix'], 'staff'],
  ['setupconfess', ['confessbox', 'confessions'], 'staff'], ['unban', [], 'staff'], ['channelclean', [], 'staff'],
  ['kick', [], 'staff'], ['slowmode', [], 'staff'], ['clear', ['purge'], 'staff'], ['mute', ['timeout'], 'staff'],
  ['warn', [], 'staff'], ['countstats', [], 'staff'], ['savecount', [], 'staff'],
  ['setcounting', ['setcount', 'countchannel', 'counting'], 'staff'],
  ['jail', ['unjail', 'paybail', 'bail', 'jailed', 'jailtime'], 'staff', { multiPrefixes: ['!', ',', ';', '-', "'"] }],

  ['disable', [], 'owner', { ownerOnly: true }], ['enable', [], 'owner', { ownerOnly: true }],
  ['fmarry', [], 'owner', { ownerOnly: true }], ['lockdown', [], 'owner', { ownerOnly: true }],
  ['payall', [], 'owner', { ownerOnly: true }], ['say', [], 'owner', { ownerOnly: true }],
  ['setbal', ['setbalance'], 'owner', { ownerOnly: true }], ['setupwdym', [], 'owner', { ownerOnly: true }],
  ['test', [], 'owner', { ownerOnly: true }], ['testw', [], 'owner', { ownerOnly: true }],
  ['unlock', [], 'owner', { ownerOnly: true }], ['hardreset', ['factoryresetusers'], 'owner', { ownerOnly: true }],
  ['ownercoin', [], 'owner', { ownerOnly: true }], ['forceitem', [], 'owner', { ownerOnly: true }],
  ['wipeuser', [], 'owner', { ownerOnly: true }], ['setstat', [], 'owner', { ownerOnly: true }],
  ['serverlock', [], 'owner', { ownerOnly: true }], ['globalbroadcast', [], 'owner', { ownerOnly: true }],
  ['spawnraid', [], 'owner', { ownerOnly: true }], ['grantpet', [], 'owner', { ownerOnly: true }],
  ['setlevel', [], 'owner', { ownerOnly: true }], ['spawnboss', [], 'owner', { ownerOnly: true }],
  ['devping', [], 'owner', { ownerOnly: true }], ['diag', [], 'owner', { ownerOnly: true }],
  ['recode', [], 'owner', { ownerOnly: true }],
];

const hiddenAtlasNames = [
  'addsave', 'banktier', 'bdsm', 'bite', 'bitepile', 'blindfold', 'chastity', 'choke', 'claim', 'claw',
  'collar', 'collarme', 'commandtest', 'cuff', 'decode', 'domrespond', 'flog', 'furryrate',
  'gag', 'giverole', 'grind', 'groom', 'grope', 'hobble', 'hypno', 'interest', 'kinklist',
  'knot', 'leash', 'lewd', 'mark', 'markterritory', 'muzzle', 'nuzzle', 'offshore',
  'petboss', 'petplay', 'petraid', 'pounce', 'purr', 'ride', 'sex', 'sexrespond',
  'sitonface', 'spank', 'spread', 'strip', 'subrespond', 'tailcage', 'tailwag', 'takerole',
  'tickle', 'tie', 'upgradebank', 'whip', 'yiff',
];
for (const name of hiddenAtlasNames) atlasEntries.push([name, [], 'owner', { ownerOnly: true, hidden: true }]);

function atlasUnavailable({ message }) {
  return message.reply({ embeds: [embed('Feature Not Configured', 'This Ømni feature is registered, but its service is not configured in this deployment.')] });
}

for (const [name, aliases, category, options = {}] of atlasEntries) {
  const command = commands.find((entry) => entry.name === name)
    || commands.find((entry) => [name, ...aliases].some((candidate) => entry.aliases.includes(candidate)));
  const target = command || {
    name,
    aliases: [],
    description: options.hidden ? 'Hidden Ømni command.' : 'Ømni command atlas entry.',
    usage: '',
    category,
    cooldownMs: 2000,
    async run(context) { return atlasUnavailable(context); },
  };
  if (!command) commands.push(target);
  target.category ||= category;
  for (const alias of [name, ...aliases]) {
    if (alias === target.name) continue;
    const registered = commands.find((entry) => entry.name === alias || entry.aliases.includes(alias));
    if (!registered || registered === target) {
      if (!target.aliases.includes(alias)) target.aliases.push(alias);
    }
  }
  if (options.ownerOnly) target.ownerOnly = true;
  if (options.hidden) target.hidden = true;
  target.cooldownMs ||= options.cooldownMs || 2000;
  if (options.multiPrefixes) target.multiPrefixes = [...new Set([...(target.multiPrefixes || []), ...options.multiPrefixes])];
}

const registry = new Map();
const defaultCategories = {
  balance: 'economy', daily: 'economy', pay: 'economy', market: 'stocks', pet: 'pets',
  bounty: 'bounties', coinflip: 'games', ticket: 'tickets', close: 'tickets',
  kick: 'moderation', ban: 'moderation', clear: 'moderation', count: 'games',
};
for (const command of commands) {
  command.category ||= defaultCategories[command.name] || 'utility';
}

for (const command of commands) {
  for (const name of [command.name, ...command.aliases]) {
    if (registry.has(name)) throw new Error(`Duplicate command or alias registered: ${name}`);
    registry.set(name, command);
  }
}

function getVisibleCommands(userId) {
  const isOwner = userId === config.ownerId;
  return commands.filter((command) => (!command.ownerOnly && !command.hidden) || isOwner);
}

function isCommandAvailable(command, userId) {
  return Boolean(command && ((!command.ownerOnly && !command.hidden) || userId === config.ownerId));
}

function rewardReply(message, result, title) {
  if (!result.claimed) {
    const minutes = Math.ceil(result.remainingMs / 60_000);
    return message.reply({ embeds: [embed(title, `You can try again in **${minutes} minutes**.`)] });
  }
  if (result.shielded) {
    return message.reply({ embeds: [embed(title, '🛡️ A shield blocked the attempt and was consumed.') ] });
  }
  if (!result.success) {
    const penalty = result.penalty || 0;
    return message.reply({ embeds: [embed(title, `The attempt failed${penalty ? ` and cost you **${penalty} credits**` : ''}.`)] });
  }
  const amount = result.amount || 0;
  return message.reply({ embeds: [embed(title, `You received **${amount.toLocaleString()} credits**.\nWallet: **${(result.balance || 0).toLocaleString()} credits**.`)] });
}

function parseDuration(value) {
  const match = /^([1-9]\d*)(s|m|h|d)$/i.exec(value || '');
  if (!match) throw new Error('Duration format must be a positive number followed by s, m, h, or d.');
  const units = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
  const duration = Number(match[1]) * units[match[2].toLowerCase()];
  if (!Number.isSafeInteger(duration) || duration > 28 * 86_400_000) throw new Error('Timeouts must be no longer than 28 days.');
  return duration;
}

async function dispatchMessage(message) {
  if (!message.guild || message.author.bot) return;
  let prefix = config.prefix;
  if (!message.content.startsWith(prefix)) {
    prefix = [',', ';', '-', "'"].find((candidate) => message.content.startsWith(candidate));
    if (!prefix) return;
  }
  const [name, ...args] = message.content.slice(prefix.length).trim().split(/\s+/);
  if (!name) return;
  const command = registry.get(name.toLowerCase());
  if (!command) return;
  if (prefix !== config.prefix && !command.multiPrefixes?.includes(prefix)) return;
  if (!isCommandAvailable(command, message.author.id)) return;
  if (command.cooldownMs) {
    const key = `${message.author.id}:${command.name}`;
    const expiresAt = commandCooldowns.get(key) || 0;
    if (expiresAt > Date.now()) {
      const seconds = Math.ceil((expiresAt - Date.now()) / 1000);
      await message.reply({ embeds: [embed('Command Cooldown', `Please wait **${seconds} seconds** before using that command again.`)] });
      return;
    }
    commandCooldowns.set(key, Date.now() + command.cooldownMs);
    if (commandCooldowns.size > 5000) {
      for (const [cooldownKey, expiry] of commandCooldowns) if (expiry <= Date.now()) commandCooldowns.delete(cooldownKey);
    }
  }
  try {
    await command.run({ message, args, prefix, isOwner: message.author.id === config.ownerId });
  } catch (error) {
    console.error(`[Ømni] Command ${command.name} failed:`, error);
    await message.reply({ embeds: [embed('Command Error', error.message || 'Something went wrong while running that command.', 0xc0392b)] }).catch((replyError) => {
      console.error('[Ømni] Failed to send command error:', replyError);
    });
  }
}

async function dispatchPetCareInteraction(interaction) {
  const [, action, ownerId] = interaction.customId.split(':');
  if (!['feed', 'play', 'rest', 'item'].includes(action) || !ownerId) return;
  if (interaction.user.id !== ownerId) {
    await interaction.reply({ content: 'Only this companion’s owner can use its care buttons.', ephemeral: true });
    return;
  }
  if (action === 'item') {
    const inventory = shop.inventory(ownerId, interaction.guildId);
    const usable = inventory.find((item) => item.usable && ['pet_food', 'pet_treat', 'pet_play', 'pet_rest', 'pet_heal', 'pet_revive'].includes(item.effect));
    if (usable) {
      shop.use(ownerId, usable.item_id, interaction.guildId);
    } else {
      const accessory = inventory.find((item) => (item.category === 'Pet Supplies & Companions' && ['collectible', 'pet_accessory'].includes(item.effect)) || item.item_id === 'lucky-charm');
      if (!accessory) throw new Error('You have no pet care item or equippable accessory in your inventory.');
      companions.equip(ownerId, accessory);
    }
  } else {
    companions.care(ownerId, action);
  }
  const pet = companions.getPet(ownerId);
  if (!pet) throw new Error('This companion is no longer available.');
  await interaction.update({ embeds: [petProfileEmbed(pet, ownerId)], components: [petCareButtons(ownerId)] });
}

async function dispatchInteraction(interaction) {
  if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith('petwizard:')) {
    return dispatchPetWizardInteraction(interaction);
  }
  if (!interaction.isButton()) return;
  if (interaction.customId.startsWith('petcare:')) return dispatchPetCareInteraction(interaction);
  if (!interaction.customId.startsWith('hardreset:')) return;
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
  getVisibleCommands,
  isCommandAvailable,
  dispatchMessage,
  handleInteraction,
  pendingResets,
};
