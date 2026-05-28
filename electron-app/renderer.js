import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2';

env.allowLocalModels = false;
env.useBrowserCache = true;

// ─── DOM References ──────────────────────────────────────────────────
const messagesContainer = document.getElementById('messages');
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const statusBadge = document.getElementById('status-badge');
const startBtn = document.getElementById('start-btn');
const clearBtn = document.getElementById('clear-btn');
const loadingIndicator = document.getElementById('loading-indicator');
const loadingText = document.getElementById('loading-text');

// Settings UI
const settingsBtn = document.getElementById('settings-btn');
const settingsPanel = document.getElementById('settings-panel');
const audioInputSelect = document.getElementById('audio-input');
const audioOutputSelect = document.getElementById('audio-output');
const audioVolumeSlider = document.getElementById('audio-volume');
const audioLevelBar = document.getElementById('audio-level-bar');

// ─── Audio config ────────────────────────────────────────────────────
const END_PAUSE_MS = 800;
const MIN_UTTERANCE_SEC = 0.3;
const MAX_UTTERANCE_SEC = 30;
const SPEECH_PEAK = 0.006;
const SILENCE_PEAK = 0.003;

function peakAbs(samples) {
  let m = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > m) m = a;
  }
  return m;
}

// ─── UI Helpers ──────────────────────────────────────────────────────

function setStatus(dotClass, text, badgeText, badgeClass) {
  statusDot.className = 'status-dot ' + dotClass;
  statusText.textContent = text;
  if (badgeText) {
    statusBadge.textContent = badgeText;
    statusBadge.className = 'status-badge ' + badgeClass;
    statusBadge.style.display = '';
  } else {
    statusBadge.style.display = 'none';
  }
}

function setLoading(active, text) {
  if (active) {
    loadingIndicator.classList.add('active');
    loadingText.textContent = text || 'Analyzing screenshot…';
    startBtn.classList.add('loading');
    startBtn.innerHTML = '<span>⏳</span> Analyzing…';
  } else {
    loadingIndicator.classList.remove('active');
    startBtn.classList.remove('loading');
    startBtn.innerHTML = '<span>📸</span> Capture & Solve <span class="shortcut-hint">⌘⇧S</span>';
  }
}

/** Convert markdown-like text to simple HTML */
function formatResponse(text) {
  let html = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Code blocks
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code>$2</code></pre>');
  // Inline code
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Bold
  html = html.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  // Bullet points
  html = html.replace(/^[\-\*] (.+)/gm, '• $1');
  // Line breaks
  html = html.replace(/\n/g, '<br>');

  return html;
}

function addMessage(text, type) {
  const p = document.createElement('p');
  p.className = `message ${type}`;
  const label = type === 'assistant' ? 'SilentGuide' : type === 'user' ? 'You' : '';
  if (label) {
    p.innerHTML = `<strong>${label}</strong>${formatResponse(text)}`;
  } else {
    p.innerHTML = formatResponse(text);
    p.className = 'message system-msg';
  }
  messagesContainer.appendChild(p);
  messagesContainer.parentElement.scrollTop = messagesContainer.parentElement.scrollHeight;
  while (messagesContainer.children.length > 40) {
    messagesContainer.removeChild(messagesContainer.firstChild);
  }
}

// ─── Audio pipeline (existing — resampling + Whisper) ────────────────

function resampleTo16k(float32, sourceSampleRate) {
  if (sourceSampleRate === 16000) return Float32Array.from(float32);
  const ratio = sourceSampleRate / 16000;
  const outLength = Math.round(float32.length / ratio);
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const x = i * ratio;
    const x0 = Math.floor(x);
    const x1 = Math.min(x0 + 1, float32.length - 1);
    const t = x - x0;
    out[i] = float32[x0] * (1 - t) + float32[x1] * t;
  }
  return out;
}

