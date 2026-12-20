'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const commandsPath = path.resolve(__dirname, '../src/commands.js');
const dbPath = path.resolve(__dirname, '../src/db.js');

test('owo wizard adopts a selected companion and publishes a safe card after avatar skip', () => {
  const result = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const commands = require(${JSON.stringify(commandsPath)});
    const store = require(${JSON.stringify(dbPath)});
    const ownerId = 'wizard-owner';
    const capture = {};
    const command = commands.registry.get('owo');
    (async () => {
      await command.run({
        message: { author: { id: ownerId }, reply: async (payload) => { capture.start = payload; } },
      });
      const speciesButton = capture.start.components[0].components[0];
      const nonce = speciesButton.data.custom_id.split(':')[2];
      const makeInteraction = (customId, type, fields = {}) => ({
        customId,
        user: { id: ownerId },
        channel: { send: async (payload) => { capture.card = payload; } },
        isButton: () => type === 'button',
        isModalSubmit: () => type === 'modal',
        showModal: async (modal) => { capture.modal = modal; },
        fields: { getTextInputValue: (key) => fields[key] },
        reply: async (payload) => { capture.reply = payload; },
      });
      await commands.handleInteraction(makeInteraction(speciesButton.data.custom_id, 'button'));
      assert.match(capture.modal.data.custom_id, /petwizard:details:/);
      await commands.handleInteraction(makeInteraction('petwizard:details:' + nonce, 'modal', {
        name: 'Pip', age: '4', personality: 'Curious',
      }));
      assert.match(capture.reply.content, /Step 3 of 3/);
      const skipId = capture.reply.components[0].components.find((button) => button.data.label === 'Skip').data.custom_id;
      await commands.handleInteraction(makeInteraction(skipId, 'button'));
      const pet = store.db.prepare('SELECT * FROM pets WHERE owner_id = ?').get(ownerId);
      assert.equal(pet.name, 'Pip');
      assert.equal(pet.species, 'fox');
      assert.equal(pet.pet_age, 4);
      assert.equal(pet.personality, 'Curious');
      assert.equal(pet.avatar_url, null);
      assert.match(capture.card.embeds[0].toJSON().fields.find((field) => field.name === 'Bond').value, /Not bonded yet/);
      assert.match(capture.card.embeds[0].toJSON().fields.find((field) => field.name === 'Latest noise').value, /yip/);
      store.db.close();
    })().catch((error) => { console.error(error); process.exitCode = 1; });
  `], {
    encoding: 'utf8',
    env: { ...process.env, DISCORD_TOKEN: 'test-token', DB_PATH: ':memory:' },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
