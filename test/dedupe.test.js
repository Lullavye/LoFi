'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventDedupe } = require('../src/dedupe');

test('deduplicates event IDs within the TTL and expires them automatically', () => {
  let now = 100;
  const dedupe = new EventDedupe({ ttlMs: 50, cleanupIntervalMs: 60_000, now: () => now });
  try {
    assert.equal(dedupe.isDuplicate('message', 'same-id'), false);
    assert.equal(dedupe.isDuplicate('message', 'same-id'), true);
    assert.equal(dedupe.isDuplicate('interaction', 'same-id'), false);
    assert.equal(dedupe.isDuplicate('interaction', 'same-id'), true);
    now = 151;
    dedupe.cleanup();
    assert.equal(dedupe.isDuplicate('message', 'same-id'), false);
    assert.equal(dedupe.seenEvents.size, 1);
  } finally {
    dedupe.close();
  }
});
