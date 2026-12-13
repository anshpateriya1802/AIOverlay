const OPENROUTER_API_BASE_URL = 'https://openrouter.ai/api/v1';

function buildProviderModelRows(provider, textModels, visionModels) {
  const modelUses = new Map();
  for (const model of textModels) {
    modelUses.set(model, new Set([...(modelUses.get(model) || []), 'text']));
  }
  for (const model of visionModels) {
    modelUses.set(model, new Set([...(modelUses.get(model) || []), 'vision']));
  }
  return [...modelUses].map(([model, uses]) => ({
    provider,
    model,
    uses: [...uses],
  }));
}

async function getOpenRouterQuota({
  apiKey,
  managementKey,
  fetchImpl = globalThis.fetch,
}) {
  if (!managementKey && !apiKey) {
    return {
      status: 'unavailable',
      message: 'Configure an OpenRouter API key to check quota.',
    };
  }

  const accountWide = Boolean(managementKey);
  const endpoint = accountWide ? '/credits' : '/auth/key';
  const credential = managementKey || apiKey;
  const response = await fetchImpl(`${OPENROUTER_API_BASE_URL}${endpoint}`, {
    headers: { Authorization: `Bearer ${credential}` },
  });

  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error('OpenRouter returned an invalid quota response.');
  }

  if (!response.ok) {
    const message = body?.error?.message;
    throw new Error(message || `OpenRouter quota request failed (${response.status}).`);
  }

  if (accountWide) {
    const totalCredits = body?.data?.total_credits;
    const usedCredits = body?.data?.total_usage;
    if (
      typeof totalCredits !== 'number' ||
      !Number.isFinite(totalCredits) ||
      typeof usedCredits !== 'number' ||
      !Number.isFinite(usedCredits) ||
      totalCredits < 0 ||
      usedCredits < 0
    ) {
      throw new Error('OpenRouter returned malformed account-credit values.');
    }

    return {
      status: 'available',
      scope: 'account',
      totalCredits,
      usedCredits,
      remainingCredits: Math.max(0, totalCredits - usedCredits),
    };
  }

  const remainingCredits = body?.data?.limit_remaining;
  if (remainingCredits === null) {
    return {
      status: 'unavailable',
      message: 'No per-key spending limit is set. Add an OpenRouter Management key to view account credits.',
    };
  }
  const totalCredits = body?.data?.limit;
  if (
    typeof remainingCredits !== 'number' ||
    !Number.isFinite(remainingCredits) ||
    typeof totalCredits !== 'number' ||
    !Number.isFinite(totalCredits) ||
    totalCredits < 0
  ) {
    throw new Error('OpenRouter returned a malformed API-key quota value.');
  }

  return {
    status: 'available',
    scope: 'key',
    totalCredits,
    usedCredits: Math.max(0, totalCredits - remainingCredits),
    remainingCredits: Math.max(0, remainingCredits),
  };
}

module.exports = { buildProviderModelRows, getOpenRouterQuota };
