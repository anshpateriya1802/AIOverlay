const { app, BrowserWindow, globalShortcut, ipcMain, systemPreferences, desktopCapturer, screen } = require('electron');
const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

// ─── Safe logging: prevent crash on broken stdout/stderr (EIO) ────────
const _origLog = console.log.bind(console);
const _origError = console.error.bind(console);
const _origWarn = console.warn.bind(console);

function safePrint(fn, args) {
  try {
    fn(...args);
  } catch (e) {
    // Swallow EIO / EPIPE — the output stream is gone, nothing we can do
    if (e && (e.code === 'EIO' || e.code === 'EPIPE' || (e.message && e.message.includes('EIO')))) {
      return;
    }
    // Re-throw anything else
    throw e;
  }
}

console.log = (...args) => safePrint(_origLog, args);
console.error = (...args) => safePrint(_origError, args);
console.warn = (...args) => safePrint(_origWarn, args);

// Global safety net — prevent EIO from killing the process
process.on('uncaughtException', (err) => {
  if (err && (err.code === 'EIO' || err.code === 'EPIPE' || (err.message && err.message.includes('write EIO')))) {
    // Silently ignore — the output pipe is broken
    return;
  }
  // For any other uncaught error, log it (best-effort) and exit
  try { _origError('[FATAL] Uncaught exception:', err); } catch (_) { /* stream dead */ }
  process.exit(1);
});

process.stdout?.on?.('error', (err) => {
  if (err.code === 'EIO' || err.code === 'EPIPE') return; // ignore
});
process.stderr?.on?.('error', (err) => {
  if (err.code === 'EIO' || err.code === 'EPIPE') return; // ignore
});

let mainWindow;

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const OPENAI_API_KEY = (process.env.OPENAI_API_KEY || '').trim();
const OPENROUTER_API_KEY = (process.env.OPENROUTER_API_KEY || '').trim();

const genAI = GEMINI_API_KEY ? new GoogleGenerativeAI(GEMINI_API_KEY) : null;

const SYSTEM_INSTRUCTION =
  'You are an interview assistant. Provide short, bulleted, and helpful hints based on the conversation.';

const VISION_SYSTEM_INSTRUCTION =
  'You are an expert problem-solving assistant. Analyze the screenshot carefully. ' +
  'Identify any questions, coding problems, MCQs, assignments, or prompts visible on screen. ' +
  'Provide clear, concise, and correct answers. For coding problems, include working code with brief explanations. ' +
  'For MCQs, state the correct option and why. Format your response with bullet points for readability.';

/** Default order: newer Flash first; 2.0-free-tier is often exhausted (limit 0) while 2.5 still works. */
const DEFAULT_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
];

/** Vision-capable models for screenshot analysis */
const DEFAULT_GEMINI_VISION_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
];

let lastSuccessfulGeminiModel = null;
let lastSuccessfulVisionModel = null;

function parseGeminiModelsFromEnv() {
  const raw = (process.env.GEMINI_MODEL || '').trim();
  if (!raw) return null;
  const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? list : null;
}

function buildModelsToTry() {
  const base = parseGeminiModelsFromEnv() || DEFAULT_GEMINI_MODELS;
  const preferred = lastSuccessfulGeminiModel;
  if (!preferred || !base.includes(preferred)) return [...base];
  return [preferred, ...base.filter((m) => m !== preferred)];
}

function buildVisionModelsToTry() {
  const base = DEFAULT_GEMINI_VISION_MODELS;
  const preferred = lastSuccessfulVisionModel;
  if (!preferred || !base.includes(preferred)) return [...base];
  return [preferred, ...base.filter((m) => m !== preferred)];
}

function hasOpenAI() {
  return !!OPENAI_API_KEY;
}

function hasGemini() {
  return !!genAI;
}

function hasOpenRouter() {
  return !!OPENROUTER_API_KEY;
}

/**
 * Comma-separated try order: openrouter, openai, gemini (e.g. LLM_PROVIDER=openrouter,openai).
 * If unset: OpenRouter first when all keys exist, then OpenAI, then Gemini.
 */
function resolveProviderChain() {
  const raw = (process.env.LLM_PROVIDER || '').trim().toLowerCase();
  if (raw) {
    const requested = raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s === 'openrouter' || s === 'openai' || s === 'gemini');
    if (requested.length) {
      const chain = [];
      for (const p of requested) {
        if (p === 'openrouter' && hasOpenRouter()) chain.push('openrouter');
        if (p === 'openai' && hasOpenAI()) chain.push('openai');
        if (p === 'gemini' && hasGemini()) chain.push('gemini');
      }
      if (chain.length) return chain;
      console.warn(
        `[LLM] LLM_PROVIDER=${raw} but no matching API keys for that chain. Using default key-based order.`,
      );
    } else {
      console.warn('[LLM] LLM_PROVIDER has no valid entries. Using default key-based order.');
    }
  }
  
  const defaultChain = [];
  if (hasOpenRouter()) defaultChain.push('openrouter');
  if (hasOpenAI()) defaultChain.push('openai');
  if (hasGemini()) defaultChain.push('gemini');
  return defaultChain;
}

