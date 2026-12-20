const test = require('node:test');
const assert = require('node:assert/strict');
const {
  prioritizeSelectedModel,
  prioritizeSelectedProvider,
} = require('../agent-selection');

test('selected model runs first while preserving model fallbacks', () => {
  assert.deepEqual(
    prioritizeSelectedModel(['model-a', 'model-b', 'model-c'], {
      provider: 'openrouter',
      model: 'model-b',
    }),
    ['model-b', 'model-a', 'model-c'],
  );
});

test('unavailable model selection preserves default model order', () => {
  assert.deepEqual(
    prioritizeSelectedModel(['model-a', 'model-b'], {
      provider: 'openrouter',
      model: 'not-configured',
    }),
    ['model-a', 'model-b'],
  );
});

test('selected provider runs first while preserving provider fallbacks', () => {
  assert.deepEqual(
    prioritizeSelectedProvider(['openrouter', 'gemini', 'openai'], {
      provider: 'gemini',
      model: 'gemini-flash',
    }),
    ['gemini', 'openrouter', 'openai'],
  );
});
