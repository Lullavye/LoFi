'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const ai = require('../src/modules/ai');

test('Mint returns a graceful offline response when Groq is not configured', async () => {
  const previousKey = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  try {
    const result = await ai.respond({ userId: 'offline-user', prompt: 'hello' });
    assert.equal(result.fallback, true);
    assert.match(result.text, /offline mode/i);
    assert.equal(result.chunks.length, 1);
  } finally {
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
  }
});

test('Mint splits long responses into Discord-safe chunks', () => {
  const chunks = ai.splitResponse(`${'lofi '.repeat(1000)}\n${'mint '.repeat(1000)}`);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 1900));
});

test('the public !mint command itself replies with the offline fallback when unconfigured', () => {
  const commandPath = path.resolve(__dirname, '../src/commands.js');
  const result = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const command = require(${JSON.stringify(commandPath)}).registry.get('mint');
    let response;
    command.run({
      message: { author: { id: 'public-user' }, reply: async (text) => { response = text; } },
      args: ['hello'],
    }).then(() => {
      assert.match(response, /offline mode/i);
    }).catch((error) => { console.error(error); process.exitCode = 1; });
  `], {
    encoding: 'utf8',
    env: { ...process.env, DISCORD_TOKEN: 'test-token', DB_PATH: ':memory:', GROQ_API_KEY: '' },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('Mint keeps short user memory, handles rate limits, and clears memory', async () => {
  const previousKey = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'test-key';
  ai._memory.clear();
  ai._cooldowns.clear();
  let now = 100_000;
  let callCount = 0;
  const fetchImpl = async (_url, options) => {
    callCount += 1;
    const body = JSON.parse(options.body);
    assert.equal(body.model, ai.DEFAULT_MODEL);
    if (callCount === 1) return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'A cozy hello.' } }] }) };
    assert.ok(body.messages.some((message) => message.content === 'A cozy hello.'));
    return { ok: false, status: 429 };
  };
  try {
    const first = await ai.respond({ userId: 'mint-user', prompt: 'Hi Mint', fetchImpl, now });
    assert.equal(first.text, 'A cozy hello.');
    now += 10_001;
    const limited = await ai.respond({ userId: 'mint-user', prompt: 'Again', fetchImpl, now });
    assert.equal(limited.fallback, true);
    assert.match(limited.text, /rate-limited/i);
    assert.equal(callCount, 2);
    ai.clearMemory('mint-user');
    assert.equal(ai._memory.has('mint-user'), false);
  } finally {
    ai._memory.clear();
    ai._cooldowns.clear();
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
  }
});
