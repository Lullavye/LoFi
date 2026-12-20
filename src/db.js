'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const crypto = require('node:crypto');
const config = require('./config');

const dbPath = config.dbPath === ':memory:' ? ':memory:' : path.resolve(config.dbPath);
if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    user_id TEXT PRIMARY KEY,
    balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
    daily_at INTEGER,
    weekly_at INTEGER,
    work_at INTEGER,
    beg_at INTEGER,
    crime_at INTEGER,
    rob_at INTEGER,
    bank INTEGER NOT NULL DEFAULT 0 CHECK (bank >= 0)
  );
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY,
    actor_id TEXT,
    recipient_id TEXT,
    amount INTEGER NOT NULL CHECK (amount > 0),
    kind TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS stock_holdings (
    user_id TEXT NOT NULL,
    symbol TEXT NOT NULL,
    shares INTEGER NOT NULL CHECK (shares > 0),
    PRIMARY KEY (user_id, symbol)
  );
  CREATE TABLE IF NOT EXISTS pets (
    owner_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    species TEXT NOT NULL DEFAULT 'fox',
    level INTEGER NOT NULL DEFAULT 1,
    xp INTEGER NOT NULL DEFAULT 0,
    hunger INTEGER NOT NULL DEFAULT 80 CHECK (hunger BETWEEN 0 AND 100),
    happiness INTEGER NOT NULL DEFAULT 80 CHECK (happiness BETWEEN 0 AND 100),
    last_cared_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bounties (
    id INTEGER PRIMARY KEY,
    guild_id TEXT NOT NULL,
    creator_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    reason TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bounties_target_active ON bounties(guild_id, target_id, active);
  CREATE TABLE IF NOT EXISTS tickets (
    channel_id TEXT PRIMARY KEY,
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS counting_state (
    guild_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    last_number INTEGER NOT NULL DEFAULT 0,
    last_user_id TEXT,
    PRIMARY KEY (guild_id, channel_id)
  );
  CREATE TABLE IF NOT EXISTS warnings (
    id INTEGER PRIMARY KEY,
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    moderator_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS guild_settings (
    guild_id TEXT PRIMARY KEY,
    ticket_category_id TEXT,
    ticket_staff_role_id TEXT,
    counting_channel_id TEXT,
    counting_enabled INTEGER NOT NULL DEFAULT 0
  );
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

const bountyColumns = new Set(db.pragma('table_info(bounties)').map((column) => column.name));
if (!bountyColumns.has('reason')) db.exec("ALTER TABLE bounties ADD COLUMN reason TEXT NOT NULL DEFAULT ''");
const petColumns = new Set(db.pragma('table_info(pets)').map((column) => column.name));
for (const [name, definition] of [
  ['species', "TEXT NOT NULL DEFAULT 'fox'"],
  ['rarity', "TEXT NOT NULL DEFAULT 'Common'"],
  ['personality', 'TEXT'],
  ['bio', "TEXT NOT NULL DEFAULT ''"],
  ['equipped_item', 'TEXT'],
  ['health', 'INTEGER NOT NULL DEFAULT 100'],
  ['energy', 'INTEGER NOT NULL DEFAULT 100'],
  ['times_fed', 'INTEGER NOT NULL DEFAULT 0'],
  ['times_played', 'INTEGER NOT NULL DEFAULT 0'],
  ['times_rested', 'INTEGER NOT NULL DEFAULT 0'],
  ['care_streak', 'INTEGER NOT NULL DEFAULT 0'],
  ['last_streak_date', 'TEXT'],
  ['adopted_at', 'INTEGER NOT NULL DEFAULT 0'],
  ['last_decay_at', 'INTEGER NOT NULL DEFAULT 0'],
  ['rename_used', 'INTEGER NOT NULL DEFAULT 0'],
  ['pet_age', 'INTEGER'],
  ['avatar_url', 'TEXT'],
  ['quirk', 'TEXT'],
  ['bond_bonus', 'INTEGER NOT NULL DEFAULT 0'],
  ['bond_at', 'INTEGER'],
  ['latest_noise', 'TEXT'],
]) {
  if (!petColumns.has(name)) db.exec(`ALTER TABLE pets ADD COLUMN ${name} ${definition}`);
}
db.exec(`
  UPDATE pets SET adopted_at = last_cared_at WHERE adopted_at = 0;
  UPDATE pets SET last_decay_at = last_cared_at WHERE last_decay_at = 0;
`);
const accountColumns = new Set(db.pragma('table_info(accounts)').map((column) => column.name));
for (const [name, definition] of [
  ['weekly_at', 'INTEGER'],
  ['work_at', 'INTEGER'],
  ['beg_at', 'INTEGER'],
  ['crime_at', 'INTEGER'],
  ['rob_at', 'INTEGER'],
  ['bank', 'INTEGER NOT NULL DEFAULT 0 CHECK (bank >= 0)'],
]) {
  if (!accountColumns.has(name)) db.exec(`ALTER TABLE accounts ADD COLUMN ${name} ${definition}`);
}

function assertAmount(amount) {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error('Amount must be a positive whole number.');
  }
}

const ensureAccount = db.prepare('INSERT OR IGNORE INTO accounts (user_id) VALUES (?)');
const getBalance = db.prepare('SELECT balance FROM accounts WHERE user_id = ?');
const recordTransaction = db.prepare(`
  INSERT INTO transactions (actor_id, recipient_id, amount, kind, created_at)
  VALUES (?, ?, ?, ?, ?)
`);

function balance(userId) {
  ensureAccount.run(userId);
  return getBalance.get(userId).balance;
}

const claimDaily = db.transaction((userId, now) => {
  ensureAccount.run(userId);
  const account = db.prepare('SELECT balance, daily_at FROM accounts WHERE user_id = ?').get(userId);
  const cooldown = 24 * 60 * 60 * 1000;
  if (account.daily_at && now - account.daily_at < cooldown) {
    return { claimed: false, remainingMs: cooldown - (now - account.daily_at), balance: account.balance };
  }
  db.prepare('UPDATE accounts SET balance = balance + 100, daily_at = ? WHERE user_id = ?').run(now, userId);
  recordTransaction.run(userId, userId, 100, 'daily', now);
  return { claimed: true, balance: account.balance + 100 };
});

function timedReward(userId, kind, now, cooldown, min, max, effect = null, targetUserId = null) {
  const column = { weekly: 'weekly_at', work: 'work_at', beg: 'beg_at', crime: 'crime_at', rob: 'rob_at' }[kind];
  if (!column) throw new Error('Unknown reward type.');
  return db.transaction(() => {
    ensureAccount.run(userId);
    const account = db.prepare(`SELECT balance, bank, ${column} AS claimed_at FROM accounts WHERE user_id = ?`).get(userId);
    const energy = kind === 'work' && db.prepare(`
      SELECT 1 FROM user_effects WHERE user_id = ? AND effect = 'energy'
        AND quantity > 0 AND expires_at > ? LIMIT 1
    `).get(userId, now);
    if (energy) cooldown = Math.floor(cooldown / 2);
    if (account.claimed_at && now - account.claimed_at < cooldown) {
      return { claimed: false, remainingMs: cooldown - (now - account.claimed_at), balance: account.balance, bank: account.bank };
    }
    let reward = crypto.randomInt(min, max + 1);
    if (kind === 'rob') {
      const target = targetUserId;
      if (!target || target === userId) throw new Error('Choose another user to rob.');
      ensureAccount.run(target);
      const targetAccount = db.prepare('SELECT balance FROM accounts WHERE user_id = ?').get(target);
      const hasShield = db.prepare(`
        SELECT 1 FROM user_effects WHERE user_id = ? AND effect = 'shield' AND quantity > 0
      `).get(target);
      db.prepare(`UPDATE accounts SET ${column} = ? WHERE user_id = ?`).run(now, userId);
      if (hasShield) {
        db.prepare(`UPDATE user_effects SET quantity = quantity - 1 WHERE user_id = ? AND effect = 'shield'`).run(target);
        db.prepare('DELETE FROM user_effects WHERE user_id = ? AND effect = ? AND quantity = 0').run(target, 'shield');
        return { claimed: true, success: false, shielded: true, amount: 0 };
      }
      const success = crypto.randomInt(100) < 45 && targetAccount.balance > 0;
      if (!success) {
        const penalty = Math.min(account.balance, 50);
        db.prepare(`UPDATE accounts SET balance = balance - ?, ${column} = ? WHERE user_id = ?`).run(penalty, now, userId);
        return { claimed: true, success: false, penalty, balance: account.balance - penalty };
      }
      reward = Math.min(reward, targetAccount.balance);
      db.prepare('UPDATE accounts SET balance = balance - ? WHERE user_id = ? AND balance >= ?').run(reward, target, reward);
      db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(reward, userId);
      recordTransaction.run(target, userId, reward, 'rob', now);
      return { claimed: true, success: true, amount: reward, balance: account.balance + reward };
    }
    const cashBoost = ['work', 'beg', 'crime'].includes(kind) && db.prepare(`
        SELECT 1 FROM user_effects WHERE user_id = ? AND effect = 'cash_bonus'
          AND quantity > 0 AND expires_at > ? LIMIT 1
      `).get(userId, now);
    if (cashBoost) reward *= 2;
    const outcome = kind === 'crime' ? crypto.randomInt(100) < 55 : true;
    if (kind === 'crime' && !outcome) {
      const penalty = Math.min(account.balance, Math.max(10, Math.floor(reward / 2)));
      const shield = db.prepare(`
        SELECT 1 FROM user_effects WHERE user_id = ? AND effect = 'shield' AND quantity > 0
      `).get(userId);
      if (shield) {
        db.prepare('UPDATE user_effects SET quantity = quantity - 1 WHERE user_id = ? AND effect = ?').run(userId, 'shield');
        db.prepare('DELETE FROM user_effects WHERE user_id = ? AND effect = ? AND quantity = 0').run(userId, 'shield');
      } else {
        db.prepare('UPDATE accounts SET balance = balance - ? WHERE user_id = ?').run(penalty, userId);
      }
      db.prepare(`UPDATE accounts SET ${column} = ? WHERE user_id = ?`).run(now, userId);
      return { claimed: true, success: false, shielded: Boolean(shield), penalty: shield ? 0 : penalty, balance: account.balance - (shield ? 0 : penalty) };
    }
    db.prepare(`UPDATE accounts SET balance = balance + ?, ${column} = ? WHERE user_id = ?`).run(reward, now, userId);
    if (cashBoost) {
      db.prepare('UPDATE user_effects SET quantity = quantity - 1 WHERE user_id = ? AND effect = ?').run(userId, 'cash_bonus');
      db.prepare('DELETE FROM user_effects WHERE user_id = ? AND effect = ? AND quantity = 0').run(userId, 'cash_bonus');
    }
    recordTransaction.run(userId, userId, reward, kind, now);
    return { claimed: true, success: true, amount: reward, balance: account.balance + reward, bank: account.bank };
  })();
}

const bankTransfer = db.transaction((userId, action, amount) => {
  assertAmount(amount);
  ensureAccount.run(userId);
  if (action === 'deposit') {
    const result = db.prepare('UPDATE accounts SET balance = balance - ?, bank = bank + ? WHERE user_id = ? AND balance >= ?').run(amount, amount, userId, amount);
    if (!result.changes) throw new Error('You do not have enough wallet credits.');
  } else if (action === 'withdraw') {
    const result = db.prepare('UPDATE accounts SET bank = bank - ?, balance = balance + ? WHERE user_id = ? AND bank >= ?').run(amount, amount, userId, amount);
    if (!result.changes) throw new Error('You do not have enough credits in your bank.');
  } else throw new Error('Unknown bank action.');
  return db.prepare('SELECT balance, bank FROM accounts WHERE user_id = ?').get(userId);
});

function leaderboard(limit = 10) {
  return db.prepare('SELECT user_id, balance + bank AS total FROM accounts ORDER BY total DESC LIMIT ?').all(limit);
}

function getBounties(guildId) {
  return db.prepare(`
    SELECT id, creator_id, target_id, amount, reason, created_at FROM bounties
    WHERE guild_id = ? AND active = 1 ORDER BY id
  `).all(guildId);
}

const cancelBounty = db.transaction((guildId, bountyId, userId) => {
  const bounty = db.prepare(`
    SELECT id, creator_id, amount FROM bounties
    WHERE guild_id = ? AND id = ? AND active = 1
  `).get(guildId, bountyId);
  if (!bounty) throw new Error('That active bounty could not be found.');
  if (bounty.creator_id !== userId) throw new Error('Only the bounty creator can cancel it.');
  db.prepare('UPDATE bounties SET active = 0 WHERE id = ?').run(bounty.id);
  ensureAccount.run(userId);
  db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(bounty.amount, userId);
  recordTransaction.run(null, userId, bounty.amount, 'bounty-cancel', Date.now());
  return bounty;
});

const transfer = db.transaction((fromId, toId, amount, now) => {
  assertAmount(amount);
  if (fromId === toId) throw new Error('You cannot transfer credits to yourself.');
  ensureAccount.run(fromId);
  ensureAccount.run(toId);
  const debit = db.prepare('UPDATE accounts SET balance = balance - ? WHERE user_id = ? AND balance >= ?').run(amount, fromId, amount);
  if (!debit.changes) throw new Error('You do not have enough credits.');
  db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(amount, toId);
  recordTransaction.run(fromId, toId, amount, 'transfer', now);
  return { senderBalance: getBalance.get(fromId).balance, recipientBalance: getBalance.get(toId).balance };
});

const transactCoinflip = db.transaction((userId, wager, won, now) => {
  assertAmount(wager);
  ensureAccount.run(userId);
  const debit = db.prepare('UPDATE accounts SET balance = balance - ? WHERE user_id = ? AND balance >= ?').run(wager, userId, wager);
  if (!debit.changes) throw new Error('You do not have enough credits for that wager.');
  const payout = won ? wager * 2 : 0;
  if (payout) db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(payout, userId);
  recordTransaction.run(userId, userId, wager, won ? 'coinflip-win' : 'coinflip-loss', now);
  return { won, balance: getBalance.get(userId).balance, payout };
});

const tradeStock = db.transaction((userId, action, symbol, shares, price, now) => {
  assertAmount(shares);
  assertAmount(price);
  if (!['buy', 'sell'].includes(action)) throw new Error('Unknown stock action.');
  if (!Number.isSafeInteger(shares * price)) throw new Error('That trade is too large.');
  ensureAccount.run(userId);
  const cost = shares * price;
  const holding = db.prepare('SELECT shares FROM stock_holdings WHERE user_id = ? AND symbol = ?').get(userId, symbol);
  if (action === 'buy') {
    const debit = db.prepare('UPDATE accounts SET balance = balance - ? WHERE user_id = ? AND balance >= ?').run(cost, userId, cost);
    if (!debit.changes) throw new Error('You do not have enough credits for that purchase.');
    db.prepare(`
      INSERT INTO stock_holdings (user_id, symbol, shares) VALUES (?, ?, ?)
      ON CONFLICT(user_id, symbol) DO UPDATE SET shares = shares + excluded.shares
    `).run(userId, symbol, shares);
  } else {
    if (!holding || holding.shares < shares) throw new Error(`You do not own ${shares} ${symbol} shares.`);
    const remaining = holding.shares - shares;
    if (remaining) db.prepare('UPDATE stock_holdings SET shares = ? WHERE user_id = ? AND symbol = ?').run(remaining, userId, symbol);
    else db.prepare('DELETE FROM stock_holdings WHERE user_id = ? AND symbol = ?').run(userId, symbol);
    db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(cost, userId);
  }
  recordTransaction.run(userId, userId, cost, `stock-${action}-${symbol}`, now);
  return { balance: getBalance.get(userId).balance, cost };
});

const createBounty = db.transaction((guildId, creatorId, targetId, amount, now, reason = '') => {
  assertAmount(amount);
  if (creatorId === targetId) throw new Error('You cannot place a bounty on yourself.');
  ensureAccount.run(creatorId);
  const debit = db.prepare('UPDATE accounts SET balance = balance - ? WHERE user_id = ? AND balance >= ?').run(amount, creatorId, amount);
  if (!debit.changes) throw new Error('You do not have enough credits to fund that bounty.');
  const result = db.prepare(`
    INSERT INTO bounties (guild_id, creator_id, target_id, amount, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, creatorId, targetId, amount, String(reason).slice(0, 200), now);
  recordTransaction.run(creatorId, targetId, amount, 'bounty-open', now);
  return result.lastInsertRowid;
});

const claimBounty = db.transaction((guildId, targetId, now) => {
  const bounty = db.prepare(`
    SELECT id, creator_id, amount FROM bounties
    WHERE guild_id = ? AND target_id = ? AND active = 1 ORDER BY id LIMIT 1
  `).get(guildId, targetId);
  if (!bounty) return null;
  db.prepare('UPDATE bounties SET active = 0 WHERE id = ? AND active = 1').run(bounty.id);
  ensureAccount.run(targetId);
  db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(bounty.amount, targetId);
  recordTransaction.run(bounty.creator_id, targetId, bounty.amount, 'bounty-claim', now);
  return bounty;
});

const claimBountyById = db.transaction((guildId, bountyId, targetId, now) => {
  const bounty = db.prepare(`
    SELECT id, creator_id, target_id, amount FROM bounties
    WHERE guild_id = ? AND id = ? AND active = 1
  `).get(guildId, bountyId);
  if (!bounty) return null;
  if (bounty.target_id !== targetId) throw new Error('That bounty is not on you.');
  db.prepare('UPDATE bounties SET active = 0 WHERE id = ? AND active = 1').run(bounty.id);
  ensureAccount.run(targetId);
  db.prepare('UPDATE accounts SET balance = balance + ? WHERE user_id = ?').run(bounty.amount, targetId);
  recordTransaction.run(bounty.creator_id, targetId, bounty.amount, 'bounty-claim', now);
  return bounty;
});

const hardResetUser = db.transaction((userId) => {
  db.prepare('DELETE FROM accounts WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM transactions WHERE actor_id = ? OR recipient_id = ?').run(userId, userId);
  db.prepare('DELETE FROM stock_holdings WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM pets WHERE owner_id = ?').run(userId);
  db.prepare('DELETE FROM user_inventory WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM user_effects WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM bounties WHERE creator_id = ? OR target_id = ?').run(userId, userId);
  db.prepare('DELETE FROM tickets WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM warnings WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM user_inventory WHERE item_id IN (SELECT id FROM shop_items WHERE created_by = ? AND custom = 1)').run(userId);
  db.prepare('DELETE FROM shop_items WHERE created_by = ? AND custom = 1').run(userId);
  db.prepare('UPDATE counting_state SET last_number = 0, last_user_id = NULL WHERE last_user_id = ?').run(userId);
  return { reset: true, userId };
});

module.exports = {
  db,
  balance,
  claimDaily,
  timedReward,
  bankTransfer,
  leaderboard,
  getBounties,
  cancelBounty,
  transfer,
  transactCoinflip,
  tradeStock,
  createBounty,
  claimBounty,
  claimBountyById,
  hardResetUser,
};
