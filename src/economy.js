'use strict';

const crypto = require('node:crypto');
const store = require('./db');

const STOCKS = Object.freeze({ OMNI: 25, LOFI: 12, BEAT: 40 });

function integer(value, label) {
  if (!/^[1-9]\d*$/.test(String(value ?? ''))) throw new Error(`${label} must be a positive whole number.`);
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`${label} is too large.`);
  return number;
}

function daily(userId) {
  return store.claimDaily(userId, Date.now());
}

function pay(senderId, recipientId, amount) {
  return store.transfer(senderId, recipientId, integer(amount, 'Amount'), Date.now());
}

function flip(userId, wager, choice = 'heads') {
  const normalized = choice.toLowerCase();
  if (!['heads', 'tails'].includes(normalized)) throw new Error('Choose heads or tails.');
  const result = crypto.randomInt(2) === 0 ? 'heads' : 'tails';
  return { result, ...store.transactCoinflip(userId, integer(wager, 'Wager'), result === normalized, Date.now()) };
}

function market(userId) {
  const balance = store.balance(userId);
  const holdings = store.db.prepare('SELECT symbol, shares FROM stock_holdings WHERE user_id = ? ORDER BY symbol').all(userId);
  return { balance, prices: STOCKS, holdings };
}

function trade(userId, action, symbol, shares) {
  const normalizedSymbol = String(symbol || '').toUpperCase();
  const price = STOCKS[normalizedSymbol];
  if (!price) throw new Error(`Unknown stock. Available: ${Object.keys(STOCKS).join(', ')}.`);
  return store.tradeStock(userId, action.toLowerCase(), normalizedSymbol, integer(shares, 'Shares'), price, Date.now());
}

function bounty(guildId, creatorId, targetId, amount) {
  return store.createBounty(guildId, creatorId, targetId, integer(amount, 'Amount'), Date.now());
}

function claim(guildId, userId) {
  return store.claimBounty(guildId, userId, Date.now());
}

module.exports = { STOCKS, integer, daily, pay, flip, market, trade, bounty, claim };
