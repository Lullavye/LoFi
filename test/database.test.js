'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const entry = path.resolve(__dirname, '../src/db.js');
const config = path.resolve(__dirname, '../src/config.js');

function withDatabase(callback) {
  const script = `
    const assert = require('node:assert/strict');
    const store = require(${JSON.stringify(entry)});
    try { (${callback.toString()})(store); }
    finally { store.db.close(); }
  `;
  const result = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    env: { ...process.env, DISCORD_TOKEN: 'test-token', DB_PATH: ':memory:' },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test('transfers are atomic and reject insufficient balance or self-payments', () => {
  withDatabase((store) => {
    store.claimDaily('alice', 1000);
    assert.throws(() => store.transfer('alice', 'bob', 101, 1001), /enough credits/);
    assert.throws(() => store.transfer('alice', 'alice', 1, 1001), /yourself/);
    assert.equal(store.balance('alice'), 100);
    assert.equal(store.balance('bob'), 0);
    store.transfer('alice', 'bob', 40, 1002);
    assert.equal(store.balance('alice'), 60);
    assert.equal(store.balance('bob'), 40);
  });
});

test('daily reward cooldown, stock trades, and hard reset behave transactionally', () => {
  withDatabase((store) => {
    assert.equal(store.claimDaily('alice', 10_000).claimed, true);
    assert.equal(store.claimDaily('alice', 10_001).claimed, false);
    store.tradeStock('alice', 'buy', 'OMNI', 2, 25, 10_002);
    assert.throws(() => store.tradeStock('alice', 'sell', 'OMNI', 3, 25, 10_003), /do not own/);
    assert.equal(store.balance('alice'), 50);
    store.db.prepare('INSERT INTO pets (owner_id, name, last_cared_at) VALUES (?, ?, ?)').run('alice', 'Mochi', 10_000);
    store.db.prepare('INSERT INTO tickets (channel_id, guild_id, user_id, created_at) VALUES (?, ?, ?, ?)').run('ticket-1', 'guild-1', 'alice', 10_000);
    store.db.prepare('INSERT INTO counting_state (guild_id, channel_id, last_number, last_user_id) VALUES (?, ?, ?, ?)').run('guild-1', 'channel-1', 8, 'alice');
    store.hardResetUser('alice');
    assert.equal(store.balance('alice'), 0);
    assert.deepEqual(store.db.prepare('SELECT * FROM stock_holdings WHERE user_id = ?').all('alice'), []);
    assert.equal(store.db.prepare('SELECT COUNT(*) AS count FROM transactions').get().count, 0);
    assert.equal(store.db.prepare('SELECT COUNT(*) AS count FROM pets WHERE owner_id = ?').get('alice').count, 0);
    assert.equal(store.db.prepare('SELECT COUNT(*) AS count FROM tickets WHERE user_id = ?').get('alice').count, 0);
    assert.deepEqual(store.db.prepare('SELECT last_number, last_user_id FROM counting_state').get(), { last_number: 0, last_user_id: null });
  });
});

test('bounty escrow is paid once to its target', () => {
  withDatabase((store) => {
    store.claimDaily('creator', 20_000);
    store.createBounty('guild', 'creator', 'target', 75, 20_001);
    assert.equal(store.balance('creator'), 25);
    assert.equal(store.claimBounty('guild', 'someone-else', 20_002), null);
    assert.equal(store.claimBounty('guild', 'target', 20_003).amount, 75);
    assert.equal(store.balance('target'), 75);
    assert.equal(store.claimBounty('guild', 'target', 20_004), null);
  });
});

test('config module is tested with a test token but requires a token in production', () => {
  const result = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(config)})`], {
    encoding: 'utf8',
    env: { ...process.env, DISCORD_TOKEN: '' },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /DISCORD_TOKEN is required/);
});
