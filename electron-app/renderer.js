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
const minimizeBtn = document.getElementById('minimize-btn');
const closeBtn = document.getElementById('close-btn');
const settingsPanel = document.getElementById('settings-panel');
const audioInputSelect = document.getElementById('audio-input');
const audioOutputSelect = document.getElementById('audio-output');
const audioVolumeSlider = document.getElementById('audio-volume');
const transparencySlider = document.getElementById('transparency-slider');
const transparencyValue = document.getElementById('transparency-value');
const transparencyError = document.getElementById('transparency-error');
const audioInputError = document.getElementById('audio-input-error');
const audioLevelBar = document.getElementById('audio-level-bar');
const minimizeShortcutInput = document.getElementById('minimize-shortcut');
const shortcutError = document.getElementById('shortcut-error');
const pauseShortcutInput = document.getElementById('pause-shortcut');
const pauseShortcutError = document.getElementById('pause-shortcut-error');
const chooseResumeBtn = document.getElementById('choose-resume-btn');
const removeResumeBtn = document.getElementById('remove-resume-btn');
const resumeStatus = document.getElementById('resume-status');
const refreshQuotaBtn = document.getElementById('refresh-quota-btn');
const quotaStatus = document.getElementById('quota-status');
const openRouterManagementKeyInput = document.getElementById('openrouter-management-key');
const saveOpenRouterKeyBtn = document.getElementById('save-openrouter-key-btn');
const removeOpenRouterKeyBtn = document.getElementById('remove-openrouter-key-btn');
const openRouterKeyStatus = document.getElementById('openrouter-key-status');

// ─── Audio config ────────────────────────────────────────────────────
const END_PAUSE_MS = 800;
const MIN_UTTERANCE_SEC = 0.3;
const MAX_UTTERANCE_SEC = 30;
const SPEECH_PEAK = 0.006;
const SILENCE_PEAK = 0.003;
const LOOPBACK_SPEECH_PEAK = 0.0015;
const LOOPBACK_SILENCE_PEAK = 0.00075;
const AUDIO_INPUT_STORAGE_KEY = 'silentguide-audio-input';
const AUDIO_LOOPBACK_STORAGE_KEY = 'silentguide-audio-loopback';

function isBlackHoleInputSelected() {
  const label = audioInputSelect.selectedOptions[0]?.textContent || '';
  return /blackhole/i.test(label) || localStorage.getItem(AUDIO_LOOPBACK_STORAGE_KEY) === 'true';
}

function saveAudioInputSelection() {
  const selectedInput = audioInputSelect.value;
  const label = audioInputSelect.selectedOptions[0]?.textContent || '';
  if (selectedInput) {
    localStorage.setItem(AUDIO_INPUT_STORAGE_KEY, selectedInput);
  } else {
    localStorage.removeItem(AUDIO_INPUT_STORAGE_KEY);
  }
  if (/blackhole/i.test(label)) {
    localStorage.setItem(AUDIO_LOOPBACK_STORAGE_KEY, 'true');
  } else {
    localStorage.removeItem(AUDIO_LOOPBACK_STORAGE_KEY);
  }
}

function peakAbs(samples) {
  let m = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > m) m = a;
  }
  return m;
}

