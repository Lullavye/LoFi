'use strict';

const crypto = require('node:crypto');
const { db } = require('./db');
const companions = require('./companions');
const proceduralShop = require('./modules/proceduralShop');

const CATALOG = [
  ['fishing-rod', 'Fishing Rod', 'Tools & Gear', '🎣', 'Common', 180, 'A sturdy rod for a relaxing fishing trip.', 'tool', 0],
  ['lucky-charm', 'Lucky Charm', 'Tools & Gear', '🍀', 'Uncommon', 420, 'A small charm that brings a little extra luck.', 'lucky', 0],
  ['mining-pickaxe', 'Mining Pickaxe', 'Tools & Gear', '⛏️', 'Common', 260, 'A reliable pick for everyday mining.', 'tool', 0],
  ['golden-pickaxe', 'Golden Pickaxe', 'Tools & Gear', '✨', 'Epic', 2200, 'A gleaming pickaxe with a chance of a lucky find.', 'lucky', 0],
  ['metal-detector', 'Metal Detector', 'Tools & Gear', '📡', 'Uncommon', 650, 'Search for buried treasure and surprises.', 'tool', 0],
  ['hacking-kit', 'Hacking Kit', 'Tools & Gear', '💻', 'Rare', 1250, 'A novelty kit for a high-stakes digital caper.', 'tool', 0],
  ['vault-key', 'Vault Key', 'Tools & Gear', '🗝️', 'Epic', 3000, 'A mysterious key said to open a vault of prizes.', 'tool', 0],
  ['stealth-cloak', 'Stealth Cloak', 'Tools & Gear', '🧥', 'Rare', 1600, 'A stylish cloak that may help you slip away.', 'shield', 1],
  ['tax-evasion-pass', 'Tax Evasion Pass', 'Tools & Gear', '🧾', 'Rare', 1800, 'A one-use pass that protects your wallet from a loss.', 'shield', 1],
  ['energy-drink', 'Energy Drink', 'Tools & Gear', '🥤', 'Common', 120, 'A fizzy boost for your next shift.', 'energy', 1],
  ['xp-booster', 'XP Booster (1h)', 'Tools & Gear', '⚡', 'Rare', 950, 'Earn bonus companion XP for one hour.', 'xp_boost', 1],
  ['double-cash-ticket', 'Double Cash Ticket', 'Tools & Gear', '🎟️', 'Epic', 2400, 'Double your next successful work, beg, or crime payout within 24 hours.', 'double_cash_ticket', 1],
  ['pet-food', 'Pet Food', 'Pet Supplies & Companions', '🥫', 'Common', 90, 'A nourishing meal for your companion.', 'pet_food', 1],
  ['gourmet-treat', 'Gourmet Treat', 'Pet Supplies & Companions', '🍰', 'Uncommon', 280, 'A delicious treat that lifts your pet’s spirits.', 'pet_treat', 1],
  ['squeaky-toy', 'Squeaky Toy', 'Pet Supplies & Companions', '🧸', 'Common', 150, 'A playful toy for a happy companion.', 'pet_play', 1],
  ['plush-bed', 'Plush Bed', 'Pet Supplies & Companions', '🛏️', 'Uncommon', 380, 'A cozy bed that restores pet energy.', 'pet_rest', 1],
  ['healing-potion', 'Healing Potion', 'Pet Supplies & Companions', '🧪', 'Rare', 750, 'A restorative potion for your pet.', 'pet_heal', 1],
  ['revive-crystal', 'Revive Crystal', 'Pet Supplies & Companions', '💎', 'Legendary', 3500, 'A precious crystal filled with life energy.', 'pet_revive', 1],
  ['rename-tag', 'Rename Tag', 'Pet Supplies & Companions', '🏷️', 'Uncommon', 320, 'Give your companion a fresh name.', 'rename', 1],
  ['rare-egg', 'Rare Egg', 'Pet Supplies & Companions', '🥚', 'Rare', 1200, 'A colorful egg with an uncommon companion inside.', 'pet_egg', 1],
  ['mystic-egg', 'Mystic Egg', 'Pet Supplies & Companions', '🔮', 'Epic', 2600, 'A mysterious egg containing a magical companion.', 'pet_egg', 1],
  ['golden-collar', 'Golden Collar', 'Pet Supplies & Companions', '📿', 'Epic', 1900, 'A luxurious collar that adds a little prestige.', 'collectible', 0],
  ['bronze-medal', 'Bronze Medal', 'Collectibles & Luxury', '🥉', 'Common', 200, 'A keepsake for your collection.', 'collectible', 0],
  ['silver-trophy', 'Silver Trophy', 'Collectibles & Luxury', '🏆', 'Uncommon', 600, 'A shining trophy for a shelf of champions.', 'collectible', 0],
  ['gold-bar', 'Gold Bar', 'Collectibles & Luxury', '🪙', 'Rare', 1500, 'A heavy, gleaming bar of pure gold.', 'collectible', 0],
  ['diamond-ring', 'Diamond Ring', 'Collectibles & Luxury', '💍', 'Epic', 2800, 'An elegant ring with a brilliant stone.', 'collectible', 0],
  ['neon-fox-statue', 'Neon Fox Statue', 'Collectibles & Luxury', '🦊', 'Rare', 1750, 'A glowing fox statue for your display.', 'collectible', 0],
  ['clementine-plushie', 'Clementine Plushie', 'Collectibles & Luxury', '🍊', 'Uncommon', 500, 'A soft Ømni mascot plushie.', 'collectible', 0],
  ['crown-of-omni', 'Crown of Ømni', 'Collectibles & Luxury', '👑', 'Legendary', 9000, 'The signature crown of the Ømni collection.', 'collectible', 0],
  ['cosmic-relic', 'Cosmic Relic', 'Collectibles & Luxury', '🌌', 'Legendary', 7200, 'A relic from somewhere beyond the stars.', 'collectible', 0],
  ['void-cube', 'Void Cube', 'Collectibles & Luxury', '🧊', 'Epic', 3400, 'A strange cube that seems to absorb the light.', 'collectible', 0],
  ['ancient-scroll', 'Ancient Scroll', 'Collectibles & Luxury', '📜', 'Rare', 1100, 'A fragile scroll covered in forgotten symbols.', 'collectible', 0],
  ['golden-duck', 'Golden Duck', 'Collectibles & Luxury', '🦆', 'Uncommon', 450, 'A tiny golden duck with a big personality.', 'collectible', 0],
  ['mystery-box', 'Mystery Box', 'Consumables & Fun', '🎁', 'Uncommon', 350, 'Open it for a surprise credit reward.', 'mystery', 1],
  ['loot-crate', 'Loot Crate', 'Consumables & Fun', '📦', 'Rare', 900, 'A crate with a larger random credit prize.', 'loot', 1],
  ['fortune-cookie', 'Fortune Cookie', 'Consumables & Fun', '🥠', 'Common', 80, 'Crack it open for a fortune and a small reward.', 'fortune', 1],
  ['bank-note', 'Bank Note', 'Consumables & Fun', '💵', 'Uncommon', 300, 'Redeem this note for a guaranteed wallet deposit.', 'bank_note', 1],
  ['shield', 'Shield', 'Consumables & Fun', '🛡️', 'Rare', 700, 'Protects you from a single robbery or bounty penalty.', 'shield', 1],
  ['megaphone', 'Megaphone', 'Consumables & Fun', '📣', 'Common', 160, 'Make an announcement with a little flair.', 'megaphone', 1],
  ['confetti-bomb', 'Confetti Bomb', 'Consumables & Fun', '🎊', 'Common', 110, 'Celebrate with a burst of colorful confetti.', 'confetti', 1],
  ['lucky-coin', 'Lucky Coin', 'Consumables & Fun', '🪙', 'Uncommon', 400, 'Flip it for a chance at a credit prize.', 'lucky_coin', 1],
];

