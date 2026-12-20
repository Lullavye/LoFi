'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Database = require('better-sqlite3');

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

test('pet schema migration adds profile fields without replacing existing pet data', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-pet-migration-'));
  const databasePath = path.join(directory, 'legacy.db');
  const legacyDb = new Database(databasePath);
  legacyDb.exec(`
    CREATE TABLE pets (
      owner_id TEXT PRIMARY KEY, name TEXT NOT NULL, species TEXT NOT NULL DEFAULT 'fox',
      level INTEGER NOT NULL DEFAULT 1, xp INTEGER NOT NULL DEFAULT 0,
      hunger INTEGER NOT NULL DEFAULT 80, happiness INTEGER NOT NULL DEFAULT 80,
      last_cared_at INTEGER NOT NULL
    );
    INSERT INTO pets (owner_id, name, last_cared_at) VALUES ('alice', 'Mochi', 12345);
  `);
  legacyDb.close();
  const migration = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const store = require(${JSON.stringify(entry)});
    const pet = store.db.prepare('SELECT * FROM pets WHERE owner_id = ?').get('alice');
    assert.equal(pet.name, 'Mochi');
    assert.equal(pet.health, 100);
    assert.equal(pet.energy, 100);
    assert.equal(pet.rarity, 'Common');
    assert.equal(pet.adopted_at, 12345);
    assert.ok(store.db.pragma('table_info(pets)').some((column) => column.name === 'personality'));
    store.db.close();
  `], {
    encoding: 'utf8',
    env: { ...process.env, DISCORD_TOKEN: 'test-token', DB_PATH: databasePath },
  });
  fs.rmSync(directory, { recursive: true, force: true });
  assert.equal(migration.status, 0, migration.stderr || migration.stdout);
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
