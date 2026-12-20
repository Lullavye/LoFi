'use strict';

const http = require('node:http');
const { URL } = require('node:url');
const proceduralShop = require('../modules/proceduralShop');

const DEFAULT_ORIGINS = new Set(['https://sylkin.cfd', 'https://www.sylkin.cfd']);
const CACHE_TTL_MS = 5000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 90;

function createApiServer({ client, commands, store, companions, shop, now = Date.now, rateLimit = RATE_LIMIT } = {}) {
  if (!client || !commands || !store || !companions || !shop) {
    throw new TypeError('API server requires client, commands, store, companions, and shop.');
  }
  const cache = new Map();
  const requestsByIp = new Map();
  const allowedOrigins = new Set(DEFAULT_ORIGINS);
  if (process.env.WEBSITE_ORIGIN) {
    try {
      const origin = new URL(process.env.WEBSITE_ORIGIN).origin;
      allowedOrigins.add(origin);
    } catch {
      throw new Error('WEBSITE_ORIGIN must be a valid absolute URL.');
    }
  }

  function cached(key, create) {
    const time = now();
    const current = cache.get(key);
    if (current && current.expiresAt > time) return current.value;
    const value = create();
    cache.set(key, { value, expiresAt: time + CACHE_TTL_MS });
    if (cache.size > 300) {
      for (const [cacheKey, entry] of cache) if (entry.expiresAt <= time) cache.delete(cacheKey);
      while (cache.size > 300) cache.delete(cache.keys().next().value);
    }
    return value;
  }

  function limited(ip) {
    const time = now();
    let entry = requestsByIp.get(ip);
    if (!entry || entry.resetAt <= time) entry = { count: 0, resetAt: time + RATE_WINDOW_MS };
    entry.count += 1;
    requestsByIp.set(ip, entry);
    if (requestsByIp.size > 5000) {
      for (const [address, value] of requestsByIp) if (value.resetAt <= time) requestsByIp.delete(address);
    }
    return entry.count > rateLimit;
  }

  function writeJson(response, status, value, origin) {
    if (origin && allowedOrigins.has(origin)) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
    }
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'public, max-age=5');
    response.writeHead(status);
    response.end(JSON.stringify(value));
  }

  function route(request, response) {
    const origin = request.headers.origin;
    if (request.method === 'OPTIONS') {
      if (origin && allowedOrigins.has(origin)) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        response.setHeader('Access-Control-Max-Age', '600');
        response.setHeader('Vary', 'Origin');
      }
      response.writeHead(204);
      response.end();
      return;
    }
    if (limited(request.socket.remoteAddress || 'unknown')) {
      writeJson(response, 429, { error: 'rate_limit_exceeded' }, origin);
      return;
    }
    if (request.method !== 'GET') {
      writeJson(response, 405, { error: 'method_not_allowed' }, origin);
      return;
    }

    let url;
    try {
      url = new URL(request.url, 'http://localhost');
    } catch {
      writeJson(response, 400, { error: 'invalid_request_url' }, origin);
      return;
    }
    const cacheKey = `${url.pathname}?${url.searchParams.toString()}`;
    try {
      if (url.pathname === '/api/health') {
        writeJson(response, 200, cached(cacheKey, () => ({
          ok: true,
          bot: 'Ømni',
          uptime: Math.floor(process.uptime()),
          pid: process.pid,
          status: client.isReady() ? 'online' : 'starting',
        })), origin);
        return;
      }
      if (url.pathname === '/api/stats') {
        writeJson(response, 200, cached(cacheKey, () => ({
          guildCount: client.guilds.cache.size,
          userCount: client.guilds.cache.reduce((total, guild) => total + (guild.memberCount || 0), 0),
          commandCount: commands.commands.filter((command) => !command.ownerOnly && !command.hidden).length,
          shopItemCount: proceduralShop.TOTAL_COUNT + shop.CATALOG.length,
          proceduralShopItemCount: proceduralShop.TOTAL_COUNT,
          heapMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024 * 10) / 10,
          uptime: Math.floor(process.uptime()),
        })), origin);
        return;
      }
      if (url.pathname === '/api/commands') {
        writeJson(response, 200, cached(cacheKey, () => {
          const publicCommands = commands.commands
            .filter((command) => !command.ownerOnly && !command.hidden)
            .map(({ name, aliases, description, usage, category, cooldownMs }) => ({
              name, aliases, description, usage, category, cooldownMs,
            }));
          const categories = {};
          for (const command of publicCommands) {
            (categories[command.category] ||= []).push(command);
          }
          return { count: publicCommands.length, commands: publicCommands, categories };
        }), origin);
        return;
      }
      if (url.pathname === '/api/leaderboard') {
        writeJson(response, 200, cached(cacheKey, () => {
          const limit = Math.min(25, Math.max(10, Number.parseInt(url.searchParams.get('limit') || '10', 10) || 10));
          const mintCoins = store.leaderboard(limit).map((row, index) => ({
            rank: index + 1,
            userId: row.user_id,
            displayName: client.users.cache.get(row.user_id)?.username || row.user_id,
            score: row.total,
          }));
          const pets = companions.leaderboard(limit).map((row, index) => ({
            rank: index + 1,
            userId: row.owner_id,
            displayName: row.name,
            score: row.level,
            happiness: row.happiness,
          }));
          return { mintCoins, pets };
        }), origin);
        return;
      }
      if (url.pathname === '/api/shop') {
        const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
        const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('limit') || '20', 10) || 20));
        const result = cached(cacheKey, () => proceduralShop.search({
          page,
          limit,
          q: url.searchParams.get('q') || '',
          category: url.searchParams.get('category') || '',
          rarity: url.searchParams.get('rarity') || '',
        }));
        writeJson(response, 200, result, origin);
        return;
      }
      const itemMatch = /^\/api\/shop\/([^/]+)$/.exec(url.pathname);
      if (itemMatch) {
        let id;
        try { id = decodeURIComponent(itemMatch[1]); } catch {
          writeJson(response, 400, { error: 'invalid_item_id' }, origin);
          return;
        }
        const item = cached(cacheKey, () => proceduralShop.getItem(id) || store.db.prepare('SELECT id, name, category, emoji, rarity, price, description FROM shop_items WHERE id = ?').get(id) || null);
        writeJson(response, item ? 200 : 404, item || { error: 'item_not_found' }, origin);
        return;
      }
      if (url.pathname === '/api/events') {
        writeJson(response, 200, cached(cacheKey, () => ({ active: null, weather: null })), origin);
        return;
      }
      writeJson(response, 404, { error: 'not_found' }, origin);
    } catch (error) {
      console.error('[Ømni API] Request failed:', error);
      writeJson(response, 500, { error: 'internal_error' }, origin);
    }
  }

  return http.createServer(route);
}

module.exports = { createApiServer };
