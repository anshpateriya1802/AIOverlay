require('dotenv').config();

const apiKey = (process.env.GEMINI_API_KEY || '').trim();

if (!apiKey) {
  console.error('GEMINI_API_KEY is missing. Add it to electron-app/.env before running this check.');
  process.exit(1);
}

async function listModels() {
  console.log('Fetching available models for the configured Gemini API key...');
  try {
    const response = await fetch('https://generativelanguage.googleapis.com/v1/models', {
      headers: { 'x-goog-api-key': apiKey },
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error?.message || `Request failed with status ${response.status}`);
    }

    if (!Array.isArray(data.models)) {
      throw new Error('The Gemini API response did not contain a models list.');
    }

    console.log('AVAILABLE MODELS:');
    data.models.forEach((model) => {
      const methods = Array.isArray(model.supportedGenerationMethods)
        ? model.supportedGenerationMethods.join(', ')
        : 'not listed';
      console.log(`- ${model.name} (Supports: ${methods})`);
    });
  } catch (error) {
    console.error('Failed to list Gemini models:', error.message);
    process.exitCode = 1;
  }
}

listModels();
