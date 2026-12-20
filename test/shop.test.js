'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const shopPath = path.resolve(__dirname, '../src/shop.js');
const dbPath = path.resolve(__dirname, '../src/db.js');

function runShop(callback) {
  const source = `
    const shop = require(${JSON.stringify(shopPath)});
    const store = require(${JSON.stringify(dbPath)});
    try { (${callback.toString()})(shop, store, store.db); }
    finally { store.db.close(); }
  `;
  const result = spawnSync(process.execPath, ['-e', source], {
    encoding: 'utf8',
    env: { ...process.env, DISCORD_TOKEN: 'test-token', DB_PATH: ':memory:' },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test('catalog has 275 unique items and purchases/sales remain atomic at 60% value', () => {
  runShop((shop, store, db) => {
    const catalog = shop.listItems({ page: 1, pageSize: 300 });
    assert.equal(shop.CATALOG.length, 275);
    assert.equal(catalog.total, 275);
    assert.equal(new Set(catalog.items.map((item) => item.id)).size, catalog.total);
    db.prepare('INSERT INTO accounts (user_id, balance) VALUES (?, ?)').run('buyer', 1000);
    const bought = shop.buy('buyer', 'mystery-box', 2);
    assert.equal(bought.balance, 300);
    assert.equal(shop.inventory('buyer')[0].quantity, 2);
    assert.throws(() => shop.buy('buyer', 'loot-crate', 1), /enough credits/);
    assert.equal(db.prepare('SELECT balance FROM accounts WHERE user_id = ?').get('buyer').balance, 300);
    const sold = shop.sell('buyer', 'mystery-box', 1);
    assert.equal(sold.payout, 210);
    assert.equal(shop.inventory('buyer')[0].quantity, 1);
    assert.throws(() => shop.sell('buyer', 'mystery-box', 2), /do not have/);
    assert.equal(db.prepare('SELECT balance FROM accounts WHERE user_id = ?').get('buyer').balance, 510);
  });
});

test('using consumables atomically consumes inventory and applies rewards', () => {
  runShop((shop, store, db) => {
    db.prepare('INSERT INTO accounts (user_id, balance) VALUES (?, ?)').run('buyer', 1000);
    shop.buy('buyer', 'bank-note', 1);
    const result = shop.use('buyer', 'bank-note');
    assert.equal(result.balance, 1050);
    assert.match(result.message, /350 credits/);
    assert.deepEqual(shop.inventory('buyer'), []);
    assert.throws(() => shop.use('buyer', 'bank-note'), /cannot be used|do not have/);
  });
});

test('inventory removal consumes only owned quantities without changing the wallet', () => {
  runShop((shop, store, db) => {
    db.prepare('INSERT INTO accounts (user_id, balance) VALUES (?, ?)').run('buyer', 1000);
    shop.buy('buyer', 'pet-food', 3);
    const balance = store.balance('buyer');
    assert.equal(shop.removeInventory('buyer', 'pet-food', 2).quantity, 2);
    assert.equal(shop.inventory('buyer')[0].quantity, 1);
    assert.equal(store.balance('buyer'), balance);
    assert.throws(() => shop.removeInventory('buyer', 'pet-food', 2), /do not have/);
  });
});

test('procedural purchases materialize only owned items and preserve nonnegative balances', () => {
  runShop((shop, store, db) => {
    const item = shop.proceduralShop.getItem('itm_042_07_12_3');
    db.prepare('INSERT INTO accounts (user_id, balance) VALUES (?, ?)').run('buyer', item.price - 1);
    assert.throws(() => shop.buy('buyer', item.id), /enough credits/);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM shop_items WHERE id = ?').get(item.id).count, 0);
    assert.equal(store.balance('buyer'), item.price - 1);
    db.prepare('UPDATE accounts SET balance = ? WHERE user_id = ?').run(item.price, 'buyer');
    assert.equal(shop.buy('buyer', item.id).balance, 0);
    assert.equal(db.prepare('SELECT quantity FROM user_inventory WHERE user_id = ? AND item_id = ?').get('buyer', item.id).quantity, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM shop_items WHERE id = ?').get(item.id).count, 1);
    assert.throws(() => shop.buy('buyer', 'itm_042_07_12_4'), /enough credits/);
    assert.equal(store.balance('buyer'), 0);
  });
});

test('double cash ticket doubles one successful eligible payout', () => {
  runShop((shop, store, db) => {
    db.prepare('INSERT INTO accounts (user_id, balance) VALUES (?, ?)').run('buyer', 5000);
    shop.buy('buyer', 'double-cash-ticket', 1);
    shop.use('buyer', 'double-cash-ticket');
    const result = db.transaction(() => {
      return db.prepare('SELECT quantity FROM user_effects WHERE user_id = ? AND effect = ?').get('buyer', 'cash_bonus');
    })();
    assert.equal(result.quantity, 1);
    const reward = store.timedReward('buyer', 'work', Date.now(), 60_000, 10, 10);
    assert.equal(reward.amount, 20);
    assert.equal(db.prepare('SELECT quantity FROM user_effects WHERE user_id = ? AND effect = ?').get('buyer', 'cash_bonus'), undefined);
  });
});

test('inventory gifts are transactional and cannot be duplicated by gifting', () => {
  runShop((shop, store, db) => {
    db.prepare('INSERT INTO accounts (user_id, balance) VALUES (?, ?)').run('giver', 1000);
    shop.buy('giver', 'pet-food', 2);
    shop.gift('giver', 'receiver', 'pet-food', 1);
    assert.equal(shop.inventory('giver')[0].quantity, 1);
    assert.equal(shop.inventory('receiver')[0].quantity, 1);
    assert.throws(() => shop.gift('giver', 'receiver', 'pet-food', 2), /do not have/);
  });
});

test('guild custom items and role rewards are scoped and removable', () => {
  runShop((shop, store, db) => {
    db.prepare('INSERT INTO accounts (user_id, balance) VALUES (?, ?)').run('buyer', 1000);
    const roleReward = shop.addCustom({
      guildId: 'guild-a',
      name: 'Community Helper',
      price: 250,
      description: 'A purchasable server role.',
      roleId: 'role-123',
      createdBy: 'admin',
    });
    assert.equal(shop.listItems({ guildId: 'guild-b', pageSize: 100 }).items.some((item) => item.id === roleReward.id), false);
    assert.equal(shop.buy('buyer', roleReward.id, 1, 'guild-a').cost, 250);
    assert.throws(() => shop.buy('buyer', roleReward.id, 2, 'guild-a'), /one at a time/);
    assert.equal(shop.removeCustom('guild-a', roleReward.id).id, roleReward.id);
    assert.equal(shop.inventory('buyer', 'guild-a').length, 0);
  });
});
