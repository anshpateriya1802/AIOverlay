const assert = require('node:assert/strict');
const test = require('node:test');
const { retryTransient } = require('../provider-retry');

function providerError(status) {
  const error = new Error(`Provider returned ${status}`);
  error.status = status;
  return error;
}

test('retries transient 503 failures and returns a later success', async () => {
  let attempts = 0;
  const delays = [];
  const result = await retryTransient(
    async () => {
      attempts++;
      if (attempts === 1) throw providerError(503);
      return 'answer';
    },
    { sleep: async (ms) => delays.push(ms) },
  );

  assert.equal(result, 'answer');
  assert.equal(attempts, 2);
  assert.deepEqual(delays, [300]);
});

test('retries transient 429 rate limits', async () => {
  let attempts = 0;
  const result = await retryTransient(
    async () => {
      attempts++;
      if (attempts === 1) throw providerError(429);
      return 'answer';
    },
    { sleep: async () => {} },
  );

  assert.equal(result, 'answer');
  assert.equal(attempts, 2);
});

test('stops after the configured transient retry limit', async () => {
  let attempts = 0;
  const delays = [];

  await assert.rejects(
    retryTransient(
      async () => {
        attempts++;
        throw providerError(503);
      },
      { sleep: async (ms) => delays.push(ms) },
    ),
    /503/,
  );

  assert.equal(attempts, 3);
  assert.deepEqual(delays, [300, 600]);
});

test('does not retry non-transient provider errors', async () => {
  let attempts = 0;

  await assert.rejects(
    retryTransient(async () => {
      attempts++;
      throw providerError(401);
    }),
    /401/,
  );

  assert.equal(attempts, 1);
});