const generatedCatalogGroups = [
  { key: 'gear', category: 'Tools & Gear', emoji: '🧰', nouns: ['Toolkit', 'Compass', 'Lantern'], effect: 'tool', price: 250 },
  { key: 'pet', category: 'Pet Supplies & Companions', emoji: '🐾', nouns: ['Cozy Toy', 'Travel Bowl', 'Feather Bed'], effect: 'pet_food', price: 160 },
  { key: 'collectible', category: 'Collectibles & Luxury', emoji: '💎', nouns: ['Crystal Figurine', 'Vintage Token', 'Star Statue'], effect: 'collectible', price: 500 },
  { key: 'crate', category: 'Crates & Chests', emoji: '📦', nouns: ['Supply Crate', 'Treasure Chest', 'Mystery Cache'], effect: 'mystery', price: 700 },
  { key: 'ring', category: 'Rings & Accessories', emoji: '💍', nouns: ['Silver Ring', 'Signet Ring', 'Bond Band'], effect: 'collectible', price: 900 },
  { key: 'badge', category: 'Badges & Titles', emoji: '🏅', nouns: ['Trail Badge', 'Champion Crest', 'Social Pin'], effect: 'collectible', price: 600 },
  { key: 'consumable', category: 'Consumables & Fun', emoji: '🧪', nouns: ['Lucky Tonic', 'Energy Snack', 'Festival Confetti'], effect: 'fortune', price: 120 },
];
const catalogQualities = ['Copper', 'Silver', 'Golden', 'Crystal', 'Moonlit', 'Starlit', 'Velvet', 'Ancient', 'Royal', 'Cosmic', 'Whispering'];
for (const group of generatedCatalogGroups) {
  for (let qualityIndex = 0; qualityIndex < catalogQualities.length; qualityIndex += 1) {
    for (let itemIndex = 0; itemIndex < group.nouns.length; itemIndex += 1) {
      const quality = catalogQualities[qualityIndex];
      const noun = group.nouns[itemIndex];
      const name = `${quality} ${noun}`;
      const id = `${group.key}-${quality}-${noun}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      CATALOG.push([
        id, name, group.category, group.emoji,
        qualityIndex > 8 ? 'Epic' : qualityIndex > 5 ? 'Rare' : qualityIndex > 2 ? 'Uncommon' : 'Common',
        group.price + qualityIndex * 115 + itemIndex * 35,
        `${name}, part of Ømni’s ${group.category.toLowerCase()} collection.`,
        group.effect, group.effect === 'tool' || group.effect === 'collectible' ? 0 : 1,
      ]);
    }
  }
}
CATALOG.push(
  ['consumable-stardust-cookie', 'Stardust Cookie', 'Consumables & Fun', '🍪', 'Rare', 450, 'A sweet cookie with a little cosmic luck.', 'fortune', 1],
  ['consumable-garden-tonic', 'Garden Tonic', 'Consumables & Fun', '🌱', 'Uncommon', 260, 'A refreshing tonic for a bright day.', 'fortune', 1],
  ['consumable-party-popper', 'Party Popper', 'Consumables & Fun', '🎉', 'Common', 90, 'A cheerful burst of celebration.', 'confetti', 1],
);

db.exec(`
  CREATE TABLE IF NOT EXISTS shop_items (
    id TEXT PRIMARY KEY,
    guild_id TEXT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    emoji TEXT NOT NULL,
    rarity TEXT NOT NULL,
    price INTEGER NOT NULL CHECK (price >= 0),
    description TEXT NOT NULL,
    effect TEXT NOT NULL DEFAULT 'collectible',
    usable INTEGER NOT NULL DEFAULT 0 CHECK (usable IN (0, 1)),
    role_id TEXT,
    custom INTEGER NOT NULL DEFAULT 0 CHECK (custom IN (0, 1)),
    created_by TEXT
  );
  CREATE INDEX IF NOT EXISTS shop_items_scope ON shop_items(guild_id, category, name);
  CREATE TABLE IF NOT EXISTS user_inventory (
    user_id TEXT NOT NULL,
    item_id TEXT NOT NULL REFERENCES shop_items(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (user_id, item_id)
  );
  CREATE TABLE IF NOT EXISTS user_effects (
    user_id TEXT NOT NULL,
    effect TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    expires_at INTEGER,
    PRIMARY KEY (user_id, effect)
  );
`);

const seed = db.prepare(`
  INSERT OR IGNORE INTO shop_items
    (id, name, category, emoji, rarity, price, description, effect, usable)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const seedCatalog = db.transaction(() => {
  for (const item of CATALOG) seed.run(...item);
});
seedCatalog();

function resolveItem(query, guildId = null) {
  const clean = String(query || '').trim();
  if (!clean) return null;
  const found = db.prepare(`
    SELECT * FROM shop_items
    WHERE lower(id) = lower(?) OR lower(name) = lower(?)
    ORDER BY CASE WHEN guild_id = ? THEN 0 WHEN guild_id IS NULL THEN 1 ELSE 2 END
    LIMIT 1
  `).get(clean, clean, guildId || '__none__');
  if (found) return found;
  return proceduralShop.getItem(clean) || proceduralShop.findByName(clean);
}

function listItems({ guildId = null, category = null, page = 1, pageSize = 10 } = {}) {
  const validPage = Number.isSafeInteger(page) && page > 0 ? page : 1;
  const params = [];
  let where = 'WHERE (guild_id IS NULL OR guild_id = ?)';
  params.push(guildId || '__none__');
  if (category) {
    where += ' AND lower(category) = lower(?)';
    params.push(category);
  }
  const count = db.prepare(`SELECT COUNT(*) AS total FROM shop_items ${where}`).get(...params).total;
  const items = db.prepare(`
    SELECT * FROM shop_items ${where}
    ORDER BY category, price, name LIMIT ? OFFSET ?
  `).all(...params, pageSize, (validPage - 1) * pageSize);
  return { items, page: validPage, pageSize, total: count, pages: Math.max(1, Math.ceil(count / pageSize)) };
}

function browseProcedural(options = {}) {
  return proceduralShop.search(options);
}

function inventory(userId, guildId = null) {
  return db.prepare(`
    SELECT i.item_id, i.quantity, s.name, s.category, s.emoji, s.rarity, s.price, s.description, s.effect, s.usable, s.role_id
    FROM user_inventory i JOIN shop_items s ON s.id = i.item_id
    WHERE i.user_id = ? AND (s.guild_id IS NULL OR s.guild_id = ?)
    ORDER BY s.category, s.name
  `).all(userId, guildId || '__none__');
}

function buy(userId, item, quantity = 1, guildId = null) {
  const amount = positiveInteger(quantity, 'Quantity');
  const selected = resolveItem(item, guildId);
  if (!selected) throw new Error('That item is not in this server’s shop.');
  if (selected.role_id && amount !== 1) throw new Error('Role rewards can only be purchased one at a time.');
  if (!Number.isSafeInteger(selected.price * amount)) throw new Error('That purchase is too large.');
  return db.transaction(() => {
    proceduralShop.materialize(db, selected);
    db.prepare('INSERT OR IGNORE INTO accounts (user_id) VALUES (?)').run(userId);
    const cost = selected.price * amount;
    const result = db.prepare('UPDATE accounts SET balance = balance - ? WHERE user_id = ? AND balance >= ?').run(cost, userId, cost);
    if (!result.changes) throw new Error('You do not have enough credits for that purchase.');
    db.prepare(`
      INSERT INTO user_inventory (user_id, item_id, quantity) VALUES (?, ?, ?)
      ON CONFLICT(user_id, item_id) DO UPDATE SET quantity = quantity + excluded.quantity
    `).run(userId, selected.id, amount);
    return { item: selected, quantity: amount, cost, balance: db.prepare('SELECT balance FROM accounts WHERE user_id = ?').get(userId).balance };
  })();
}

function sell(userId, item, quantity = 1, guildId = null) {
  const amount = positiveInteger(quantity, 'Quantity');
  const selected = resolveItem(item, guildId);
  if (!selected) throw new Error('That item does not exist in this shop.');
  if (selected.custom || selected.role_id) throw new Error('Custom items and role rewards cannot be sold back.');
  const payout = Math.floor(selected.price * 0.60) * amount;
  if (!Number.isSafeInteger(payout)) throw new Error('That sale is too large.');
  return db.transaction(() => {
    const owned = db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?').get(userId, selected.id);
    if (!owned || owned.quantity < amount) throw new Error(`You do not have ${amount} ${selected.name}.`);
    if (owned.quantity === amount) db.prepare('DELETE FROM user_inventory WHERE user_id = ? AND item_id = ?').run(userId, selected.id);
    else db.prepare('UPDATE user_inventory SET quantity = quantity - ? WHERE user_id = ? AND item_id = ?').run(amount, userId, selected.id);
    db.prepare('INSERT OR IGNORE INTO accounts (user_id) VALUES (?)').run(userId);
    db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(payout, userId);
    return { item: selected, quantity: amount, payout, balance: db.prepare('SELECT balance FROM accounts WHERE user_id = ?').get(userId).balance };
  })();
}

function gift(senderId, recipientId, item, quantity = 1, guildId = null) {
  const amount = positiveInteger(quantity, 'Quantity');
  if (senderId === recipientId) throw new Error('You cannot gift items to yourself.');
  const selected = resolveItem(item, guildId);
  if (!selected) throw new Error('That item does not exist in this shop.');
  return db.transaction(() => {
    const owned = db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?').get(senderId, selected.id);
    if (!owned || owned.quantity < amount) throw new Error(`You do not have ${amount} ${selected.name}.`);
    if (owned.quantity === amount) db.prepare('DELETE FROM user_inventory WHERE user_id = ? AND item_id = ?').run(senderId, selected.id);
    else db.prepare('UPDATE user_inventory SET quantity = quantity - ? WHERE user_id = ? AND item_id = ?').run(amount, senderId, selected.id);
    db.prepare(`
      INSERT INTO user_inventory (user_id, item_id, quantity) VALUES (?, ?, ?)
      ON CONFLICT(user_id, item_id) DO UPDATE SET quantity = quantity + excluded.quantity
    `).run(recipientId, selected.id, amount);
    return { item: selected, quantity: amount };
  })();
}

function removeInventory(userId, item, quantity = 1, guildId = null) {
  const amount = positiveInteger(quantity, 'Quantity');
  const selected = resolveItem(item, guildId);
  if (!selected) throw new Error('That item does not exist in this shop.');
  return db.transaction(() => {
    const owned = db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?').get(userId, selected.id);
    if (!owned || owned.quantity < amount) throw new Error(`You do not have ${amount} ${selected.name}.`);
    if (owned.quantity === amount) db.prepare('DELETE FROM user_inventory WHERE user_id = ? AND item_id = ?').run(userId, selected.id);
    else db.prepare('UPDATE user_inventory SET quantity = quantity - ? WHERE user_id = ? AND item_id = ?').run(amount, userId, selected.id);
    return { item: selected, quantity: amount };
  })();
}

const rewardUse = db.transaction((userId, selected, now, petName = null) => {
  const owned = db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?').get(userId, selected.id);
  if (!owned) throw new Error(`You do not have a ${selected.name}.`);
  if (owned.quantity === 1) db.prepare('DELETE FROM user_inventory WHERE user_id = ? AND item_id = ?').run(userId, selected.id);
  else db.prepare('UPDATE user_inventory SET quantity = quantity - 1 WHERE user_id = ? AND item_id = ?').run(userId, selected.id);
  let message = '';
  let balance = null;
  let pet = null;
  switch (selected.effect) {
    case 'mystery':
    case 'loot': {
      const reward = selected.effect === 'mystery' ? crypto.randomInt(100, 701) : crypto.randomInt(400, 1801);
      db.prepare('INSERT OR IGNORE INTO accounts (user_id) VALUES (?)').run(userId);
      db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(reward, userId);
      balance = db.prepare('SELECT balance FROM accounts WHERE user_id = ?').get(userId).balance;
      message = `You found **${reward.toLocaleString()} credits**!`;
      break;
    }
    case 'bank_note': {
      const reward = 350;
      db.prepare('INSERT OR IGNORE INTO accounts (user_id) VALUES (?)').run(userId);
      db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(reward, userId);
      balance = db.prepare('SELECT balance FROM accounts WHERE user_id = ?').get(userId).balance;
      message = `Redeemed for **${reward} credits**.`;
      break;
    }
    case 'fortune': {
      const reward = crypto.randomInt(10, 101);
      db.prepare('INSERT OR IGNORE INTO accounts (user_id) VALUES (?)').run(userId);
      db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(reward, userId);
      balance = db.prepare('SELECT balance FROM accounts WHERE user_id = ?').get(userId).balance;
      message = `🥠 “Good things grow with time.” You also found **${reward} credits**.`;
      break;
    }
    case 'cash_bonus': {
      const reward = 500;
      db.prepare('INSERT OR IGNORE INTO accounts (user_id) VALUES (?)').run(userId);
      db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(reward, userId);
      balance = db.prepare('SELECT balance FROM accounts WHERE user_id = ?').get(userId).balance;
      message = `Your ticket paid out **${reward} credits**.`;
      break;
    }
    case 'double_cash_ticket':
      db.prepare(`
        INSERT INTO user_effects (user_id, effect, quantity, expires_at) VALUES (?, 'cash_bonus', 1, ?)
        ON CONFLICT(user_id, effect) DO UPDATE SET quantity = quantity + 1, expires_at = MAX(COALESCE(expires_at, 0), excluded.expires_at)
      `).run(userId, now + 24 * 60 * 60 * 1000);
      message = '🎟️ Your next successful work, beg, or crime payout is doubled for 24 hours.';
      break;
    case 'shield':
      db.prepare(`
        INSERT INTO user_effects (user_id, effect, quantity) VALUES (?, 'shield', 1)
        ON CONFLICT(user_id, effect) DO UPDATE SET quantity = quantity + 1
      `).run(userId);
      message = '🛡️ Your shield will block one robbery or bounty penalty.';
      break;
    case 'xp_boost':
      db.prepare(`
        INSERT INTO user_effects (user_id, effect, quantity, expires_at) VALUES (?, 'xp_boost', 1, ?)
        ON CONFLICT(user_id, effect) DO UPDATE SET quantity = quantity + 1, expires_at = MAX(COALESCE(expires_at, 0), excluded.expires_at)
      `).run(userId, now + 60 * 60 * 1000);
      message = '⚡ Your companion earns double XP for one hour.';
      break;
    case 'pet_food':
    case 'pet_treat':
    case 'pet_play':
    case 'pet_rest':
    case 'pet_heal':
    case 'pet_revive': {
      pet = db.prepare('SELECT * FROM pets WHERE owner_id = ?').get(userId);
      if (!pet) throw new Error('Adopt a companion before using pet supplies.');
      const changes = {
        pet_food: { hunger: 30, happiness: 5, energy: 0, health: 2, xp: 2, counter: 'times_fed' },
        pet_treat: { hunger: 15, happiness: 25, energy: 0, health: 2, xp: 8, counter: 'times_fed' },
        pet_play: { hunger: -5, happiness: 22, energy: -8, health: 0, xp: 6, counter: 'times_played' },
        pet_rest: { hunger: 0, happiness: 8, energy: 30, health: 4, xp: 4, counter: 'times_rested' },
        pet_heal: { hunger: 10, happiness: 12, energy: 5, health: 25, xp: 5, counter: 'times_fed' },
        pet_revive: { hunger: 50, happiness: 40, energy: 50, health: 50, xp: 20, counter: 'times_fed' },
      }[selected.effect];
      const xp = pet.xp + changes.xp;
      const boosted = db.prepare(`
        SELECT 1 FROM user_effects WHERE user_id = ? AND effect = 'xp_boost'
          AND quantity > 0 AND expires_at > ? LIMIT 1
      `).get(userId, now);
      const totalXp = pet.xp + changes.xp * (boosted ? 2 : 1);
      const level = Math.floor(totalXp / 100) + 1;
      const day = new Date(now).toISOString().slice(0, 10);
      const yesterday = new Date(Date.parse(`${day}T00:00:00.000Z`) - 86_400_000).toISOString().slice(0, 10);
      const streak = pet.last_streak_date === day ? pet.care_streak : (pet.last_streak_date === yesterday ? pet.care_streak + 1 : 1);
      db.prepare(`
        UPDATE pets SET hunger = MIN(100, MAX(0, hunger + ?)),
          happiness = MIN(100, MAX(0, happiness + ?)),
          energy = MIN(100, MAX(0, energy + ?)), health = MIN(100, MAX(0, health + ?)),
          xp = ?, level = ?, last_cared_at = ?, last_decay_at = ?,
          ${changes.counter} = ${changes.counter} + 1, care_streak = ?, last_streak_date = ?
        WHERE owner_id = ?
      `).run(changes.hunger, changes.happiness, changes.energy, changes.health, totalXp, level, now, now, streak, day, userId);
      pet = db.prepare('SELECT * FROM pets WHERE owner_id = ?').get(userId);
      message = `🐾 ${pet.name} enjoyed the ${selected.name.toLowerCase()}! (+${totalXp - xp} bonus XP)`;
      break;
    }
    case 'rename': {
      const cleanName = String(petName || '').trim().slice(0, 24);
      if (!cleanName) throw new Error('Provide a new name: `!use rename-tag New Name`.');
      const updated = db.prepare('UPDATE pets SET name = ?, rename_used = 1 WHERE owner_id = ?').run(cleanName, userId);
      if (!updated.changes) throw new Error('Adopt a companion before renaming it.');
      message = `Your companion is now called **${cleanName}**.`;
      break;
    }
    case 'pet_egg':
      pet = companions.adopt(
        userId,
        petName || (selected.id === 'rare-egg' ? 'Pip' : 'Nova'),
        selected.id === 'rare-egg' ? 'fox' : 'dragon',
        now,
      );
      message = `🥚 Your egg hatched! Welcome **${pet.name}**.`;
      break;
    case 'lucky_coin': {
      const reward = crypto.randomInt(2) === 0 ? 500 : 0;
      if (reward) {
        db.prepare('INSERT OR IGNORE INTO accounts (user_id) VALUES (?)').run(userId);
        db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(reward, userId);
      }
      message = reward ? `🪙 Lucky flip! You won **${reward} credits**.` : '🪙 No reward this time. Better luck next flip!';
      break;
    }
    case 'energy':
      db.prepare(`
        INSERT INTO user_effects (user_id, effect, quantity, expires_at) VALUES (?, 'energy', 1, ?)
        ON CONFLICT(user_id, effect) DO UPDATE SET quantity = quantity + 1, expires_at = MAX(COALESCE(expires_at, 0), excluded.expires_at)
      `).run(userId, now + 10 * 60 * 1000);
      message = '🥤 Energized! Your next work cooldown is reduced.';
      break;
    case 'confetti':
      message = '🎊 Confetti everywhere! The celebration is yours.';
      break;
    case 'megaphone':
      message = '📣 Your voice echoes across the server!';
      break;
    default:
      throw new Error('This item is collectible and cannot be used.');
  }
  return { item: selected, message, balance, pet };
});

function use(userId, item, guildId = null, petName = null) {
  const selected = resolveItem(item, guildId);
  if (!selected) throw new Error('That item does not exist.');
  if (!selected.usable) throw new Error(`${selected.name} is a collectible and cannot be used.`);
  return rewardUse(userId, selected, Date.now(), petName);
}

function addCustom({ guildId, name, price, description, roleId = null, createdBy }) {
  const amount = positiveInteger(price, 'Price');
  const cleanName = String(name || '').trim();
  if (!cleanName || cleanName.length > 80) throw new Error('Item names must contain 1–80 characters.');
  if (!String(description || '').trim()) throw new Error('Provide a short item description.');
  const id = `custom-${guildId}-${crypto.randomBytes(5).toString('hex')}`;
  db.prepare(`
    INSERT INTO shop_items (id, guild_id, name, category, emoji, rarity, price, description, effect, usable, role_id, custom, created_by)
    VALUES (?, ?, ?, 'Server Customs', '🛍️', 'Custom', ?, ?, 'collectible', 0, ?, 1, ?)
  `).run(id, guildId, cleanName, amount, String(description).trim().slice(0, 200), roleId, createdBy);
  return resolveItem(id, guildId);
}

function removeCustom(guildId, item) {
  const selected = resolveItem(item, guildId);
  if (!selected || !selected.custom || selected.guild_id !== guildId) throw new Error('That is not a custom item in this server’s shop.');
  return db.transaction(() => {
    db.prepare('DELETE FROM user_inventory WHERE item_id = ?').run(selected.id);
    db.prepare('DELETE FROM shop_items WHERE id = ? AND guild_id = ?').run(selected.id, guildId);
    return selected;
  })();
}

function positiveInteger(value, label) {
  if (!/^[1-9]\d*$/.test(String(value ?? ''))) throw new Error(`${label} must be a positive whole number.`);
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error(`${label} is too large.`);
  return result;
}

function consumeEffect(userId, effect) {
  return db.transaction(() => {
    const result = db.prepare(`
      UPDATE user_effects SET quantity = quantity - 1
      WHERE user_id = ? AND effect = ? AND quantity > 0
    `).run(userId, effect);
    db.prepare('DELETE FROM user_effects WHERE user_id = ? AND effect = ? AND quantity = 0').run(userId, effect);
    return result.changes > 0;
  })();
}

module.exports = {
  CATALOG,
  proceduralShop,
  resolveItem,
  listItems,
  browseProcedural,
  inventory,
  buy,
  sell,
  gift,
  removeInventory,
  use,
  addCustom,
  removeCustom,
  consumeEffect,
  positiveInteger,
};
