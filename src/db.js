'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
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
    daily_at INTEGER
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
`);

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

const createBounty = db.transaction((guildId, creatorId, targetId, amount, now) => {
  assertAmount(amount);
  if (creatorId === targetId) throw new Error('You cannot place a bounty on yourself.');
  ensureAccount.run(creatorId);
  const debit = db.prepare('UPDATE accounts SET balance = balance - ? WHERE user_id = ? AND balance >= ?').run(amount, creatorId, amount);
  if (!debit.changes) throw new Error('You do not have enough credits to fund that bounty.');
  const result = db.prepare(`
    INSERT INTO bounties (guild_id, creator_id, target_id, amount, created_at) VALUES (?, ?, ?, ?, ?)
  `).run(guildId, creatorId, targetId, amount, now);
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

const hardResetUser = db.transaction((userId) => {
  db.prepare('DELETE FROM accounts WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM transactions WHERE actor_id = ? OR recipient_id = ?').run(userId, userId);
  db.prepare('DELETE FROM stock_holdings WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM pets WHERE owner_id = ?').run(userId);
  db.prepare('DELETE FROM bounties WHERE creator_id = ? OR target_id = ?').run(userId, userId);
  db.prepare('DELETE FROM tickets WHERE user_id = ?').run(userId);
  db.prepare('UPDATE counting_state SET last_number = 0, last_user_id = NULL WHERE last_user_id = ?').run(userId);
  return { reset: true, userId };
});

module.exports = {
  db,
  balance,
  claimDaily,
  transfer,
  transactCoinflip,
  tradeStock,
  createBounty,
  claimBounty,
  hardResetUser,
};
