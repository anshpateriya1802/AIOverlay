const PREFERRED_TEXT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';
const NEMOTRON_SUPER_VL_MODEL = 'nvidia/nemotron-3.5-super-vl:free';
const NEMOTRON_OMNI_VISION_MODEL = 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free';
const PREFERRED_VISION_MODEL = 'openrouter/free';
const GEMMA_26B_VISION_MODEL = 'google/gemma-4-26b-a4b-it:free';
const GEMMA_31B_VISION_MODEL = 'google/gemma-4-31b-it:free';
const NEMOTRON_TEXT_ONLY_MODELS = new Set([
  'nvidia/nemotron-3.5-lightning',
  'nvidia/nemotron-3.5-lightning:free',
  PREFERRED_TEXT_MODEL,
  'nvidia/nemotron-3-ultra-550b-a55b',
]);
const NEMOTRON_MODELS = new Set([
  ...NEMOTRON_TEXT_ONLY_MODELS,
  'nvidia/nemotron-3.5-super-vl',
  NEMOTRON_SUPER_VL_MODEL,
]);
const MUSE_MODELS = new Set([
  'meta/muse-ember-1.1',
  'meta/muse-ember-1.1:free',
]);

function parseModels(value) {
  return [...new Set((value || '').split(',').map((model) => model.trim()).filter(Boolean))];
}

function prioritizeModels(preferredModels, configuredModels) {
  return [...new Set([...preferredModels, ...configuredModels])];
}

function getOpenRouterTextModels(configured) {
  const fallbacks = parseModels(configured).filter((model) => !MUSE_MODELS.has(model));
  // Nemotron 3.5 Super VL (free) first: Nemotron 3 Ultra's free endpoint is
  // currently DEGRADED at Nvidia (HTTP 400), so it is left as the second try.
  return prioritizeModels(
    [NEMOTRON_SUPER_VL_MODEL, PREFERRED_TEXT_MODEL],
    fallbacks,
  );
}

function getOpenRouterVisionModels(configured) {
  const fallbacks = parseModels(configured).filter((model) =>
    !NEMOTRON_TEXT_ONLY_MODELS.has(model) && !MUSE_MODELS.has(model));
  const freeModels = [
    PREFERRED_VISION_MODEL,
    GEMMA_26B_VISION_MODEL,
    GEMMA_31B_VISION_MODEL,
    NEMOTRON_SUPER_VL_MODEL,
    NEMOTRON_OMNI_VISION_MODEL,
  ];
  // If the user configured explicit vision models, try those FIRST (they are
  // usually reliable paid models) before the flaky free router/Gemma endpoints.
  return fallbacks.length
    ? prioritizeModels(fallbacks, freeModels)
    : prioritizeModels(freeModels, []);
}

function getOpenRouterReasoningConfig(model) {
  if (NEMOTRON_MODELS.has(model)) return { effort: 'none' };
  if (MUSE_MODELS.has(model)) return { effort: 'minimal' };
  return null;
}

module.exports = {
  PREFERRED_TEXT_MODEL,
  PREFERRED_VISION_MODEL,
  GEMMA_31B_VISION_MODEL,
  NEMOTRON_OMNI_VISION_MODEL,
  NEMOTRON_SUPER_VL_MODEL,
  getOpenRouterReasoningConfig,
  getOpenRouterTextModels,
  getOpenRouterVisionModels,
};
