'use strict';

const PREFIXES = [
  'Astral', 'Gilded', 'Neon', 'Lo-Fi', 'Chrono', 'Void', 'Crystalline', 'Spectral', 'Mint', 'Solar',
  'Lunar', 'Velvet', 'Prismatic', 'Echoing', 'Frostbound', 'Ember', 'Verdant', 'Starlit', 'Dreamwoven', 'Quantum',
];
const MATERIALS = [
  'Obsidian', 'Titanium', 'Celestial', 'Jade', 'Velvet', 'Prism', 'Carbon', 'Gold', 'Silver', 'Moonstone',
  'Rose Quartz', 'Mithril', 'Onyx', 'Sapphire', 'Cobalt', 'Amber', 'Pearl', 'Bamboo', 'Glass', 'Meteorite',
];
const EDITIONS = [
  'Classic', 'Alpha', 'Deluxe', 'Mythic', 'Prototype', 'Collector’s', 'Anniversary', 'Midnight', 'Founders', 'Eternal',
];
const BASE_KINDS = [
  ['Tools & Gear', '🧰', ['Toolkit', 'Compass', 'Lantern', 'Pocket Watch', 'Field Journal']],
  ['Rings & Accessories', '💍', ['Signet Ring', 'Chain', 'Charm', 'Brooch', 'Pendant']],
  ['Pet Supplies & Companions', '🐾', ['Pet Collar', 'Travel Bowl', 'Feather Bed', 'Squeaky Toy', 'Treat Jar']],
  ['Relics & Collectibles', '🔮', ['Relic', 'Figurine', 'Keepsake', 'Artifact', 'Crystal']],
  ['Consumables & Fun', '🧪', ['Tonic', 'Energy Snack', 'Fortune Cookie', 'Confetti', 'Lucky Draught']],
  ['Luxury & Tech', '✨', ['Music Player', 'Holo Display', 'Smart Lens', 'Pocket Console', 'Desk Lamp']],
  ['Lo-Fi Decor', '🎧', ['Vinyl Record', 'Cassette Deck', 'Café Sign', 'Rain Window', 'Cloud Pillow']],
  ['Crates & Chests', '📦', ['Supply Crate', 'Treasure Chest', 'Mystery Cache', 'Keepsake Box', 'Parcel']],
  ['Badges & Titles', '🏅', ['Trail Badge', 'Champion Crest', 'Social Pin', 'Honor Medal', 'Nameplate']],
  ['Crafting Materials', '⚒️', ['Ingot', 'Essence', 'Thread', 'Resin', 'Rune']],
];
const BASES = Object.freeze(Array.from({ length: 250 }, (_, index) => {
  const [category, emoji, nouns] = BASE_KINDS[index % BASE_KINDS.length];
  const cycle = Math.floor(index / BASE_KINDS.length);
  const descriptor = ['Wayfarer', 'Dreamer', 'Nightfall', 'Dawn Chorus', 'Rainy Day'][cycle % 5];
  return Object.freeze({
    index: index + 1,
    category,
    emoji,
    name: `${descriptor} ${nouns[Math.floor(cycle / 5) % nouns.length]} ${String(index + 1).padStart(3, '0')}`,
    basePrice: 75 + (index * 137) % 4_000,
    effect: category === 'Consumables & Fun' ? 'fortune' : category === 'Pet Supplies & Companions' ? 'pet_food' : 'collectible',
  });
}));
const BASE_BY_NAME = new Map(BASES.map((base) => [base.name.toLowerCase(), base.index]));
const CATEGORIES = new Set(BASES.map((base) => base.category.toLowerCase()));

const ITEMS_PER_BASE = PREFIXES.length * MATERIALS.length * EDITIONS.length;
const TOTAL_COUNT = BASES.length * ITEMS_PER_BASE;
const RARITIES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];

function itemFromCoordinates(baseNumber, prefixNumber, materialNumber, editionNumber) {
  if (!Number.isInteger(baseNumber) || baseNumber < 1 || baseNumber > BASES.length
    || !Number.isInteger(prefixNumber) || prefixNumber < 1 || prefixNumber > PREFIXES.length
    || !Number.isInteger(materialNumber) || materialNumber < 1 || materialNumber > MATERIALS.length
    || !Number.isInteger(editionNumber) || editionNumber < 1 || editionNumber > EDITIONS.length) return null;

  const base = BASES[baseNumber - 1];
  const rarityIndex = Math.min(4, Math.floor((prefixNumber - 1) / 4) + Math.floor((editionNumber - 1) / 3));
  const price = base.basePrice + prefixNumber * 137 + materialNumber * 83 + editionNumber * 311;
  const rarity = RARITIES[rarityIndex];
  const id = `itm_${String(baseNumber).padStart(3, '0')}_${String(prefixNumber).padStart(2, '0')}_${String(materialNumber).padStart(2, '0')}_${editionNumber}`;
  const name = `${PREFIXES[prefixNumber - 1]} ${MATERIALS[materialNumber - 1]} ${base.name} · ${EDITIONS[editionNumber - 1]}`;
  const stats = Object.freeze({
    style: (baseNumber * prefixNumber + materialNumber) % 20 + 1,
    luck: (baseNumber + prefixNumber * materialNumber + editionNumber) % 15,
  });
  return Object.freeze({
    id,
    name,
    category: base.category,
    emoji: base.emoji,
    rarity,
    price,
    resaleValue: Math.floor(price * 0.6),
    description: `${name}. ${['Uncommon', 'Epic'].includes(rarity) ? 'An' : 'A'} ${rarity.toLowerCase()} ${base.category.toLowerCase()} piece. Style +${stats.style}, luck +${stats.luck}.`,
    effect: base.effect,
    usable: base.effect === 'fortune' || base.effect === 'pet_food' ? 1 : 0,
    stats,
    procedural: true,
  });
}

