'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const proceduralShop = require('../src/modules/proceduralShop');

test('procedural coordinate IDs cover one million unique stable items without storing catalog rows', () => {
  assert.equal(proceduralShop.TOTAL_COUNT, 1_000_000);
  const seen = new Uint8Array(proceduralShop.TOTAL_COUNT);
  for (let index = 0; index < proceduralShop.TOTAL_COUNT; index += 1) {
    const id = proceduralShop.idAt(index);
    const match = /^itm_(\d{3})_(\d{2})_(\d{2})_(\d{1,2})$/.exec(id);
    assert.ok(match, `invalid ID at ${index}`);
    const [, base, prefix, material, edition] = match.map((part) => Number(part));
    const decoded = ((base - 1) * 20 + prefix - 1) * 200 + (material - 1) * 10 + edition - 1;
    assert.equal(decoded, index);
    assert.equal(seen[decoded], 0, `duplicate item ID ${id}`);
    seen[decoded] = 1;
  }
  assert.equal(seen.reduce((total, present) => total + present, 0), 1_000_000);
  const item = proceduralShop.itemAt(835_617);
  assert.deepEqual(proceduralShop.getItem(item.id), item);
  assert.equal(proceduralShop.getItem('itm_999_99_99_9'), null);
});

test('procedural pricing, search pagination, and category filters are deterministic', () => {
  const item = proceduralShop.getItem('itm_042_07_12_3');
  assert.equal(item.price, 4_580);
  assert.equal(item.resaleValue, Math.floor(item.price * 0.6));
  assert.equal(proceduralShop.getItem(item.id).price, item.price);
  const firstPage = proceduralShop.search({ page: 1, limit: 3 });
  const secondPage = proceduralShop.search({ page: 2, limit: 3 });
  assert.equal(firstPage.total, 1_000_000);
  assert.equal(firstPage.items[0].id, 'itm_001_01_01_1');
  assert.notEqual(firstPage.items[0].id, secondPage.items[0].id);
  const filtered = proceduralShop.search({ category: 'Tools & Gear', rarity: 'Common', limit: 10 });
  assert.ok(filtered.items.length > 0);
  assert.ok(filtered.items.every((entry) => entry.category === 'Tools & Gear' && entry.rarity === 'Common'));
});
