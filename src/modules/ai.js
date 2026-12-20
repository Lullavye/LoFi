'use strict';

const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-oss-20b';
const SUPPORTED_MODELS = new Set([
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'llama-3.3-70b-versatile',
]);
const TURN_LIMIT = 8;
const MEMORY_TTL_MS = 30 * 60_000;
const COOLDOWN_MS = 10_000;
const memory = new Map();
const cooldowns = new Map();

function modelName() {
  const configured = process.env.GROQ_MODEL || DEFAULT_MODEL;
  return SUPPORTED_MODELS.has(configured) ? configured : DEFAULT_MODEL;
}

function prune(now = Date.now()) {
  for (const [userId, entry] of memory) {
    if (entry.expiresAt <= now) memory.delete(userId);
  }
  for (const [userId, expiresAt] of cooldowns) {
    if (expiresAt <= now) cooldowns.delete(userId);
  }
  while (memory.size > 2000) memory.delete(memory.keys().next().value);
  while (cooldowns.size > 5000) cooldowns.delete(cooldowns.keys().next().value);
}

const cleanupTimer = setInterval(() => prune(), 5 * 60_000);
cleanupTimer.unref?.();

function clearMemory(userId) {
  memory.delete(String(userId));
}

function splitResponse(text, limit = 1900) {
  const output = [];
  let remaining = String(text || '').trim();
  while (remaining.length > limit) {
    let splitAt = remaining.lastIndexOf('\n', limit);
    if (splitAt < limit * 0.6) splitAt = remaining.lastIndexOf(' ', limit);
    if (splitAt < limit * 0.6) splitAt = limit;
    output.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }
  if (remaining) output.push(remaining);
  return output.length ? output : ['Mint is here, but the reply came back empty. Try again in a moment.'];
}

function fallback(reason) {
  if (reason === 'missing-key') return 'Mint is in cozy offline mode right now — the Groq API key is not configured yet.';
  if (reason === 'rate-limited') return 'Mint needs a tiny breather (the AI service is rate-limited). Try again in a moment.';
  return 'Mint lost the thread for a moment. Please try again shortly.';
}

async function respond({ userId, prompt, fetchImpl = globalThis.fetch, now = Date.now() }) {
  const id = String(userId || '');
  const text = String(prompt || '').trim().slice(0, 4000);
  if (!id) throw new TypeError('A user ID is required.');
  if (!text) return { text: 'Tell Mint what is on your mind, and we’ll take it from there.', chunks: ['Tell Mint what is on your mind, and we’ll take it from there.'] };
  prune(now);
  if (!process.env.GROQ_API_KEY) {
    const message = fallback('missing-key');
    return { text: message, chunks: [message], fallback: true };
  }
  const nextAvailable = cooldowns.get(id) || 0;
  if (nextAvailable > now) {
    const message = `Mint is thinking — try again in ${Math.ceil((nextAvailable - now) / 1000)} seconds.`;
    return { text: message, chunks: [message], cooldown: true };
  }
  cooldowns.set(id, now + COOLDOWN_MS);
  const previous = memory.get(id);
  const messages = [
    {
      role: 'system',
      content: 'You are Ømni / Mint, a witty, cozy lo-fi companion. Be warm, playful, respectful, concise, and Discord-friendly. Do not claim to have performed actions outside this chat. Avoid walls of text.',
    },
    ...(previous?.messages || []),
    { role: 'user', content: text },
  ];
  try {
    const response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ model: modelName(), messages, temperature: 0.8, max_tokens: 700 }),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 429) {
      const message = fallback('rate-limited');
      return { text: message, chunks: [message], fallback: true };
    }
    if (!response.ok) {
      return { text: fallback('api-error'), chunks: [fallback('api-error')], fallback: true };
    }
    const payload = await response.json();
    const answer = payload?.choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) {
      return { text: fallback('api-error'), chunks: [fallback('api-error')], fallback: true };
    }
    const assistantText = answer.trim().slice(0, 12_000);
    const updatedMessages = [...(previous?.messages || []), { role: 'user', content: text }, { role: 'assistant', content: assistantText }]
      .slice(-TURN_LIMIT * 2);
    memory.delete(id);
    memory.set(id, { messages: updatedMessages, expiresAt: now + MEMORY_TTL_MS });
    return { text: assistantText, chunks: splitResponse(assistantText) };
  } catch {
    const message = fallback('api-error');
    return { text: message, chunks: [message], fallback: true };
  }
}

module.exports = {
  ENDPOINT,
  DEFAULT_MODEL,
  SUPPORTED_MODELS,
  respond,
  clearMemory,
  splitResponse,
  _memory: memory,
  _cooldowns: cooldowns,
};