function mixAudioToMono(inputBuffer) {
  const channelCount = inputBuffer.numberOfChannels;
  const samples = new Float32Array(inputBuffer.length);
  for (let channel = 0; channel < channelCount; channel++) {
    const channelData = inputBuffer.getChannelData(channel);
    for (let i = 0; i < channelData.length; i++) {
      samples[i] += channelData[i] / channelCount;
    }
  }
  return samples;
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

async function resampleTo16k(float32, sourceSampleRate) {
  if (sourceSampleRate === 16000) return Float32Array.from(float32);

  const offlineCtx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(
    1,
    Math.ceil(float32.length * 16000 / sourceSampleRate),
    16000
  );

  const buffer = offlineCtx.createBuffer(1, float32.length, sourceSampleRate);
  buffer.copyToChannel(float32, 0);

  const source = offlineCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(offlineCtx.destination);
  source.start(0);

  const renderedBuffer = await offlineCtx.startRendering();
  return renderedBuffer.getChannelData(0);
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
let listeningPaused = true;
const pauseBtn = document.getElementById('pause-btn');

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
  if (listeningPaused) return;
  const sampleRate = audioContext.sampleRate;
  const sec = merged.length / sampleRate;
  console.log(`[STT] Utterance ${sec.toFixed(2)}s @ ${sampleRate} Hz`);
  if (peakAbs(merged) < 0.0004) return;

  let data16k = await resampleTo16k(merged, sampleRate);

  // Remove DC offset (digital hum) which can corrupt Whisper
  let sum = 0;
  for (let i = 0; i < data16k.length; i++) {
    sum += data16k[i];
  }
  const mean = sum / data16k.length;
  for (let i = 0; i < data16k.length; i++) {
    data16k[i] -= mean;
  }

  // Auto-gain normalization: amplify quiet audio so Whisper can hear it
  let maxAmp = 0;
  for (let i = 0; i < data16k.length; i++) {
    const abs = Math.abs(data16k[i]);
    if (abs > maxAmp) maxAmp = abs;
  }
  if (maxAmp > 0 && maxAmp < 0.9) {
    const multiplier = Math.min(0.9 / maxAmp, 50.0); // Amplify up to 50x safely
    for (let i = 0; i < data16k.length; i++) {
      data16k[i] *= multiplier;
    }
  }

  try {
    const result = await transcriber(data16k, { language: 'english', task: 'transcribe' });
    const text = (result && result.text && result.text.trim()) ? result.text.trim() : '';
    console.log('[STT] Text:', text || '(empty)');
    if (!text || listeningPaused) return;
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
    await populateAudioDevices();
    if (listeningPaused) {
      setPausedStatus(
        audioInputSelect.value
          ? 'Ready — press Resume to listen'
          : 'Choose an audio input in Settings',
      );
    } else {
      setStatus('listening', 'Listening…', 'AUDIO', 'audio');
      await startRecording();
    }
  } catch (e) {
    console.error('STT Init Error:', e);
    setStatus('error', 'STT Error — see console', null);
  }
}

async function startRecording() {
  if (listeningPaused) return;
  const selectedInput = audioInputSelect.value;
  const isLoopbackInput = isBlackHoleInputSelected();
  if (!selectedInput) {
    setPausedStatus('Select an audio input in Settings');
    return;
  }

  try {
    if (mediaStream) {
      const previousStream = mediaStream;
      mediaStream = null;
      previousStream.getTracks().forEach(t => t.stop());
    }

    const constraints = {
      audio: {
        echoCancellation: false,
        noiseSuppression: !isLoopbackInput,
        autoGainControl: !isLoopbackInput,
      },
    };

    if (selectedInput && selectedInput !== 'default') {
      constraints.audio.deviceId = { exact: selectedInput };
    }

    mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
    const audioTrack = mediaStream.getAudioTracks()[0];
    if (!audioTrack) throw new Error('The selected input returned no audio track.');
    const trackSettings = audioTrack.getSettings();
    const inputChannelCount = Math.min(2, Math.max(1, trackSettings.channelCount || 1));
    const speechPeak = isLoopbackInput ? LOOPBACK_SPEECH_PEAK : SPEECH_PEAK;
    const silencePeak = isLoopbackInput ? LOOPBACK_SILENCE_PEAK : SILENCE_PEAK;
    const capturedStream = mediaStream;
    console.info(
      `[Audio] Capturing ${audioInputSelect.selectedOptions[0]?.textContent || 'selected input'} ` +
      `(${inputChannelCount} channel${inputChannelCount === 1 ? '' : 's'}${trackSettings.sampleRate ? `, ${trackSettings.sampleRate} Hz` : ''})`,
    );
    if (audioInputError) audioInputError.textContent = '';
    audioTrack.addEventListener('ended', () => {
      if (mediaStream !== capturedStream || listeningPaused) return;
      stopAudioCapture();
      listeningPaused = true;
      const message = 'Audio input stopped unexpectedly. Check the selected device and macOS audio routing.';
      if (audioInputError) audioInputError.textContent = message;
      setAudioInputErrorStatus();
    }, { once: true });

    if (isLoopbackInput) {
      if (window.playbackAudio) {
        window.playbackAudio.pause();
        window.playbackAudio.srcObject = null;
      }
    } else {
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
    }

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
    scriptProcessor = audioContext.createScriptProcessor(bufferSize, inputChannelCount, 1);
    
    // Mute the AudioContext path to prevent loud double-audio,
    // but use a microscopic non-zero value to prevent Chromium from optimizing away the audio processing
    const mute = audioContext.createGain();
    mute.gain.value = 0.0001;
    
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
      const copy = mixAudioToMono(e.inputBuffer);
      const peak = peakAbs(copy);

      if (audioLevelBar) {
        let pct = Math.min(100, (peak / 0.1) * 100);
        audioLevelBar.style.width = pct + '%';
        if (peak >= speechPeak) {
          audioLevelBar.style.background = '#22c55e';
        } else {
          audioLevelBar.style.background = '#71717a';
        }
      }

      if (!speechActive) {
        if (peak >= speechPeak) { speechActive = true; silenceMs = 0; utteranceChunks = [copy]; }
        return;
      }
      utteranceChunks.push(copy);
      if (peak >= silencePeak) { silenceMs = 0; } else { silenceMs += blockMs; }

      const totalSec = utteranceChunks.reduce((a, c) => a + c.length, 0) / sampleRate;
      if ((silenceMs >= END_PAUSE_MS && totalSec >= MIN_UTTERANCE_SEC) || totalSec >= MAX_UTTERANCE_SEC) {
        const merged = mergeChunks(utteranceChunks);
        speechActive = false; silenceMs = 0; utteranceChunks = [];
        utteranceQueue.push(merged);
        drainUtteranceQueue();
      }
    };

    setStatus(
      'listening',
      isLoopbackInput ? 'Listening to system audio…' : 'Listening to microphone…',
      'AUDIO',
      'audio',
    );
  } catch (e) {
    console.error(isLoopbackInput ? 'BlackHole Audio Error:' : 'Mic Error:', e);
    stopAudioCapture();
    listeningPaused = true;
    const errorMessage = e instanceof Error ? e.message : String(e);
    if (audioInputError) audioInputError.textContent = errorMessage;
    setAudioInputErrorStatus();
  }
}

