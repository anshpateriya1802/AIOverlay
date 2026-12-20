const DEFAULT_PROVIDER_ORDER = ['openrouter', 'cloudflare', 'qwen', 'gemini', 'openai'];

function orderProviders(requestedOrder, availableProviders) {
  const order = ['openrouter', ...requestedOrder, ...DEFAULT_PROVIDER_ORDER];
  const seen = new Set();
  return order.filter((provider) => {
    if (seen.has(provider) || !availableProviders[provider]) return false;
    seen.add(provider);
    return true;
  });
}

module.exports = { orderProviders };
