const assert = require('node:assert/strict');
const test = require('node:test');
const { orderProviders } = require('../provider-order');

test('OpenRouter remains first and configured providers follow as fallbacks', () => {
  assert.deepEqual(
    orderProviders(['gemini'], {
      openrouter: true,
      cloudflare: true,
      opencode: false,
      gemini: true,
      openai: true,
    }),
    ['openrouter', 'gemini', 'cloudflare', 'openai'],
  );
});

test('defaults to OpenRouter, Cloudflare, Qwen, Gemini, and OpenAI in the fallback sequence', () => {
  assert.deepEqual(
    orderProviders([], {
      openrouter: true,
      cloudflare: true,
      opencode: true,
      qwen: true,
      gemini: true,
      openai: true,
    }),
    ['openrouter', 'cloudflare', 'qwen', 'gemini', 'openai'],
  );
});

test('Qwen is omitted when its vision provider is not configured', () => {
  assert.deepEqual(
    orderProviders([], {
      openrouter: true,
      cloudflare: false,
      qwen: false,
      gemini: true,
      openai: true,
    }),
    ['openrouter', 'gemini', 'openai'],
  );
});

test('an explicit provider preference can still include OpenCode', () => {
  assert.deepEqual(
    orderProviders(['opencode', 'gemini'], {
      openrouter: true,
      cloudflare: true,
      opencode: true,
      qwen: true,
      gemini: true,
      openai: true,
    }),
    ['openrouter', 'opencode', 'gemini', 'cloudflare', 'qwen', 'openai'],
  );
});
