'use strict';

const crypto = require('node:crypto');
const { db } = require('./db');

const SPECIES = {
  fox: '🦊',
  cat: '🐈',
  dog: '🐕',
  wolf: '🐺',
  dragon: '🐉',
  owl: '🦉',
  slime: '🟢',
  axolotl: '🦎',
  bunny: '🐇',
  phoenix: '🔥',
};
const SPECIES_QUIRKS = {
  fox: 'Steals socks and curls up in blankets',
  cat: 'Claims the sunniest spot as their throne',
  dog: 'Greets every friend like a grand reunion',
  wolf: 'Keeps watch and loves moonlit walks',
  dragon: 'Collects shiny things and warms chilly rooms',
  owl: 'Stays curious long after sunset',
  slime: 'Bounces toward every new snack',
  axolotl: 'Loves bubbles and gentle splashes',
  bunny: 'Hops in circles when excited',
  phoenix: 'Leaves a trail of warm, glowing feathers',
};
const SPECIES_NOISES = {
  fox: 'yip!',
  cat: 'mrrp',
  dog: 'woof!',
  wolf: 'awoo',
  dragon: 'rumbles softly',
  owl: 'hoo-hoo',
  slime: 'blorp',
  axolotl: 'bubbles',
  bunny: 'sniff-sniff',
  phoenix: 'chirrs warmly',
};
const PERSONALITIES = ['Playful', 'Lazy', 'Brave', 'Curious', 'Chaotic', 'Loyal', 'Mischievous'];
const petSelect = db.prepare('SELECT * FROM pets WHERE owner_id = ?');
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

function randomRarity() {
  const roll = crypto.randomInt(100);
  if (roll < 2) return 'Legendary';
  if (roll < 10) return 'Epic';
  if (roll < 28) return 'Rare';
  if (roll < 55) return 'Uncommon';
  return 'Common';
}

function evolutionStage(level) {
  if (level >= 35) return 'Mythic / Ascended';
  if (level >= 20) return 'Elder / Guardian';
  if (level >= 10) return 'Adult / Companion';
  if (level >= 5) return 'Young / Sprout';
  return 'Hatchling / Baby';
}

function moodFor(pet) {
  if (pet.health <= 20) return 'Grumpy';
  if (pet.hunger <= 20) return 'Hungry';
  if (pet.energy <= 15) return 'Exhausted';
  if (pet.energy <= 35) return 'Sleepy';
  if (pet.happiness >= 90 && pet.hunger >= 50 && pet.energy >= 40) return 'Ecstatic';
  if (pet.happiness >= 70) return 'Happy';
  if (pet.happiness >= 40) return 'Content';
  return 'Grumpy';
}

function applyDecay(ownerId, now) {
  return db.transaction(() => {
    const pet = petSelect.get(ownerId);
    if (!pet) return null;
    const elapsedHours = Math.max(0, Math.floor((now - (pet.last_decay_at || pet.last_cared_at)) / HOUR_MS));
    if (elapsedHours > 0) {
      const starvingHours = Math.max(0, elapsedHours - Math.ceil(pet.hunger / 5));
      db.prepare(`
        UPDATE pets SET
          hunger = MAX(0, hunger - ?),
          happiness = MAX(0, happiness - ?),
          energy = MAX(0, energy - ?),
          health = MAX(0, health - ?),
          last_decay_at = last_decay_at + ?
        WHERE owner_id = ?
      `).run(elapsedHours * 5, elapsedHours * 3, elapsedHours * 2, starvingHours, elapsedHours * HOUR_MS, ownerId);
    }
    return petSelect.get(ownerId);
  })();
}

function getPet(ownerId, now = Date.now()) {
  const pet = applyDecay(ownerId, now);
  if (!pet) return null;
  const elapsedDays = Math.max(0, Math.floor((now - (pet.adopted_at || pet.last_cared_at)) / DAY_MS));
  const accessoryBonus = pet.equipped_item ? 5 : 0;
  const effective = {
    ...pet,
    health: Math.min(100, pet.health + accessoryBonus),
    happiness: Math.min(100, pet.happiness + accessoryBonus),
    energy: Math.min(100, pet.energy + accessoryBonus),
    ageDays: elapsedDays,
    mood: moodFor(pet),
    stage: evolutionStage(pet.level),
    xpIntoLevel: pet.xp % 100,
    xpToNextLevel: 100 - (pet.xp % 100),
    speciesEmoji: SPECIES[pet.species] || '🐾',
  };
  return effective;
}