function stopAudioCapture() {
  const processor = scriptProcessor || window.currentScriptProcessor;
  if (processor) {
    processor.onaudioprocess = null;
    processor.disconnect();
  }
  if (window.currentSource) window.currentSource.disconnect();
  if (window.currentMute) window.currentMute.disconnect();
  if (mediaStream) mediaStream.getTracks().forEach(track => track.stop());
  if (window.playbackAudio) {
    window.playbackAudio.pause();
    window.playbackAudio.srcObject = null;
  }
  mediaStream = null;
  scriptProcessor = null;
  window.currentSource = null;
  window.currentScriptProcessor = null;
  window.currentMute = null;
  if (audioLevelBar) audioLevelBar.style.width = '0%';
}

function setAudioInputErrorStatus() {
  setStatus('error', 'Audio input failed — check Settings', null);
  if (pauseBtn) {
    pauseBtn.classList.add('paused');
    pauseBtn.textContent = '▶ Resume';
    pauseBtn.title = 'Retry listening';
  }
}

function setPausedStatus(message = 'Listening paused') {
  setStatus('', message, 'PAUSED', 'audio');
  if (pauseBtn) {
    pauseBtn.classList.add('paused');
    pauseBtn.textContent = '▶ Resume';
    pauseBtn.title = 'Resume listening';
  }
  if (audioLevelBar) audioLevelBar.style.width = '0%';
}

function setListeningStatus() {
  setStatus('listening', 'Listening…', 'AUDIO', 'audio');
  if (pauseBtn) {
    pauseBtn.classList.remove('paused');
    pauseBtn.textContent = 'Ⅱ Pause';
    pauseBtn.title = 'Pause listening';
  }
}

async function pauseListening() {
  listeningPaused = true;
  utteranceQueue.length = 0;
  stopAudioCapture();
  setPausedStatus();
}

async function resumeListening() {
  if (!audioInputSelect.value) {
    setPausedStatus('Select an audio input in Settings');
    return;
  }
  saveAudioInputSelection();
  listeningPaused = false;
  setListeningStatus();
  await startRecording();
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
    if (listeningPaused) {
      setPausedStatus();
    } else {
      setListeningStatus();
    }
  }
}

// ─── Event Listeners ─────────────────────────────────────────────────
startBtn.addEventListener('click', () => startCapture());

clearBtn.addEventListener('click', () => {
  conversationHistory = [];
  messagesContainer.innerHTML =
    '<p class="message system-msg">Session cleared. Press <b style="display:inline;text-transform:none;font-size:inherit;margin:0;">Capture & Solve</b> to start.</p>';
});

minimizeBtn.addEventListener('click', () => {
  window.electronAPI.togglePanel();
});

closeBtn.addEventListener('click', async () => {
  try {
    await window.electronAPI.quitApp();
  } catch (error) {
    console.error('[App] Could not quit:', error);
    resumeStatus.textContent = `Could not quit SilentGuide: ${error.message}`;
  }
});