function mergeChunks(chunks) {
  let n = 0;
  for (const c of chunks) n += c.length;
  const out = new Float32Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

let transcriber;
let audioContext;
let scriptProcessor;
let mediaStream;

async function loadTranscriber() {
  try {
    return await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en', { device: 'webgpu' });
  } catch (e) {
    console.warn('[STT] WebGPU init failed, using WASM:', e.message);
    return pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en', { device: 'wasm' });
  }
}

const utteranceQueue = [];
let utteranceWorkerRunning = false;

async function drainUtteranceQueue() {
  if (utteranceWorkerRunning) return;
  utteranceWorkerRunning = true;
  try {
    while (utteranceQueue.length) {
      const merged = utteranceQueue.shift();
      await transcribeAndRespond(merged);
    }
  } finally {
    utteranceWorkerRunning = false;
    if (utteranceQueue.length) void drainUtteranceQueue();
  }
}

async function transcribeAndRespond(merged) {
  const sampleRate = audioContext.sampleRate;
  const sec = merged.length / sampleRate;
  console.log(`[STT] Utterance ${sec.toFixed(2)}s @ ${sampleRate} Hz`);
  if (peakAbs(merged) < 0.0004) return;

  const data16k = resampleTo16k(merged, sampleRate);
  try {
    const result = await transcriber(data16k, { language: 'english', task: 'transcribe' });
    const text = (result && result.text && result.text.trim()) ? result.text.trim() : '';
    console.log('[STT] Text:', text || '(empty)');
    if (!text) return;
    addMessage(text, 'user');
    await generateTextResponse(text);
  } catch (e) {
    console.error('[STT] Error:', e);
  }
}

async function initSTT() {
  setStatus('', 'Loading Whisper model…', null);
  try {
    transcriber = await loadTranscriber();
    setStatus('listening', 'Listening…', 'AUDIO', 'audio');
    await startRecording();
  } catch (e) {
    console.error('STT Init Error:', e);
    setStatus('error', 'STT Error — see console', null);
  }
}

async function startRecording() {
  try {
    if (mediaStream) {
      mediaStream.getTracks().forEach(t => t.stop());
    }

    const constraints = {
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true }
    };
    
    const selectedInput = audioInputSelect.value;
    if (selectedInput && selectedInput !== 'default') {
      constraints.audio.deviceId = { exact: selectedInput };
    }

    mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
    
    // Use an HTML Audio element for reliable playback routing to the earphones
    if (!window.playbackAudio) {
      window.playbackAudio = new Audio();
      window.playbackAudio.autoplay = true;
    }
    window.playbackAudio.srcObject = mediaStream;
    window.playbackAudio.volume = parseFloat(audioVolumeSlider.value);
    
    if (typeof window.playbackAudio.setSinkId === 'function' && audioOutputSelect.value && audioOutputSelect.value !== 'default') {
      try {
        await window.playbackAudio.setSinkId(audioOutputSelect.value);
      } catch (e) {
        console.warn('Audio element setSinkId failed:', e);
      }
    }
    window.playbackAudio.play().catch(e => console.warn('Autoplay prevented:', e));
    
    // Check if audioContext needs to be created or can be reused
    if (!audioContext || audioContext.state === 'closed') {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioContext.state === 'suspended') await audioContext.resume();

    if (window.currentSource) window.currentSource.disconnect();
    if (window.currentScriptProcessor) window.currentScriptProcessor.disconnect();
    if (window.currentMute) window.currentMute.disconnect();

    const source = audioContext.createMediaStreamSource(mediaStream);
    const bufferSize = 4096;
    scriptProcessor = audioContext.createScriptProcessor(bufferSize, 1, 1);
    
    // Mute the AudioContext path completely so it doesn't duplicate the HTML Audio element
    const mute = audioContext.createGain();
    mute.gain.value = 0; 
    
    window.currentSource = source;
    window.currentScriptProcessor = scriptProcessor;
    window.currentMute = mute;
    
    source.connect(scriptProcessor);
    scriptProcessor.connect(mute);
    mute.connect(audioContext.destination);

    const sampleRate = audioContext.sampleRate;
    const blockMs = (bufferSize / sampleRate) * 1000;
    let utteranceChunks = [];
    let speechActive = false;
    let silenceMs = 0;

    scriptProcessor.onaudioprocess = (e) => {
      const inputData = e.inputBuffer.getChannelData(0);
      const copy = new Float32Array(inputData);
      const peak = peakAbs(inputData);

      if (audioLevelBar) {
        let pct = Math.min(100, (peak / 0.1) * 100);
        audioLevelBar.style.width = pct + '%';
        if (peak >= SPEECH_PEAK) {
          audioLevelBar.style.background = '#22c55e';
        } else {
          audioLevelBar.style.background = '#71717a';
        }
      }

      if (!speechActive) {
        if (peak >= SPEECH_PEAK) { speechActive = true; silenceMs = 0; utteranceChunks = [copy]; }
        return;
      }
      utteranceChunks.push(copy);
      if (peak >= SILENCE_PEAK) { silenceMs = 0; } else { silenceMs += blockMs; }

      const totalSec = utteranceChunks.reduce((a, c) => a + c.length, 0) / sampleRate;
      if ((silenceMs >= END_PAUSE_MS && totalSec >= MIN_UTTERANCE_SEC) || totalSec >= MAX_UTTERANCE_SEC) {
        const merged = mergeChunks(utteranceChunks);
        speechActive = false; silenceMs = 0; utteranceChunks = [];
        utteranceQueue.push(merged);
        drainUtteranceQueue();
      }
    };

    setStatus('listening', 'Listening…', 'AUDIO', 'audio');
  } catch (e) {
    console.error('Mic Error:', e);
    setStatus('error', 'Mic denied', null);
  }
}