function adopt(ownerId, name, species = 'fox', now = Date.now()) {
  const cleanName = String(name || '').replace(/[\r\n\t]/g, ' ').replace(/<@!?&?\d+>/g, '').replace(/@everyone|@here/gi, '').trim().slice(0, 24);
  if (!cleanName) throw new Error('Give your companion a name.');
  const cleanSpecies = String(species || 'fox').trim().toLowerCase().slice(0, 20);
  if (!Object.hasOwn(SPECIES, cleanSpecies)) throw new Error(`Choose a supported species: ${Object.keys(SPECIES).join(', ')}.`);
  const personality = PERSONALITIES[crypto.randomInt(PERSONALITIES.length)];
  try {
    db.prepare(`
      INSERT INTO pets (owner_id, name, species, rarity, personality, last_cared_at, adopted_at, last_decay_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(ownerId, cleanName, cleanSpecies, randomRarity(), personality, now, now, now);
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' || error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      throw new Error('You already have a companion. Use `!pet` to check in.');
    }
    throw error;
  }
  return getPet(ownerId, now);
}

function care(ownerId, action, now = Date.now()) {
  const updates = {
    feed: { hunger: 25, happiness: 4, energy: 0, health: 2, xp: 10, counter: 'times_fed', reaction: '🍖 Your companion enjoyed a meal.' },
    play: { hunger: -8, happiness: 20, energy: -10, health: 0, xp: 15, counter: 'times_played', reaction: '🎾 Your companion had fun playing.' },
    rest: { hunger: 0, happiness: 5, energy: 30, health: 4, xp: 8, counter: 'times_rested', reaction: '💤 Your companion rested comfortably.' },
  };
  const update = updates[action];
  if (!update) throw new Error('Choose feed, play, or rest.');
  return db.transaction(() => {
    applyDecay(ownerId, now);
    const pet = petSelect.get(ownerId);
    if (!pet) throw new Error('You do not have a companion yet. Try `!adopt fox Mochi`.');
    const cooldown = 30_000;
    if (now - pet.last_cared_at < cooldown) {
      throw new Error(`Your companion needs a little rest. Try again in ${Math.ceil((cooldown - (now - pet.last_cared_at)) / 1000)} seconds.`);
    }
    const day = new Date(now).toISOString().slice(0, 10);
    const yesterday = new Date(Date.parse(`${day}T00:00:00.000Z`) - DAY_MS).toISOString().slice(0, 10);
    const streak = pet.last_streak_date === day ? pet.care_streak : (pet.last_streak_date === yesterday ? pet.care_streak + 1 : 1);
    const personalityBonus = (pet.personality === 'Playful' && action === 'play')
      || (pet.personality === 'Loyal' && action === 'feed')
      || (pet.personality === 'Lazy' && action === 'rest') ? 3 : 0;
    const xp = pet.xp + update.xp + personalityBonus;
    const level = Math.floor(xp / 100) + 1;
    db.prepare(`
      UPDATE pets SET
        hunger = MIN(100, MAX(0, hunger + ?)),
        happiness = MIN(100, MAX(0, happiness + ?)),
        energy = MIN(100, MAX(0, energy + ?)),
        health = MIN(100, MAX(0, health + ?)),
        xp = ?, level = ?, last_cared_at = ?, last_decay_at = ?,
        ${update.counter} = ${update.counter} + 1,
        care_streak = ?, last_streak_date = ?
      WHERE owner_id = ?
    `).run(update.hunger, update.happiness, update.energy, update.health, xp, level, now, now, streak, day, ownerId);
    return { pet: getPet(ownerId, now), reaction: update.reaction, leveledUp: level > pet.level, bonusXp: personalityBonus };
  })();
}

function setBio(ownerId, value) {
  const bio = String(value || '').replace(/[\r\n\t]/g, ' ').replace(/<@!?&?\d+>/g, '').replace(/@everyone|@here/gi, '').replace(/[`*_~|]/g, '').trim().slice(0, 120);
  if (!bio) throw new Error('Provide a short bio or motto (up to 120 characters).');
  const result = db.prepare('UPDATE pets SET bio = ? WHERE owner_id = ?').run(bio, ownerId);
  if (!result.changes) throw new Error('Adopt a companion first with `!adopt <species> <name>`.');
  return getPet(ownerId);
}

function rename(ownerId, value) {
  const name = String(value || '').replace(/[\r\n\t]/g, ' ').replace(/<@!?&?\d+>/g, '').replace(/@everyone|@here/gi, '').trim().slice(0, 24);
  if (!name) throw new Error('Provide a new name (up to 24 characters).');
  const result = db.transaction(() => {
    const pet = petSelect.get(ownerId);
    if (!pet) throw new Error('Adopt a companion first with `!adopt <species> <name>`.');
    if (pet.rename_used) throw new Error('Your free rename has been used. Use a Rename Tag from `!shop`.');
    return db.prepare('UPDATE pets SET name = ?, rename_used = 1 WHERE owner_id = ?').run(name, ownerId);
  })();
  if (!result.changes) throw new Error('Your companion name was not changed.');
  return getPet(ownerId);
}

function equip(ownerId, item) {
  if (!item || !item.item_id) throw new Error('That accessory is not in your inventory.');
  const equippable = (item.category === 'Pet Supplies & Companions' && ['collectible', 'pet_accessory'].includes(item.effect))
    || item.item_id === 'lucky-charm';
  if (!equippable) throw new Error(`${item.name} cannot be equipped by a companion.`);
  const result = db.prepare('UPDATE pets SET equipped_item = ? WHERE owner_id = ?').run(item.name, ownerId);
  if (!result.changes) throw new Error('Adopt a companion first with `!adopt <species> <name>`.');
  return getPet(ownerId);
}

function unequip(ownerId) {
  const result = db.prepare('UPDATE pets SET equipped_item = NULL WHERE owner_id = ? AND equipped_item IS NOT NULL').run(ownerId);
  if (!result.changes) {
    if (!petSelect.get(ownerId)) throw new Error('Adopt a companion first with `!adopt <species> <name>`.');
    throw new Error('Your companion has no equipped accessory.');
  }
  return getPet(ownerId);
}

function leaderboard(limit = 10) {
  return db.prepare('SELECT owner_id, name, species, level, happiness FROM pets ORDER BY level DESC, happiness DESC, xp DESC LIMIT ?').all(limit);
}

module.exports = {
  SPECIES,
  SPECIES_QUIRKS,
  SPECIES_NOISES,
  PERSONALITIES,
  getPet,
  adopt,
  care,
  setBio,
  rename,
  equip,
  unequip,
  leaderboard,
  evolutionStage,
  moodFor,
};
