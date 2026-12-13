const assert = require('node:assert/strict');
const test = require('node:test');
const {
  buildProviderModelRows,
  getOpenRouterQuota,
} = require('../openrouter-quota');

function response(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

test('lists each configured model once and marks its supported use cases', () => {
  assert.deepEqual(
    buildProviderModelRows(
      'openrouter',
      ['nvidia/nemotron', 'meta/muse'],
      ['meta/muse'],
    ),
    [
      { provider: 'openrouter', model: 'nvidia/nemotron', uses: ['text'] },
      { provider: 'openrouter', model: 'meta/muse', uses: ['text', 'vision'] },
    ],
  );
});

test('uses the management endpoint for account-wide OpenRouter credits', async () => {
  let request;
  const quota = await getOpenRouterQuota({
    apiKey: 'inference-key',
    managementKey: 'management-key',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return response({ data: { total_credits: 10, total_usage: 3.25 } });
    },
  });

  assert.equal(request.url, 'https://openrouter.ai/api/v1/credits');
  assert.equal(request.options.headers.Authorization, 'Bearer management-key');
  assert.deepEqual(quota, {
    status: 'available',
    scope: 'account',
    totalCredits: 10,
    usedCredits: 3.25,
    remainingCredits: 6.75,
  });
});

test('uses the inference-key endpoint for a key-specific spending limit', async () => {
  let requestUrl;
  const quota = await getOpenRouterQuota({
    apiKey: 'inference-key',
    fetchImpl: async (url) => {
      requestUrl = url;
      return response({ data: { limit: 10, limit_remaining: 2.5 } });
    },
  });

  assert.equal(requestUrl, 'https://openrouter.ai/api/v1/auth/key');
  assert.deepEqual(quota, {
    status: 'available',
    scope: 'key',
    totalCredits: 10,
    usedCredits: 7.5,
    remainingCredits: 2.5,
  });
});

test('reports account credits unavailable when there is no per-key limit', async () => {
  const quota = await getOpenRouterQuota({
    apiKey: 'inference-key',
    fetchImpl: async () => response({ data: { limit_remaining: null } }),
  });

  assert.equal(quota.status, 'unavailable');
  assert.match(quota.message, /Management key/);
});

test('reports missing credentials without making a request', async () => {
  let called = false;
  const quota = await getOpenRouterQuota({
    fetchImpl: async () => {
      called = true;
    },
  });

  assert.equal(called, false);
  assert.equal(quota.status, 'unavailable');
});

test('rejects malformed responses and surfaces provider HTTP errors', async () => {
  await assert.rejects(
    getOpenRouterQuota({
      managementKey: 'management-key',
      fetchImpl: async () => response({ data: { total_credits: '10', total_usage: 2 } }),
    }),
    /malformed account-credit values/,
  );
  await assert.rejects(
    getOpenRouterQuota({
      apiKey: 'inference-key',
      fetchImpl: async () => response({ error: { message: 'Unauthorized' } }, 401),
    }),
    /Unauthorized/,
  );
});