function showResumeInfo(info) {
  if (info.fileName) {
    resumeStatus.textContent = `Loaded: ${info.fileName} (${info.characters.toLocaleString()} characters)`;
    removeResumeBtn.style.display = 'inline-block';
  } else {
    resumeStatus.textContent = 'No resume added';
    removeResumeBtn.style.display = 'none';
  }
}

async function loadResumeInfo() {
  try {
    showResumeInfo(await window.electronAPI.getResumeInfo());
  } catch (error) {
    console.error('[Settings] Could not load resume:', error);
    resumeStatus.textContent = `Could not load saved resume: ${error.message}`;
  }
}

chooseResumeBtn.addEventListener('click', async () => {
  chooseResumeBtn.disabled = true;
  resumeStatus.textContent = 'Reading resume…';
  try {
    const result = await window.electronAPI.selectResume();
    if (!result.canceled) {
      showResumeInfo({ fileName: result.fileName, characters: result.characters });
    } else {
      await loadResumeInfo();
    }
  } catch (error) {
    console.error('[Settings] Could not add resume:', error);
    resumeStatus.textContent = `Could not add resume: ${error.message}`;
  } finally {
    chooseResumeBtn.disabled = false;
  }
});

removeResumeBtn.addEventListener('click', async () => {
  try {
    await window.electronAPI.removeResume();
    showResumeInfo({ fileName: null, characters: 0 });
  } catch (error) {
    console.error('[Settings] Could not remove resume:', error);
    resumeStatus.textContent = `Could not remove resume: ${error.message}`;
  }
});

function formatCredits(credits) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 4,
  }).format(credits);
}

function renderProviderQuotas(quotas) {
  quotaStatus.replaceChildren();
  if (!quotas.length) {
    quotaStatus.textContent = 'No AI providers are configured.';
    return;
  }

  quotas.forEach((quota) => {
    const providerName = {
      openrouter: 'OpenRouter',
      opencode: 'OpenCode',
      gemini: 'Gemini',
      openai: 'OpenAI',
    }[quota.provider] || quota.provider;
    const useLabel = quota.uses.join(', ');
    const row = document.createElement('div');
    row.className = 'quota-entry';

    if (quota.status === 'available') {
      const scope = quota.scope === 'account'
        ? 'shared account credits'
        : 'shared API-key limit';
      const total = Math.max(0, quota.totalCredits);
      const remaining = Math.min(total, Math.max(0, quota.remainingCredits));
      const used = Math.max(0, total - remaining);
      const remainingPercent = total > 0 ? (remaining / total) * 100 : 0;
      const ring = document.createElement('div');
      ring.className = 'quota-ring';
      ring.style.setProperty('--remaining', `${remainingPercent}%`);
      ring.title = `${Math.round(remainingPercent)}% remaining`;
      const ringValue = document.createElement('span');
      ringValue.className = 'quota-ring-value';
      ringValue.textContent = `${Math.round(remainingPercent)}%`;
      ring.appendChild(ringValue);

      const copy = document.createElement('div');
      copy.className = 'quota-copy';
      const title = document.createElement('div');
      title.className = 'quota-model';
      title.textContent = `${providerName} · ${quota.model} (${useLabel})`;
      const detail = document.createElement('div');
      detail.textContent = `${formatCredits(remaining)} remaining · ${formatCredits(used)} used · ${formatCredits(total)} total (${scope}).`;
      copy.append(title, detail);
      row.append(ring, copy);
    } else {
      row.textContent = `${providerName} · ${quota.model} (${useLabel}): ${quota.message}`;
      if (quota.status === 'error') row.classList.add('quota-error');
    }
    quotaStatus.appendChild(row);
  });
}

let hasSavedOpenRouterManagementKey = false;

function updateOpenRouterKeyStatus(status, message) {
  if (message) {
    openRouterKeyStatus.textContent = message;
  } else if (status.source === 'settings') {
    openRouterKeyStatus.textContent = 'Management key is encrypted on this device.';
  } else if (status.source === 'environment') {
    openRouterKeyStatus.textContent = 'Management key is loaded from electron-app/.env.';
  } else {
    openRouterKeyStatus.textContent = 'No Management key set. A key spending limit may still be shown.';
  }
  hasSavedOpenRouterManagementKey = status.source === 'settings';
  removeOpenRouterKeyBtn.disabled = !hasSavedOpenRouterManagementKey;
}

