'use strict';

class EventDedupe {
  constructor({ ttlMs = 5 * 60 * 1000, cleanupIntervalMs = 60 * 1000, now = Date.now } = {}) {
    this.ttlMs = ttlMs;
    this.now = now;
    this.seenEvents = new Map();
    this.cleanupTimer = setInterval(() => this.cleanup(), cleanupIntervalMs);
    this.cleanupTimer.unref?.();
  }

  isDuplicate(type, id) {
    if (!type || !id) {
      throw new TypeError('Event type and ID are required for deduplication.');
    }

    const key = `${type}:${id}`;
    const expiresAt = this.seenEvents.get(key);
    const now = this.now();
    if (expiresAt && expiresAt > now) return true;

    this.seenEvents.set(key, now + this.ttlMs);
    return false;
  }

  cleanup() {
    const now = this.now();
    for (const [key, expiresAt] of this.seenEvents) {
      if (expiresAt <= now) this.seenEvents.delete(key);
    }
  }

  close() {
    clearInterval(this.cleanupTimer);
    this.seenEvents.clear();
  }
}

module.exports = new EventDedupe();
module.exports.EventDedupe = EventDedupe;