// ─── Text-based LLM (existing) ───────────────────────────────────────

async function generateWithOpenRouter(text, history) {
  const model = (process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash').trim();
  const base = 'https://openrouter.ai/api/v1';

  const messages = [
    { role: 'system', content: SYSTEM_INSTRUCTION },
    ...history.map((msg) => ({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content,
    })),
    { role: 'user', content: text },
  ];

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://github.com/AIOverlay',
      'X-Title': 'AIOverlay',
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.6,
    }),
  });

  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (!res.ok) {
    const errMsg = data.error?.message || `${res.status} ${res.statusText}`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  const out = data.choices?.[0]?.message?.content;
  if (!out || typeof out !== 'string') {
    throw new Error('Empty OpenRouter response');
  }
  console.log(`[LLM] Success with OpenRouter (${model})`);
  return out;
}

async function generateWithOpenAI(text, history) {
  const model = (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim();
  const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');

  const messages = [
    { role: 'system', content: SYSTEM_INSTRUCTION },
    ...history.map((msg) => ({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content,
    })),
    { role: 'user', content: text },
  ];

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.6,
    }),
  });

  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (!res.ok) {
    const errMsg = data.error?.message || `${res.status} ${res.statusText}`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  const out = data.choices?.[0]?.message?.content;
  if (!out || typeof out !== 'string') {
    throw new Error('Empty OpenAI response');
  }
  console.log(`[LLM] Success with OpenAI (${model})`);
  return out;
}

async function generateWithGemini(text, history) {
  const modelsToTry = buildModelsToTry();
  let lastError = '';

  const chatHistory = history.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));

  for (const modelName of modelsToTry) {
    try {
      console.log(`[LLM] Attempting ${modelName}...`);

      const model = genAI.getGenerativeModel({ model: modelName }, { apiVersion: 'v1' });

      const result = await model.generateContent({
        contents: [
          { role: 'user', parts: [{ text: `SYSTEM INSTRUCTION: ${SYSTEM_INSTRUCTION}` }] },
          ...chatHistory,
          { role: 'user', parts: [{ text }] },
        ],
      });

      const responseText = result.response.text();
      lastSuccessfulGeminiModel = modelName;
      console.log(`[LLM] Success with ${modelName}`);
      return responseText;
    } catch (error) {
      console.error(`[LLM] Fail with ${modelName}:`, error.message);
      lastError = error.message;
      const msg = error.message || '';
      const tryNext =
        msg.includes('404') ||
        msg.includes('not found') ||
        msg.includes('429') ||
        msg.includes('Too Many Requests') ||
        msg.includes('Quota exceeded');
      if (tryNext) continue;
      throw error;
    }
  }

  lastSuccessfulGeminiModel = null;
  throw new Error(lastError || 'All configured Gemini models failed');
}

// ─── Vision-based LLM (NEW — screen analysis) ────────────────────────

async function analyzeWithGeminiVision(base64Image, history) {
  const modelsToTry = buildVisionModelsToTry();
  let lastError = '';

  // Strip data URL prefix if present
  const imageData = base64Image.replace(/^data:image\/\w+;base64,/, '');

  for (const modelName of modelsToTry) {
    try {
      console.log(`[Vision] Attempting ${modelName}...`);

      const model = genAI.getGenerativeModel({ model: modelName }, { apiVersion: 'v1' });

      const imagePart = {
        inlineData: {
          data: imageData,
          mimeType: 'image/png',
        },
      };

      // Build content with history context
      const contents = [];

      // Add conversation history for context
      if (history && history.length > 0) {
        for (const msg of history) {
          contents.push({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: msg.content }],
          });
        }
      }

      // Add the screenshot with the vision prompt
      contents.push({
        role: 'user',
        parts: [
          imagePart,
          { text: VISION_SYSTEM_INSTRUCTION },
        ],
      });

      const result = await model.generateContent({ contents });
      const responseText = result.response.text();
      lastSuccessfulVisionModel = modelName;
      console.log(`[Vision] Success with ${modelName}`);
      return responseText;
    } catch (error) {
      console.error(`[Vision] Fail with ${modelName}:`, error.message);
      lastError = error.message;
      const msg = error.message || '';
      const tryNext =
        msg.includes('404') ||
        msg.includes('not found') ||
        msg.includes('429') ||
        msg.includes('Too Many Requests') ||
        msg.includes('Quota exceeded');
      if (tryNext) continue;
      throw error;
    }
  }

  lastSuccessfulVisionModel = null;
  throw new Error(lastError || 'All Gemini vision models failed');
}