// ─── Conversation history ────────────────────────────────────────────
let conversationHistory = [];

async function generateTextResponse(text) {
  try {
    const history = conversationHistory.slice(-10);
    const response = await window.electronAPI.generateResponse(text, history);
    addMessage(response, 'assistant');
    conversationHistory.push({ role: 'user', content: text });
    conversationHistory.push({ role: 'assistant', content: response });
    if (conversationHistory.length > 20) conversationHistory = conversationHistory.slice(-20);
  } catch (error) {
    console.error('LLM Error:', error);
    addMessage('Failed to generate response.', 'assistant');
  }
}

// ─── Screen Capture + Vision (NEW) ───────────────────────────────────
let isCapturing = false;

async function startCapture() {
  if (isCapturing) return;
  isCapturing = true;

  setLoading(true, 'Capturing screen…');
  setStatus('analyzing', 'Capturing…', 'VISION', 'vision');

  try {
    // Step 1: Hide overlay so it doesn't appear in the screenshot
    await window.electronAPI.hideOverlay();
    // Small delay to ensure window is hidden
    await new Promise((r) => setTimeout(r, 350));

    // Step 2: Capture screen
    setLoading(true, 'Capturing screen…');
    const result = await window.electronAPI.captureScreen();

    // Step 3: Show overlay again
    await window.electronAPI.showOverlay();

    if (!result.success) {
      throw new Error(result.error || 'Screen capture failed');
    }

    addMessage('📸 Screen captured — analyzing…', 'system');
    setLoading(true, 'Reading questions & generating answer…');
    setStatus('analyzing', 'Analyzing screenshot…', 'VISION', 'vision');

    // Step 4: Send to vision API
    const history = conversationHistory.slice(-6);
    const answer = await window.electronAPI.analyzeScreenshot(result.image, history);

    if (answer.startsWith('Error:')) {
      addMessage(answer, 'assistant');
    } else {
      addMessage(answer, 'assistant');
      conversationHistory.push({ role: 'user', content: '[Screenshot analysis request]' });
      conversationHistory.push({ role: 'assistant', content: answer });
      if (conversationHistory.length > 20) conversationHistory = conversationHistory.slice(-20);
    }
  } catch (error) {
    console.error('[Capture] Error:', error);
    // Make sure overlay is visible again
    try { await window.electronAPI.showOverlay(); } catch (e) { /* ignore */ }
    addMessage(`Capture error: ${error.message}`, 'assistant');
  } finally {
    isCapturing = false;
    setLoading(false);
    setStatus('listening', 'Listening…', 'AUDIO', 'audio');
  }
}

// ─── Event Listeners ─────────────────────────────────────────────────
startBtn.addEventListener('click', () => startCapture());

clearBtn.addEventListener('click', () => {
  conversationHistory = [];
  messagesContainer.innerHTML =
    '<p class="message system-msg">Session cleared. Press <b style="display:inline;text-transform:none;font-size:inherit;margin:0;">Capture & Solve</b> to start.</p>';
});

// Listen for Cmd+Shift+S trigger from main process
window.electronAPI.onTriggerCapture(() => {
  startCapture();
});

