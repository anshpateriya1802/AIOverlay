function isTransientProviderError(error) {
  const status = error?.status;
  const message = error?.message || '';
  return status === 429 || status === 503 || /\b(?:429|503)\b/.test(message);
}

async function retryTransient(operation, {
  maxRetries = 2,
  baseDelayMs = 300,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (!isTransientProviderError(error) || attempt >= maxRetries) throw error;
      await sleep(baseDelayMs * (2 ** attempt));
    }
  }
}

module.exports = { retryTransient };
