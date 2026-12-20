'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('public API filters owner and hidden commands and exposes only public shop data', () => {
  const result = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const store = require(${JSON.stringify(path.join(root, 'src/db.js'))});
    const companions = require(${JSON.stringify(path.join(root, 'src/companions.js'))});
    const shop = require(${JSON.stringify(path.join(root, 'src/shop.js'))});
    const commands = {
      commands: [
        { name: 'mint', aliases: [], description: 'Public', category: 'utility' },
        { name: 'owner-secret', aliases: [], ownerOnly: true, description: 'No leak', category: 'owner' },
        { name: 'hidden-secret', aliases: [], hidden: true, description: 'No leak', category: 'owner' },
      ],
    };
    const client = {
      isReady: () => true,
      guilds: { cache: Object.assign([{ memberCount: 12 }], { reduce: Array.prototype.reduce }) },
      users: { cache: { get: () => null } },
    };
    const { createApiServer } = require(${JSON.stringify(path.join(root, 'src/api/server.js'))});
    const server = createApiServer({ client, commands, store, companions, shop });
    server.listen(0, '127.0.0.1', async () => {
      const base = 'http://127.0.0.1:' + server.address().port;
      try {
        const commandResponse = await fetch(base + '/api/commands');
        const commandBody = await commandResponse.json();
        assert.equal(commandBody.count, 1);
        assert.deepEqual(commandBody.commands.map((command) => command.name), ['mint']);
        assert.doesNotMatch(JSON.stringify(commandBody), /owner-secret|hidden-secret|No leak/);
        const stats = await (await fetch(base + '/api/stats')).json();
        assert.equal(stats.proceduralShopItemCount, 1000000);
        assert.equal(stats.shopItemCount, 1000275);
        const shopPage = await (await fetch(base + '/api/shop?page=1&limit=1')).json();
        assert.equal(shopPage.total, 1000000);
        assert.equal(shopPage.items[0].id, 'itm_001_01_01_1');
        const item = await (await fetch(base + '/api/shop/' + shopPage.items[0].id)).json();
        assert.equal(item.price, shopPage.items[0].price);
        const originResponse = await fetch(base + '/api/health', { headers: { Origin: 'https://sylkin.cfd' } });
        assert.equal(originResponse.headers.get('access-control-allow-origin'), 'https://sylkin.cfd');
        const denied = await fetch(base + '/api/health', { headers: { Origin: 'https://attacker.example' } });
        assert.equal(denied.headers.get('access-control-allow-origin'), null);
      } catch (error) {
        console.error(error);
        process.exitCode = 1;
      } finally {
        server.close(() => store.db.close());
      }
    });
  `], {
    encoding: 'utf8',
    env: { ...process.env, DISCORD_TOKEN: 'test-token', DB_PATH: ':memory:' },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