// ─── Audio Settings UI ───────────────────────────────────────────────
let currentGainNode = null;
let devicesPopulated = false;

async function populateAudioDevices() {
  try {
    // Request initial permission to get proper device labels
    await navigator.mediaDevices.getUserMedia({ audio: true }).then(s => s.getTracks().forEach(t => t.stop())).catch(() => {});
    
    const devices = await navigator.mediaDevices.enumerateDevices();
    
    const currentInput = audioInputSelect.value;
    const currentOutput = audioOutputSelect.value;
    
    audioInputSelect.innerHTML = '<option value="default">Default</option>';
    audioOutputSelect.innerHTML = '<option value="default">Default</option>';
    
    devices.forEach(device => {
      if (device.kind === 'audioinput' && device.deviceId !== 'default') {
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.text = device.label || `Microphone ${device.deviceId.slice(0, 5)}...`;
        audioInputSelect.appendChild(option);
      } else if (device.kind === 'audiooutput' && device.deviceId !== 'default') {
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.text = device.label || `Speaker ${device.deviceId.slice(0, 5)}...`;
        audioOutputSelect.appendChild(option);
      }
    });

    if (currentInput) audioInputSelect.value = currentInput;
    if (currentOutput) audioOutputSelect.value = currentOutput;
    
    devicesPopulated = true;
  } catch (e) {
    console.error('Error enumerating devices:', e);
  }
}

settingsBtn.addEventListener('click', async () => {
  if (settingsPanel.classList.contains('active')) {
    settingsPanel.classList.remove('active');
  } else {
    if (!devicesPopulated) await populateAudioDevices();
    settingsPanel.classList.add('active');
  }
});

audioInputSelect.addEventListener('change', () => {
  if (isCapturing) return; // Don't restart during screen capture
  startRecording();
});

audioOutputSelect.addEventListener('change', async () => {
  if (window.playbackAudio && typeof window.playbackAudio.setSinkId === 'function') {
    try {
      await window.playbackAudio.setSinkId(audioOutputSelect.value);
    } catch (e) {
      console.error('Error setting sink ID:', e);
    }
  }
});

audioVolumeSlider.addEventListener('input', () => {
  if (window.playbackAudio) {
    window.playbackAudio.volume = parseFloat(audioVolumeSlider.value);
  }
});

document.body.addEventListener('click', async () => {
  if (audioContext && audioContext.state === 'suspended') {
    await audioContext.resume();
  }
}, { once: true });

// ─── Click-through + window drag ─────────────────────────────────────
// Small overlay window approach: setIgnoreMouseEvents toggles click-through,
// and dragging moves the window itself via IPC.
const chatContainer = document.getElementById('chat-container');
const header = document.querySelector('.header');
let isOverWidget = false;
let isDragging = false;
let dragStartScreenX = 0;
let dragStartScreenY = 0;
let windowStartX = 0;
let windowStartY = 0;

// Header mousedown → start drag (get window position, record cursor)
header.addEventListener('mousedown', async (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  // Get the current window position before starting drag
  const pos = await window.electronAPI.getWindowPosition();
  windowStartX = pos[0];
  windowStartY = pos[1];
  dragStartScreenX = e.screenX;
  dragStartScreenY = e.screenY;
  isDragging = true;
});

document.addEventListener('mousemove', (e) => {
  if (isDragging) {
    // Use screenX/screenY for absolute coords — works across window edges
    const dx = e.screenX - dragStartScreenX;
    const dy = e.screenY - dragStartScreenY;
    window.electronAPI.moveWindow(windowStartX + dx, windowStartY + dy);
    return; // Skip click-through toggle during drag
  }

  // Toggle click-through based on whether cursor is over the widget
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const overWidget = el && (el === chatContainer || chatContainer.contains(el));
  if (overWidget && !isOverWidget) {
    isOverWidget = true;
    window.electronAPI.setIgnoreMouseEvents(false);
  } else if (!overWidget && isOverWidget) {
    isOverWidget = false;
    window.electronAPI.setIgnoreMouseEvents(true, { forward: true });
  }
});

document.addEventListener('mouseup', () => {
  if (isDragging) {
    isDragging = false;
  }
});

// ─── Initialize ──────────────────────────────────────────────────────
initSTT();