async function analyzeWithOpenAIVision(base64Image, history) {
  const model = (process.env.OPENAI_VISION_MODEL || process.env.OPENAI_MODEL || 'gpt-4o-mini').trim();
  const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');

  // Ensure data URL format
  const imageUrl = base64Image.startsWith('data:')
    ? base64Image
    : `data:image/png;base64,${base64Image}`;

  const messages = [
    { role: 'system', content: VISION_SYSTEM_INSTRUCTION },
    ...history.map((msg) => ({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content,
    })),
    {
      role: 'user',
      content: [
        {
          type: 'image_url',
          image_url: { url: imageUrl, detail: 'high' },
        },
        {
          type: 'text',
          text: 'Analyze this screenshot. Identify and answer any questions, problems, or prompts visible on screen.',
        },
      ],
    },
  ];

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4,
      max_tokens: 4096,
    }),
  });

  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (!res.ok) {
    const errMsg = data.error?.message || `${res.status} ${res.statusText}`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  const out = data.choices?.[0]?.message?.content;
  if (!out || typeof out !== 'string') {
    throw new Error('Empty OpenAI vision response');
  }
  console.log(`[Vision] Success with OpenAI (${model})`);
  return out;
}

async function analyzeWithOpenRouterVision(base64Image, history) {
  const model = (process.env.OPENROUTER_VISION_MODEL || process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash').trim();
  const base = 'https://openrouter.ai/api/v1';

  // Ensure data URL format
  const imageUrl = base64Image.startsWith('data:')
    ? base64Image
    : `data:image/png;base64,${base64Image}`;

  const messages = [
    { role: 'system', content: VISION_SYSTEM_INSTRUCTION },
    ...history.map((msg) => ({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content,
    })),
    {
      role: 'user',
      content: [
        {
          type: 'image_url',
          image_url: { url: imageUrl },
        },
        {
          type: 'text',
          text: 'Analyze this screenshot. Identify and answer any questions, problems, or prompts visible on screen.',
        },
      ],
    },
  ];

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://github.com/AIOverlay',
      'X-Title': 'AIOverlay',
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4,
      max_tokens: 4096,
    }),
  });

  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (!res.ok) {
    const errMsg = data.error?.message || `${res.status} ${res.statusText}`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  const out = data.choices?.[0]?.message?.content;
  if (!out || typeof out !== 'string') {
    throw new Error('Empty OpenRouter vision response');
  }
  console.log(`[Vision] Success with OpenRouter (${model})`);
  return out;
}

// ─── Error classification helpers ─────────────────────────────────────

function openaiErrorShouldTryNextProvider(err) {
  const msg = (err && err.message) || '';
  const status = err && err.status;
  if (status === 429 || status === 401 || status === 403) return true;
  if (msg.includes('429')) return true;
  if (msg.includes('rate limit') || msg.includes('Rate limit')) return true;
  if (msg.includes('401') || msg.includes('403')) return true;
  return false;
}

function geminiErrorShouldTryNextProvider(err) {
  const msg = (err && err.message) || '';
  if (
    msg.includes('404') ||
    msg.includes('not found') ||
    msg.includes('429') ||
    msg.includes('Too Many Requests') ||
    msg.includes('Quota exceeded') ||
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('API key') ||
    msg.includes('API_KEY')
  ) {
    return true;
  }
  return false;
}

// ─── Window creation & IPC ────────────────────────────────────────────