async function loadOpenRouterKeyStatus() {
  try {
    updateOpenRouterKeyStatus(await window.electronAPI.getOpenRouterManagementKeyStatus());
  } catch (error) {
    console.error('[Settings] Could not load OpenRouter key status:', error);
    openRouterKeyStatus.textContent = `Could not load key status: ${error.message}`;
    removeOpenRouterKeyBtn.disabled = false;
  }
}

saveOpenRouterKeyBtn.addEventListener('click', async () => {
  saveOpenRouterKeyBtn.disabled = true;
  openRouterKeyStatus.textContent = 'Saving Management key securely…';
  try {
    const status = await window.electronAPI.saveOpenRouterManagementKey(openRouterManagementKeyInput.value);
    openRouterManagementKeyInput.value = '';
    updateOpenRouterKeyStatus(status, 'Management key saved encrypted on this device.');
    await refreshProviderQuotas();
  } catch (error) {
    console.error('[Settings] Could not save OpenRouter Management key:', error);
    openRouterKeyStatus.textContent = `Could not save Management key: ${error.message}`;
  } finally {
    saveOpenRouterKeyBtn.disabled = false;
  }
});

removeOpenRouterKeyBtn.addEventListener('click', async () => {
  removeOpenRouterKeyBtn.disabled = true;
  try {
    const status = await window.electronAPI.removeOpenRouterManagementKey();
    openRouterManagementKeyInput.value = '';
    updateOpenRouterKeyStatus(
      status,
      status.source === 'environment'
        ? 'Saved key removed; the electron-app/.env key remains active.'
        : undefined,
    );
    await refreshProviderQuotas();
  } catch (error) {
    console.error('[Settings] Could not remove OpenRouter Management key:', error);
    openRouterKeyStatus.textContent = `Could not remove Management key: ${error.message}`;
  } finally {
    removeOpenRouterKeyBtn.disabled = !hasSavedOpenRouterManagementKey;
  }
});

async function refreshProviderQuotas() {
  refreshQuotaBtn.disabled = true;
  refreshQuotaBtn.textContent = 'Checking…';
  quotaStatus.textContent = 'Checking configured provider quota…';
  try {
    renderProviderQuotas(await window.electronAPI.getProviderQuotas());
  } catch (error) {
    console.error('[Settings] Could not load provider quota:', error);
    quotaStatus.textContent = `Could not load provider quota: ${error.message}`;
  } finally {
    refreshQuotaBtn.disabled = false;
    refreshQuotaBtn.textContent = 'Refresh';
  }
}

refreshQuotaBtn.addEventListener('click', refreshProviderQuotas);
void loadOpenRouterKeyStatus();

function toggleListening() {
  if (listeningPaused) {
    void resumeListening();
  } else {
    void pauseListening();
  }
}

pauseBtn.addEventListener('click', toggleListening);
window.electronAPI.onToggleListening(toggleListening);

function formatShortcut(shortcut) {
  return shortcut
    .replace(/CommandOrControl/g, navigator.platform.toLowerCase().includes('mac') ? '⌘' : 'Ctrl')
    .replace(/Command/g, '⌘')
    .replace(/Control/g, 'Ctrl')
    .replace(/Shift/g, 'Shift')
    .replace(/Alt/g, 'Alt')
    .replace(/\+/g, ' + ');
}

async function loadShortcut(input, getShortcut) {
  try {
    input.value = formatShortcut(await getShortcut());
  } catch (error) {
    console.error('[Settings] Could not load shortcut:', error);
  }
}

function acceleratorKeyFromEvent(event) {
  if (/^(Shift|Control|Alt|Meta|CapsLock|NumLock|ScrollLock)$/.test(event.key)) return null;
  const key = event.key;
  if (/^[a-zA-Z0-9]$/.test(key)) return key.toUpperCase();
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) return key;
  const specialKeys = {
    ' ': 'Space',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Backspace: 'Backspace',
    Delete: 'Delete',
    Enter: 'Enter',
    Escape: 'Escape',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
  };
  return specialKeys[key] || null;
}

