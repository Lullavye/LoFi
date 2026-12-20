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

function bounty(guildId, creatorId, targetId, amount, reason = '') {
  return store.createBounty(guildId, creatorId, targetId, integer(amount, 'Amount'), Date.now(), reason);
}

function claim(guildId, userId) {
  return store.claimBounty(guildId, userId, Date.now());
}

function timed(userId, kind, targetId = null) {
  const rewards = {
    weekly: [7 * 24 * 60 * 60 * 1000, 500, 500],
    work: [60 * 60 * 1000, 50, 180],
    beg: [30 * 60 * 1000, 5, 65],
    crime: [2 * 60 * 60 * 1000, 100, 400],
    rob: [4 * 60 * 60 * 1000, 50, 250],
  };
  const values = rewards[kind];
  if (!values) throw new Error('Unknown activity.');
  return store.timedReward(userId, kind, Date.now(), ...values, null, targetId);
}

function bank(userId, action, amount) {
  const parsed = amount === 'all'
    ? store.balance(userId)
    : integer(amount, 'Amount');
  if (parsed <= 0) throw new Error('There is no wallet balance to deposit.');
  return store.bankTransfer(userId, action, parsed);
}

function portfolio(userId) {
  const marketData = market(userId);
  const value = marketData.holdings.reduce((total, holding) => total + holding.shares * STOCKS[holding.symbol], 0);
  return { ...marketData, value };
}

module.exports = {
  STOCKS, integer, daily, pay, flip, market, trade, bounty, claim, timed, bank, portfolio,
};
