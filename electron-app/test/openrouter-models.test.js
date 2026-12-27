const assert = require('node:assert/strict');
const test = require('node:test');
const {
  getOpenRouterReasoningConfig,
  getOpenRouterTextModels,
  getOpenRouterVisionModels,
} = require('../openrouter-models');

test('Super VL and Nemotron Ultra lead text routing and Muse is excluded', () => {
  assert.deepEqual(
    getOpenRouterTextModels(
      'nvidia/nemotron-3.5-lightning:free,nvidia/nemotron-3-ultra-550b-a55b:free,other/text-model,meta/muse-ember-1.1:free',
    ),
    [
      'nvidia/nemotron-3.5-super-vl:free',
      'nvidia/nemotron-3-ultra-550b-a55b:free',
      'nvidia/nemotron-3.5-lightning:free',
      'other/text-model',
    ],
  );
  assert.deepEqual(getOpenRouterTextModels('meta/muse-ember-1.1:free'), [
    'nvidia/nemotron-3.5-super-vl:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
  ]);
});

test('user-configured vision models are tried before the built-in free fallbacks', () => {
  assert.deepEqual(
    getOpenRouterVisionModels(
      'nvidia/nemotron-3.5-lightning:free,nvidia/nemotron-3-ultra-550b-a55b:free,meta/muse-ember-1.1:free,nvidia/nemotron-3.5-super-vl:free,other/vision-model',
    ),
    [
      'nvidia/nemotron-3.5-super-vl:free',
      'other/vision-model',
      'openrouter/free',
      'google/gemma-4-26b-a4b-it:free',
      'google/gemma-4-31b-it:free',
      'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    ],
  );
  assert.deepEqual(getOpenRouterVisionModels('nvidia/nemotron-3-ultra-550b-a55b'), [
    'openrouter/free',
    'google/gemma-4-26b-a4b-it:free',
    'google/gemma-4-31b-it:free',
    'nvidia/nemotron-3.5-super-vl:free',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  ]);
});

test('preferred models use reasoning settings that leave room for visible answers', () => {
  assert.deepEqual(
    getOpenRouterReasoningConfig('nvidia/nemotron-3-ultra-550b-a55b:free'),
    { effort: 'none' },
  );
  assert.deepEqual(
    getOpenRouterReasoningConfig('nvidia/nemotron-3.5-super-vl:free'),
    { effort: 'none' },
  );
  assert.deepEqual(
    getOpenRouterReasoningConfig('nvidia/nemotron-3.5-lightning:free'),
    { effort: 'none' },
  );
  assert.deepEqual(
    getOpenRouterReasoningConfig('meta/muse-ember-1.1:free'),
    { effort: 'minimal' },
  );
  assert.equal(getOpenRouterReasoningConfig('other/model'), null);
});
