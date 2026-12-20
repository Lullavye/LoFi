'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const companionsPath = path.resolve(__dirname, '../src/companions.js');
const commandsPath = path.resolve(__dirname, '../src/commands.js');

function run(source) {
  const result = spawnSync(process.execPath, ['-e', source], {
    encoding: 'utf8',
    env: { ...process.env, DISCORD_TOKEN: 'test-token', DB_PATH: ':memory:' },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test('adoption assigns a supported personality and the pet command renders its own profile card', () => {
  run(`
    const assert = require('node:assert/strict');
    const companions = require(${JSON.stringify(companionsPath)});
    const commands = require(${JSON.stringify(commandsPath)});
    const store = require(${JSON.stringify(path.resolve(__dirname, '../src/db.js'))});
    (async () => {
      const pet = companions.adopt('owner', 'Mochi', 'axolotl');
      assert.ok(companions.PERSONALITIES.includes(pet.personality));
      assert.equal(pet.speciesEmoji, '🦎');
      assert.ok(['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'].includes(pet.rarity));
      let response;
      await commands.registry.get('petstats').run({
        message: { author: { id: 'owner' }, mentions: { users: { first: () => null } }, reply: async (value) => { response = value; } },
      });
      const card = response.embeds[0].toJSON();
      assert.match(card.title, /Mochi/);
      assert.match(card.description, /Owner: <@owner>/);
      assert.ok(card.fields.some((field) => field.name === '❤️ Health'));
      assert.equal(response.components.length, 1);
      assert.equal(response.components[0].components.length, 4);
      store.db.close();
    })().catch((error) => { console.error(error); process.exitCode = 1; });
  `);
});

test('mood, evolution, age, live stat decay, and care milestones are calculated and persisted', () => {
  run(`
    const assert = require('node:assert/strict');
    const companions = require(${JSON.stringify(companionsPath)});
    const { db } = require(${JSON.stringify(path.resolve(__dirname, '../src/db.js'))});
    const start = Date.UTC(2025, 0, 1);
    companions.adopt('owner', 'Mochi', 'fox', start);
    db.prepare('UPDATE pets SET level = 35, xp = 3499, happiness = 100, hunger = 80, energy = 100, last_decay_at = ? WHERE owner_id = ?')
      .run(start + 2 * 86_400_000 - 2 * 3_600_000, 'owner');
    let pet = companions.getPet('owner', start + 2 * 86_400_000);
    assert.equal(pet.stage, 'Mythic / Ascended');
    assert.equal(pet.ageDays, 2);
    assert.equal(pet.hunger, 70);
    assert.equal(pet.mood, 'Ecstatic');
    db.prepare('UPDATE pets SET hunger = 10, energy = 10, happiness = 20 WHERE owner_id = ?').run('owner');
    assert.equal(companions.getPet('owner', start + 2 * 86_400_000).mood, 'Hungry');
    const now = start + 3 * 86_400_000;
    db.prepare('UPDATE pets SET last_cared_at = ?, last_decay_at = ?, last_streak_date = ?, care_streak = 2 WHERE owner_id = ?')
      .run(now - 60_000, now, new Date(now - 86_400_000).toISOString().slice(0, 10), 'owner');
    const fed = companions.care('owner', 'feed', now);
    assert.equal(fed.pet.times_fed, 1);
    assert.equal(fed.pet.care_streak, 3);
    assert.ok(fed.pet.xp > 3499);
    db.close();
  `);
});

test('pet bio and free rename are sanitized, while profile buttons enforce owner-only care', () => {
  run(`
    const assert = require('node:assert/strict');
    const companions = require(${JSON.stringify(companionsPath)});
    const commands = require(${JSON.stringify(commandsPath)});
    const { db } = require(${JSON.stringify(path.resolve(__dirname, '../src/db.js'))});
    const now = Date.now();
    companions.adopt('owner', 'Mochi', 'cat', now - 60_000);
    const pet = companions.setBio('owner', 'Soft helper @everyone <@12345678901234567>');
    assert.equal(pet.bio, 'Soft helper');
    assert.equal(companions.rename('owner', 'Mochi Two').name, 'Mochi Two');
    assert.throws(() => companions.rename('owner', 'Mochi Three'), /Rename Tag/);
    const stranger = {
      isButton: () => true, customId: 'petcare:feed:owner', user: { id: 'stranger' },
      reply: async (payload) => { stranger.response = payload; },
    };
    const owner = {
      isButton: () => true, customId: 'petcare:feed:owner', user: { id: 'owner' }, guildId: 'guild',
      reply: async (payload) => { owner.response = payload; },
      update: async (payload) => { owner.response = payload; },
    };
    (async () => {
      await commands.handleInteraction(stranger);
      assert.equal(stranger.response.ephemeral, true);
      await commands.handleInteraction(owner);
      assert.ok(owner.response.embeds);
      assert.equal(db.prepare('SELECT times_fed FROM pets WHERE owner_id = ?').get('owner').times_fed, 1);
      db.close();
    })().catch((error) => { console.error(error); process.exitCode = 1; });
  `);
});