function bindShortcutCapture(input, errorElement, saveShortcut) {
  input.addEventListener('keydown', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;

    if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
      errorElement.textContent = 'Use at least one modifier key.';
      return;
    }

    const key = acceleratorKeyFromEvent(event);
    if (!key) {
      errorElement.textContent = 'Press a letter, number, or function key.';
      return;
    }

    const parts = [];
    if (event.metaKey || event.ctrlKey) parts.push('CommandOrControl');
    if (event.altKey) parts.push('Alt');
    if (event.shiftKey) parts.push('Shift');
    parts.push(key);
    errorElement.textContent = '';

    try {
      const result = await saveShortcut(parts.join('+'));
      if (result.success) {
        input.value = formatShortcut(result.shortcut);
      } else {
        errorElement.textContent = result.error || 'Shortcut could not be registered.';
      }
    } catch (error) {
      console.error('[Settings] Could not save shortcut:', error);
      errorElement.textContent = `Could not save shortcut: ${error.message}`;
    }
  });

  input.addEventListener('focus', () => {
    errorElement.textContent = 'Press a new key combination.';
  });
}

bindShortcutCapture(minimizeShortcutInput, shortcutError, (shortcut) =>
  window.electronAPI.setMinimizeShortcut(shortcut));
bindShortcutCapture(pauseShortcutInput, pauseShortcutError, (shortcut) =>
  window.electronAPI.setPauseShortcut(shortcut));

loadShortcut(minimizeShortcutInput, () => window.electronAPI.getMinimizeShortcut());
loadShortcut(pauseShortcutInput, () => window.electronAPI.getPauseShortcut());
loadResumeInfo();

// Listen for Cmd+Shift+S trigger from main process
window.electronAPI.onTriggerCapture(() => {
  startCapture();
});

// ─── Audio Settings UI ───────────────────────────────────────────────
let currentGainNode = null;

async function populateAudioDevices() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();

    const savedInput = localStorage.getItem(AUDIO_INPUT_STORAGE_KEY);
    const currentInput = savedInput || '';
    const currentOutput = audioOutputSelect.value;

    audioInputSelect.innerHTML =
      '<option value="">Choose audio input</option><option value="default">Default microphone</option>';
    audioOutputSelect.innerHTML = '<option value="default">Default</option>';

    devices.forEach(device => {
      if (device.kind === 'audioinput' && device.deviceId !== 'default') {
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.text = device.label || `Audio input ${device.deviceId.slice(0, 5)}...`;
        audioInputSelect.appendChild(option);
      } else if (device.kind === 'audiooutput' && device.deviceId !== 'default') {
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.text = device.label || `Speaker ${device.deviceId.slice(0, 5)}...`;
        audioOutputSelect.appendChild(option);
      }
    });

    const availableInputs = Array.from(audioInputSelect.options);
    if (currentInput && availableInputs.some(option => option.value === currentInput)) {
      audioInputSelect.value = currentInput;
    } else {
      if (savedInput) localStorage.removeItem(AUDIO_INPUT_STORAGE_KEY);
      const loopbackInput = availableInputs.find(option => /blackhole/i.test(option.textContent));
      audioInputSelect.value = loopbackInput?.value || '';
    }
    if (currentOutput) audioOutputSelect.value = currentOutput;

  } catch (e) {
    console.error('Error enumerating devices:', e);
  }
}

settingsBtn.addEventListener('click', async () => {
  if (settingsPanel.classList.contains('active')) {
    settingsPanel.classList.remove('active');
  } else {
    await populateAudioDevices();
    settingsPanel.classList.add('active');
    void loadOpenRouterKeyStatus();
    void refreshProviderQuotas();
  }
});

audioInputSelect.addEventListener('change', () => {
  saveAudioInputSelection();
  if (isCapturing || listeningPaused) return;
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

function updateTransparencyDisplay(percent) {
  transparencySlider.value = String(percent);
  transparencyValue.textContent = `${percent}%`;
  document.documentElement.style.setProperty('--panel-bg-opacity', String(1 - percent / 100));
}

async function loadTransparency() {
  try {
    updateTransparencyDisplay(await window.electronAPI.getTransparency());
  } catch (error) {
    console.error('[Settings] Could not load transparency:', error);
    transparencyError.textContent = `Could not load transparency: ${error.message}`;
  }
}

window.electronAPI.onTransparencyChange(updateTransparencyDisplay);

transparencySlider.addEventListener('input', () => {
  const percent = Number(transparencySlider.value);
  updateTransparencyDisplay(percent);
  transparencyError.textContent = '';
  window.electronAPI.previewTransparency(percent);
});

transparencySlider.addEventListener('change', async () => {
  try {
    updateTransparencyDisplay(await window.electronAPI.setTransparency(Number(transparencySlider.value)));
    transparencyError.textContent = '';
  } catch (error) {
    console.error('[Settings] Could not save transparency:', error);
    transparencyError.textContent = `Could not save transparency: ${error.message}`;
  }
});

loadTransparency();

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
  if (e.target.closest('button')) return;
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
