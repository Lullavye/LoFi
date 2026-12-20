'use strict';

const { db } = require('./db');

const petSelect = db.prepare('SELECT * FROM pets WHERE owner_id = ?');

function getPet(ownerId, now = Date.now()) {
  const pet = petSelect.get(ownerId);
  if (!pet) return null;
  const elapsedHours = Math.max(0, Math.floor((now - pet.last_cared_at) / (60 * 60 * 1000)));
  return {
    ...pet,
    hunger: Math.max(0, pet.hunger - elapsedHours * 5),
    happiness: Math.max(0, pet.happiness - elapsedHours * 3),
  };
}

function adopt(ownerId, name, species = 'fox') {
  const cleanName = String(name || '').trim().slice(0, 24);
  if (!cleanName) throw new Error('Give your companion a name.');
  const cleanSpecies = String(species || 'fox').trim().toLowerCase().slice(0, 20);
  if (!/^[a-z-]+$/.test(cleanSpecies)) throw new Error('Species must be a simple name such as fox, cat, or dragon.');
  if (petSelect.get(ownerId)) throw new Error('You already have a companion. Use `!pet` to check in.');
  db.prepare(`
    INSERT INTO pets (owner_id, name, species, last_cared_at) VALUES (?, ?, ?, ?)
  `).run(ownerId, cleanName, cleanSpecies, Date.now());
  return getPet(ownerId);
}

function care(ownerId, action) {
  const pet = petSelect.get(ownerId);
  if (!pet) throw new Error('You do not have a companion yet. Try `!pet adopt name`.');
  const now = Date.now();
  if (now - pet.last_cared_at < 30_000) {
    throw new Error(`Your companion needs a little rest. Try again in ${Math.ceil((30_000 - (now - pet.last_cared_at)) / 1000)} seconds.`);
  }
  const updates = {
    feed: { hunger: 25, happiness: 4, xp: 10, reaction: '🍎 Your companion enjoyed a snack.' },
    play: { hunger: -8, happiness: 20, xp: 15, reaction: '🎾 Your companion had fun playing.' },
  };
  const update = updates[action];
  if (!update) throw new Error('Choose `care` (or `feed`) or `play`.');
  const xp = pet.xp + update.xp;
  const level = Math.floor(xp / 100) + 1;
  db.prepare(`
    UPDATE pets SET hunger = MIN(100, MAX(0, hunger + ?)),
      happiness = MIN(100, MAX(0, happiness + ?)), xp = ?, level = ?, last_cared_at = ?
    WHERE owner_id = ?
  `).run(update.hunger, update.happiness, xp, level, now, ownerId);
  return { pet: getPet(ownerId, now), reaction: update.reaction, leveledUp: level > pet.level };
}

module.exports = { getPet, adopt, care };