function itemAt(index) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= TOTAL_COUNT) return null;
  const edition = index % EDITIONS.length + 1;
  const material = Math.floor(index / EDITIONS.length) % MATERIALS.length + 1;
  const prefix = Math.floor(index / (EDITIONS.length * MATERIALS.length)) % PREFIXES.length + 1;
  const base = Math.floor(index / ITEMS_PER_BASE) + 1;
  return itemFromCoordinates(base, prefix, material, edition);
}

function idAt(index) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= TOTAL_COUNT) return null;
  const edition = index % EDITIONS.length + 1;
  const material = Math.floor(index / EDITIONS.length) % MATERIALS.length + 1;
  const prefix = Math.floor(index / (EDITIONS.length * MATERIALS.length)) % PREFIXES.length + 1;
  const base = Math.floor(index / ITEMS_PER_BASE) + 1;
  return `itm_${String(base).padStart(3, '0')}_${String(prefix).padStart(2, '0')}_${String(material).padStart(2, '0')}_${edition}`;
}

function getItem(id) {
  const match = /^itm_(\d{3})_(\d{2})_(\d{2})_(\d{1,2})$/.exec(String(id || ''));
  if (!match) return null;
  return itemFromCoordinates(...match.slice(1).map(Number));
}

function findByName(name) {
  const normalized = String(name || '').trim().toLowerCase();
  if (!normalized || normalized.length > 200) return null;
  const [itemName, editionName] = normalized.split(' · ');
  const edition = EDITIONS.findIndex((value) => value.toLowerCase() === editionName) + 1;
  if (!edition || !itemName) return null;
  for (let prefix = 1; prefix <= PREFIXES.length; prefix += 1) {
    const prefixName = PREFIXES[prefix - 1].toLowerCase();
    if (!itemName.startsWith(`${prefixName} `)) continue;
    for (let material = 1; material <= MATERIALS.length; material += 1) {
      const materialName = MATERIALS[material - 1].toLowerCase();
      const start = `${prefixName} ${materialName} `;
      if (!itemName.startsWith(start)) continue;
      const base = BASE_BY_NAME.get(itemName.slice(start.length));
      if (base) return itemFromCoordinates(base, prefix, material, edition);
    }
  }
  return null;
}

function search({ page = 1, limit = 20, q = '', category = '', rarity = '' } = {}) {
  const validPage = Number.isSafeInteger(page) && page > 0 ? page : 1;
  const validLimit = Number.isSafeInteger(limit) ? Math.min(100, Math.max(1, limit)) : 20;
  const query = String(q || '').trim().slice(0, 200).toLowerCase();
  const categoryFilter = String(category || '').trim().toLowerCase();
  const rarityFilter = String(rarity || '').trim().toLowerCase();
  const offset = (validPage - 1) * validLimit;
  const results = [];
  let matches = 0;
  if ((categoryFilter && !CATEGORIES.has(categoryFilter)) || (rarityFilter && !RARITIES.some((value) => value.toLowerCase() === rarityFilter))) {
    return { items: results, page: validPage, limit: validLimit, total: 0, pages: 1, catalogTotal: TOTAL_COUNT };
  }
  if (!query && !categoryFilter && !rarityFilter) {
    const start = Math.min(offset, TOTAL_COUNT);
    const end = Math.min(TOTAL_COUNT, start + validLimit);
    for (let index = start; index < end; index += 1) results.push(itemAt(index));
    return {
      items: results,
      page: validPage,
      limit: validLimit,
      total: TOTAL_COUNT,
      pages: Math.max(1, Math.ceil(TOTAL_COUNT / validLimit)),
      catalogTotal: TOTAL_COUNT,
    };
  }
  for (let index = 0; index < TOTAL_COUNT; index += 1) {
    const edition = index % EDITIONS.length + 1;
    const material = Math.floor(index / EDITIONS.length) % MATERIALS.length + 1;
    const prefix = Math.floor(index / (EDITIONS.length * MATERIALS.length)) % PREFIXES.length + 1;
    const baseNumber = Math.floor(index / ITEMS_PER_BASE) + 1;
    const base = BASES[baseNumber - 1];
    if (categoryFilter && base.category.toLowerCase() !== categoryFilter) continue;
    const rarityIndex = Math.min(4, Math.floor((prefix - 1) / 4) + Math.floor((edition - 1) / 3));
    if (rarityFilter && RARITIES[rarityIndex].toLowerCase() !== rarityFilter) continue;
    const id = idAt(index);
    if (query) {
      const name = `${PREFIXES[prefix - 1]} ${MATERIALS[material - 1]} ${base.name} · ${EDITIONS[edition - 1]}`.toLowerCase();
      if (!name.includes(query) && !id.includes(query)) continue;
    }
    if (matches >= offset && results.length < validLimit) results.push(itemAt(index));
    matches += 1;
  }
  return {
    items: results,
    page: validPage,
    limit: validLimit,
    total: matches,
    pages: Math.max(1, Math.ceil(matches / validLimit)),
    catalogTotal: TOTAL_COUNT,
  };
}

function materialize(db, item) {
  if (!item?.procedural) return;
  db.prepare(`
    INSERT OR IGNORE INTO shop_items
      (id, name, category, emoji, rarity, price, description, effect, usable)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(item.id, item.name, item.category, item.emoji, item.rarity, item.price, item.description, item.effect, item.usable);
}

module.exports = {
  PREFIXES,
  MATERIALS,
  EDITIONS,
  BASES,
  TOTAL_COUNT,
  itemAt,
  idAt,
  getItem,
  findByName,
  search,
  materialize,
};