async function createWindow() {
  const chain = resolveProviderChain();
  console.log(
    'LLM:',
    chain.length
      ? `providers: ${chain.join(' → ')}`
      : 'no provider keys (set OPENAI_API_KEY and/or GEMINI_API_KEY)',
  );
  console.log('Gemini SDK Status:', genAI ? 'Initialized' : 'Missing GEMINI_API_KEY');
  console.log('OpenAI:', hasOpenAI() ? 'API key present' : 'Missing OPENAI_API_KEY');

  mainWindow = new BrowserWindow({
    width: 420,
    height: 650,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    hasShadow: false,
    acceptFirstMouse: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.setContentProtection(true);
  if (app.dock) app.dock.hide();
  mainWindow.setSkipTaskbar(true);
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  mainWindow.loadFile('index.html');

  // ─── Existing: text-based LLM ───
  ipcMain.handle('generate-response', async (event, text, history) => {
    const providers = resolveProviderChain();
    if (!providers.length) {
      throw new Error('No LLM API keys provided (OpenRouter, OpenAI, or Gemini).');
    }

    let lastError = null;
    for (const provider of providers) {
      try {
        if (provider === 'openrouter') {
          return await generateWithOpenRouter(text, history);
        } else if (provider === 'openai') {
          return await generateWithOpenAI(text, history);
        } else if (provider === 'gemini') {
          return await generateWithGemini(text, history);
        }
      } catch (err) {
        console.error(`[LLM] ${provider} failed:`, err.message);
        lastError = `${provider}: ${err.message}`;
      }
    }

    return `Error: All configured LLM providers failed. Last error: ${lastError}`;
  });

  // ─── NEW: Screen capture ───
  ipcMain.handle('capture-screen', async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1920, height: 1080 },
      });

      if (!sources || sources.length === 0) {
        throw new Error('No screen sources found. Grant Screen Recording permission in System Settings.');
      }

      // Use the primary screen (first source)
      const source = sources[0];
      const thumbnail = source.thumbnail;

      if (!thumbnail || thumbnail.isEmpty()) {
        throw new Error('Screenshot is empty. Ensure Screen Recording permission is granted.');
      }

      const base64 = thumbnail.toPNG().toString('base64');
      console.log(`[Capture] Screenshot taken: ${(base64.length / 1024).toFixed(0)} KB`);
      return { success: true, image: `data:image/png;base64,${base64}` };
    } catch (error) {
      console.error('[Capture] Error:', error.message);
      return { success: false, error: error.message };
    }
  });

  // ─── NEW: Vision analysis ───
  ipcMain.handle('analyze-screenshot', async (event, base64Image, history) => {
    const providers = resolveProviderChain();
    if (!providers.length) {
      return 'Error: No API keys. Add OPENROUTER_API_KEY, GEMINI_API_KEY and/or OPENAI_API_KEY to .env';
    }

    let lastError = '';

    // For vision, we try the providers in the resolved chain order.
    for (let i = 0; i < providers.length; i++) {
      const provider = providers[i];
      const hasNext = i < providers.length - 1;
      try {
        if (provider === 'openrouter') {
          return await analyzeWithOpenRouterVision(base64Image, history || []);
        } else if (provider === 'gemini') {
          return await analyzeWithGeminiVision(base64Image, history || []);
        } else if (provider === 'openai') {
          return await analyzeWithOpenAIVision(base64Image, history || []);
        }
      } catch (error) {
        console.error(`[Vision] ${provider} failed:`, error.message);
        lastError = `${provider}: ${error.message}`;
        const tryNext =
          hasNext &&
          ((provider === 'openai' && openaiErrorShouldTryNextProvider(error)) ||
            (provider === 'gemini' && geminiErrorShouldTryNextProvider(error)) ||
            (provider === 'openrouter')); // openrouter always falls through on error for simplicity
        if (tryNext) continue;
        return `Error: ${lastError}`;
      }
    }

    return `Error: Vision analysis failed. ${lastError}`;
  });

  // ─── NEW: Overlay hide/show (for clean screenshots) ───
  ipcMain.handle('hide-overlay', async () => {
    if (mainWindow && mainWindow.isVisible()) {
      mainWindow.hide();
    }
  });

  ipcMain.handle('show-overlay', async () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.setAlwaysOnTop(true, 'screen-saver');
    }
  });

  // ─── Mouse-event forwarding: click-through on transparent areas ───
  ipcMain.on('set-ignore-mouse-events', (event, ignore, opts) => {
    if (mainWindow) {
      mainWindow.setIgnoreMouseEvents(ignore, opts || {});
    }
  });

  // ─── Manual window dragging (replaces -webkit-app-region:drag) ───
  ipcMain.handle('get-window-position', () => {
    if (mainWindow) {
      return mainWindow.getPosition();
    }
    return [0, 0];
  });

  ipcMain.on('move-window', (event, x, y) => {
    if (mainWindow) {
      mainWindow.setPosition(Math.round(x), Math.round(y), false);
    }
  });

  // ─── Keyboard shortcuts ───
  globalShortcut.register('CommandOrControl+Shift+H', () => {
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
    }
  });

  // NEW: Cmd+Shift+S → trigger screen capture (sends event to renderer)
  globalShortcut.register('CommandOrControl+Shift+S', () => {
    if (mainWindow && mainWindow.isVisible()) {
      mainWindow.webContents.send('trigger-capture');
    }
  });
}

app.whenReady().then(async () => {
  if (process.platform === 'darwin') {
    try {
      const granted = await systemPreferences.askForMediaAccess('microphone');
      if (!granted) {
        console.warn('[App] Microphone access denied. Enable in System Settings → Privacy & Security → Microphone.');
      }
    } catch (e) {
      console.warn('[App] Microphone permission prompt failed:', e.message);
    }

    // Note: Screen Recording permission is requested automatically when desktopCapturer is first used.
    // There's no programmatic API to request it — macOS will show a system prompt.
    console.log('[App] Screen Recording permission will be requested on first capture.');
  }
  await createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
