import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2';
import { isSpeechFrame, mixAudioToMono, peakAbs, rms } from './audio-utils.mjs';

env.allowLocalModels = false;
env.useBrowserCache = true;

// Surface any uncaught error instead of silently dying (which makes the UI
// look frozen: unclickable, models stuck on "Loading…").
window.addEventListener('error', (event) => {
  console.error('[Renderer] Uncaught error:', event.error || event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  console.error('[Renderer] Unhandled rejection:', event.reason);
});

// ─── DOM References ──────────────────────────────────────────────────
const messagesContainer = document.getElementById('messages');
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const statusBadge = document.getElementById('status-badge');
const startBtn = document.getElementById('start-btn');
const clearBtn = document.getElementById('clear-btn');
const followupForm = document.getElementById('followup-form');
const followupInput = document.getElementById('followup-input');
const followupSendBtn = document.getElementById('followup-send');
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
const systemVolumeSlider = document.getElementById('system-volume-slider');
const systemVolumeValue = document.getElementById('system-volume-value');
const systemVolumeError = document.getElementById('system-volume-error');
const transparencySlider = document.getElementById('transparency-slider');
const transparencyValue = document.getElementById('transparency-value');
const transparencyError = document.getElementById('transparency-error');
const audioInputError = document.getElementById('audio-input-error');
const audioLevelBar = document.getElementById('audio-level-bar');
const audioLevelValue = document.getElementById('audio-level-value');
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
const listeningAgentSelect = document.getElementById('listening-agent');
const captureAgentSelect = document.getElementById('capture-agent');
const listeningAgentStatus = document.getElementById('listening-agent-status');
const captureAgentStatus = document.getElementById('capture-agent-status');
const textAgentSelect = document.getElementById('text-agent');
const textAgentStatus = document.getElementById('text-agent-status');
const followupShortcutInput = document.getElementById('followup-shortcut');
const followupShortcutError = document.getElementById('followup-shortcut-error');

async function saveAgentSelection(task, select, status) {
  try {
    const selection = JSON.parse(select.value);
    await window.electronAPI.setAgentSelection(task, selection);
    status.classList.remove('error');
    status.textContent = selection.provider === 'auto'
      ? 'Using the recommended fallback order.'
      : `Primary: ${select.selectedOptions[0]?.textContent}. Configured providers remain available as fallbacks.`;
  } catch (error) {
    console.error(`[Settings] Could not save ${task} AI model:`, error);
    status.classList.add('error');
    status.textContent = `Could not save selection: ${error.message}`;
  }
}

async function loadAgentOptions() {
  try {
    const config = await window.electronAPI.getAgentOptions();
    const populate = (select, options, selected) => {
      select.replaceChildren(...options.map((option) => {
        const element = document.createElement('option');
        element.value = JSON.stringify({ provider: option.provider, model: option.model });
        element.textContent = option.label;
        return element;
      }));
      const selectedValue = JSON.stringify(selected);
      select.value = [...select.options].some((option) => option.value === selectedValue)
        ? selectedValue
        : JSON.stringify({ provider: 'auto', model: 'auto' });
    };

    populate(listeningAgentSelect, config.text, config.selectedListeningAgent);
    populate(textAgentSelect, config.text, config.selectedTextAgent);
    populate(captureAgentSelect, config.vision, config.selectedVisionAgent);
    listeningAgentSelect.addEventListener('change', () => {
      saveAgentSelection('listening', listeningAgentSelect, listeningAgentStatus);
    });
    textAgentSelect.addEventListener('change', () => {
      saveAgentSelection('text', textAgentSelect, textAgentStatus);
    });
    captureAgentSelect.addEventListener('change', () => {
      saveAgentSelection('vision', captureAgentSelect, captureAgentStatus);
    });
  } catch (error) {
    console.error('[Settings] Could not load AI model choices:', error);
    listeningAgentSelect.replaceChildren(new Option('Could not load models', ''));
    captureAgentSelect.replaceChildren(new Option('Could not load models', ''));
    listeningAgentStatus.textContent = `Could not load model choices: ${error.message}`;
    captureAgentStatus.textContent = `Could not load model choices: ${error.message}`;
    listeningAgentStatus.classList.add('error');
    captureAgentStatus.classList.add('error');
  }
}

// ─── Audio config ────────────────────────────────────────────────────
const END_PAUSE_MS = 750;
const MIN_UTTERANCE_SEC = 0.6;
const MIN_ACTIVE_SPEECH_MS = 250;
const MAX_UTTERANCE_SEC = 12;
const SPEECH_PEAK = 0.006;
const SILENCE_PEAK = 0.003;
const SPEECH_RMS = 0.0015;
const SILENCE_RMS = 0.00075;
const LOOPBACK_SPEECH_PEAK = 0.0015;
const LOOPBACK_SILENCE_PEAK = 0.00075;
const LOOPBACK_SPEECH_RMS = 0.0005;
const LOOPBACK_SILENCE_RMS = 0.00025;
const AUDIO_INPUT_STORAGE_KEY = 'silentguide-audio-input';

function isBlackHoleInputSelected() {
  const label = audioInputSelect.selectedOptions[0]?.textContent || '';
  return /blackhole/i.test(label);
}

function saveAudioInputSelection() {
  const selectedInput = audioInputSelect.value;
  if (selectedInput) {
    localStorage.setItem(AUDIO_INPUT_STORAGE_KEY, selectedInput);
  } else {
    localStorage.removeItem(AUDIO_INPUT_STORAGE_KEY);
  }
}

async function getMicrophoneAccessStatus() {
  try {
    return await window.electronAPI.getMicrophoneAccessStatus();
  } catch (error) {
    console.error('[Audio] Could not read microphone access status:', error);
    return 'unavailable';
  }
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
  // After adding a message, show its START (not the bottom) so answers are read
  // from the beginning. The user scrolls down naturally as they read.
  try {
    p.scrollIntoView({ block: 'start', behavior: 'smooth' });
  } catch (_) {
    messagesContainer.parentElement.scrollTop = Math.max(0, p.offsetTop - 12);
  }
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
let audioSignalTimeout;
let listeningPaused = true;
const pauseBtn = document.getElementById('pause-btn');

async function loadTranscriber() {
  try {
    return await pipeline('automatic-speech-recognition', 'Xenova/whisper-base.en', { device: 'webgpu' });
  } catch (webgpuError) {
    console.warn('[STT] Whisper base WebGPU init failed, using WASM:', webgpuError.message);
    try {
      return await pipeline('automatic-speech-recognition', 'Xenova/whisper-base.en', { device: 'wasm' });
    } catch (wasmError) {
      console.error('[STT] Whisper base WASM init failed, falling back to tiny:', wasmError.message);
      return pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en', { device: 'wasm' });
    }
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
  const utterancePeak = peakAbs(merged);
  const utteranceRms = rms(merged);
  const rmsDbfs = utteranceRms > 0 ? (20 * Math.log10(utteranceRms)).toFixed(1) : '-inf';
  console.log(
    `[STT] Utterance ${sec.toFixed(2)}s @ ${sampleRate} Hz, ` +
    `peak ${utterancePeak.toFixed(5)}, RMS ${rmsDbfs} dBFS`,
  );
  if (utterancePeak < 0.0001) return;
  setStatus('analyzing', 'Transcribing captured audio…', 'STT', 'audio');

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

  try {
    const options = { language: 'english', task: 'transcribe' };
    const result = await transcriber(data16k, options);
    const text = (result && result.text && result.text.trim()) ? result.text.trim() : '';
    console.log('[STT] Text:', text || '(empty)');
    if (listeningPaused) return;
    if (!text) {
      setStatus(
        'listening',
        `No speech recognized (peak ${utterancePeak > 0 ? (20 * Math.log10(utterancePeak)).toFixed(1) : '-inf'} / RMS ${rmsDbfs} dBFS)`,
        'STT',
        'audio',
      );
      return;
    }
    addMessage(text, 'user');
    void generateTextResponse(text, 'listening');
  } catch (e) {
    console.error('[STT] Error:', e);
    if (!listeningPaused) {
      setStatus('error', 'Transcription failed — check console', 'STT', 'audio');
    }
  }
}

async function initSTT() {
  setStatus('', 'Loading Whisper model…', null);
  try {
    await populateAudioDevices();
    transcriber = await loadTranscriber();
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
  if (audioSignalTimeout) {
    clearTimeout(audioSignalTimeout);
    audioSignalTimeout = null;
  }
  const selectedInput = audioInputSelect.value;
  const selectedInputLabel = audioInputSelect.selectedOptions[0]?.textContent || 'Unknown input';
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
        channelCount: { ideal: isLoopbackInput ? 2 : 1 },
      },
    };

    if (selectedInput && selectedInput !== 'default') {
      constraints.audio.deviceId = { exact: selectedInput };
    }

    mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
    const audioTrack = mediaStream.getAudioTracks()[0];
    if (!audioTrack) throw new Error('The selected input returned no audio track.');
    const trackSettings = audioTrack.getSettings();
    const inputChannelCount = Math.min(
      2,
      Math.max(1, trackSettings.channelCount || (isLoopbackInput ? 2 : 1)),
    );
    const speechPeak = isLoopbackInput ? LOOPBACK_SPEECH_PEAK : SPEECH_PEAK;
    const silencePeak = isLoopbackInput ? LOOPBACK_SILENCE_PEAK : SILENCE_PEAK;
    const speechRms = isLoopbackInput ? LOOPBACK_SPEECH_RMS : SPEECH_RMS;
    const silenceRms = isLoopbackInput ? LOOPBACK_SILENCE_RMS : SILENCE_RMS;
    const capturedStream = mediaStream;
    let maxPeak = 0;
    console.info(
      `[Audio] Capturing ${selectedInputLabel} ` +
      `(${inputChannelCount} channel${inputChannelCount === 1 ? '' : 's'}${trackSettings.sampleRate ? `, ${trackSettings.sampleRate} Hz` : ''})`,
    );
    if (audioInputError) audioInputError.textContent = '';
    statusText.title = '';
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
    const bufferSize = 2048;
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
    let utteranceSampleCount = 0;
    let activeSpeechMs = 0;
    let processedAudioFrames = 0;
    let noSignalMessage = '';

    scriptProcessor.onaudioprocess = (e) => {
      processedAudioFrames++;
      const copy = mixAudioToMono(e.inputBuffer);
      const peak = peakAbs(copy);
      maxPeak = Math.max(maxPeak, peak);
      const frameRms = rms(copy);
      const speechFrame = isSpeechFrame(peak, frameRms, speechPeak, speechRms);
      const silenceFrame = peak < silencePeak && frameRms < silenceRms;

      if (peak > 0.00001) {
        if (audioSignalTimeout) {
          clearTimeout(audioSignalTimeout);
          audioSignalTimeout = null;
        }
        if (noSignalMessage && statusText.textContent === noSignalMessage) {
          setStatus(
            'listening',
            isLoopbackInput ? 'Listening to system audio…' : 'Listening to microphone…',
            'AUDIO',
            'audio',
          );
          if (audioInputError) audioInputError.textContent = '';
        }
        noSignalMessage = '';
        statusText.title = '';
      }

      if (audioLevelBar) {
        const meterReference = isLoopbackInput ? 0.02 : 0.1;
        const pct = Math.min(100, (peak / meterReference) * 100);
        audioLevelBar.style.width = pct + '%';
        if (peak >= speechPeak) {
          audioLevelBar.style.background = '#22c55e';
        } else {
          audioLevelBar.style.background = '#71717a';
        }
      }
      if (audioLevelValue) {
        const dbfs = peak > 0 ? 20 * Math.log10(peak) : Number.NEGATIVE_INFINITY;
        audioLevelValue.textContent = Number.isFinite(dbfs) ? `${dbfs.toFixed(1)} dBFS` : '-inf dBFS';
      }

      if (!speechActive) {
        if (speechFrame) {
          speechActive = true;
          silenceMs = 0;
          utteranceChunks = [copy];
          utteranceSampleCount = copy.length;
          activeSpeechMs = blockMs;
        }
        return;
      }
      utteranceChunks.push(copy);
      utteranceSampleCount += copy.length;
      if (speechFrame) activeSpeechMs += blockMs;
      if (!silenceFrame) { silenceMs = 0; } else { silenceMs += blockMs; }

      const totalSec = utteranceSampleCount / sampleRate;
      if ((silenceMs >= END_PAUSE_MS && totalSec >= MIN_UTTERANCE_SEC) || totalSec >= MAX_UTTERANCE_SEC) {
        const merged = mergeChunks(utteranceChunks);
        if (activeSpeechMs >= MIN_ACTIVE_SPEECH_MS) {
          utteranceQueue.push(merged);
          drainUtteranceQueue();
        }
        speechActive = false;
        silenceMs = 0;
        utteranceChunks = [];
        utteranceSampleCount = 0;
        activeSpeechMs = 0;
      }
    };

    audioSignalTimeout = setTimeout(async () => {
      if (mediaStream !== capturedStream || listeningPaused) return;
      const permissionStatus = await getMicrophoneAccessStatus();
      if (mediaStream !== capturedStream || listeningPaused) return;
      if (maxPeak > 0.00001) {
        audioSignalTimeout = null;
        return;
      }
      const peakDbfs = maxPeak > 0 ? `${(20 * Math.log10(maxPeak)).toFixed(1)} dBFS` : '-inf dBFS';
      const trackState = `${audioTrack.readyState}${audioTrack.muted ? ', muted' : ', unmuted'}`;
      const channelCount = trackSettings.channelCount || inputChannelCount;
      const sampleRate = trackSettings.sampleRate || audioContext.sampleRate;
      const deviceMatch = selectedInput === 'default' || !trackSettings.deviceId
        ? ''
        : `; selected device ID match: ${trackSettings.deviceId === selectedInput ? 'yes' : 'no'}`;
      const diagnostic =
        `Selected: ${selectedInputLabel}; opened: ${audioTrack.label || 'unknown'}; ` +
        `track: ${trackState}, ${channelCount}ch at ${sampleRate} Hz; ` +
        `frames: ${processedAudioFrames}; peak: ${peakDbfs}; ` +
        `macOS microphone access: ${permissionStatus}${deviceMatch}.`;
      if (audioInputError) audioInputError.textContent = diagnostic;
      statusText.title = diagnostic;
      noSignalMessage = processedAudioFrames === 0
        ? 'Audio connected, but no processing frames arrived. Retry listening or reselect the input.'
        : isLoopbackInput
          ? `No signal from BlackHole (${peakDbfs}). See Settings for capture diagnostics.`
          : 'No microphone signal. Check the selected input and macOS microphone permission.';
      setStatus('error', noSignalMessage, 'AUDIO', 'audio');
      audioSignalTimeout = null;
    }, 3000);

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
    const permissionStatus = await getMicrophoneAccessStatus();
    if (audioInputError) {
      audioInputError.textContent =
        `${errorMessage} (macOS microphone access: ${permissionStatus})`;
    }
    setAudioInputErrorStatus();
  }
}

function stopAudioCapture() {
  if (audioSignalTimeout) {
    clearTimeout(audioSignalTimeout);
    audioSignalTimeout = null;
  }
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
  if (audioLevelValue) audioLevelValue.textContent = '-- dBFS';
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
  if (audioLevelValue) audioLevelValue.textContent = '-- dBFS';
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
  if (!transcriber) {
    setPausedStatus('Whisper is still loading — try again shortly');
    return;
  }
  saveAudioInputSelection();
  listeningPaused = false;
  setListeningStatus();
  await startRecording();
}

// ─── Conversation history ────────────────────────────────────────────
let conversationHistory = [];
let pendingResponseCount = 0;

function updateResponseStatus() {
  followupSendBtn.disabled = pendingResponseCount > 0 || !followupInput.value.trim();
  if (listeningPaused) return;
  if (pendingResponseCount > 0) {
    setStatus('analyzing', 'Generating answer…', 'AI', 'audio');
    return;
  }
  setStatus(
    'listening',
    isBlackHoleInputSelected() ? 'Listening to system audio…' : 'Listening to microphone…',
    'AUDIO',
    'audio',
  );
}

async function generateTextResponse(text, mode = 'text') {
  const history = conversationHistory.slice(-10);
  const userMessage = { role: 'user', content: text };
  conversationHistory.push(userMessage);
  if (conversationHistory.length > 20) conversationHistory = conversationHistory.slice(-20);
  pendingResponseCount++;
  updateResponseStatus();

  try {
    const response = await window.electronAPI.generateResponse(text, history, mode);
    addMessage(response, 'assistant');
    const userMessageIndex = conversationHistory.indexOf(userMessage);
    if (userMessageIndex !== -1) {
      conversationHistory.splice(userMessageIndex + 1, 0, { role: 'assistant', content: response });
      if (conversationHistory.length > 20) conversationHistory = conversationHistory.slice(-20);
    }
  } catch (error) {
    console.error('LLM Error:', error);
    addMessage('Failed to generate response.', 'assistant');
  } finally {
    pendingResponseCount--;
    updateResponseStatus();
  }
}

followupForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = followupInput.value.trim();
  if (!text || pendingResponseCount > 0) return;

  addMessage(text, 'user');
  followupInput.value = '';
  updateResponseStatus();
  void generateTextResponse(text);
});

followupInput.addEventListener('input', updateResponseStatus);
followupInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    followupForm.requestSubmit();
  }
});

// ─── Screen Capture + Vision (NEW) ───────────────────────────────────
let isCapturing = false;

async function startCapture() {
  if (isCapturing) return;
  isCapturing = true;
  releaseLocalCursorLock();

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
      qwen: 'Alibaba Qwen (Model Studio)',
      cloudflare: 'Cloudflare Workers AI',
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

// Shortcut-capture fields: because the overlay window is non-focusable, DOM
// keydown events never reach these inputs. Keystrokes arrive instead via the
// global capture helper (onTextCaptureInput), which we drive here.
const shortcutCaptureFields = new Map(); // el -> { save, error }

function bindShortcutCapture(input, errorElement, saveShortcut) {
  shortcutCaptureFields.set(input, { save: saveShortcut, error: errorElement });

  // Fallback path for platforms where the window can receive keyboard focus.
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

if (followupShortcutInput && followupShortcutError) {
  bindShortcutCapture(followupShortcutInput, followupShortcutError, (shortcut) =>
    window.electronAPI.setFollowupShortcut(shortcut));
  loadShortcut(followupShortcutInput, () => window.electronAPI.getFollowupShortcut());
}

const scrollShortcutBindings = [
  ['scroll-up-shortcut', 'scroll-up-shortcut-error', 'up'],
  ['scroll-down-shortcut', 'scroll-down-shortcut-error', 'down'],
  ['scroll-left-shortcut', 'scroll-left-shortcut-error', 'left'],
  ['scroll-right-shortcut', 'scroll-right-shortcut-error', 'right'],
];
for (const [inputId, errorId, direction] of scrollShortcutBindings) {
  const input = document.getElementById(inputId);
  const errorElement = document.getElementById(errorId);
  if (!input) continue;
  bindShortcutCapture(input, errorElement, (shortcut) =>
    window.electronAPI.setScrollShortcut(direction, shortcut));
  (async () => {
    try {
      const shortcuts = await window.electronAPI.getScrollShortcuts();
      if (shortcuts && shortcuts[direction]) {
        input.value = formatShortcut(shortcuts[direction]);
      }
    } catch (error) {
      console.error(`[Settings] Could not load scroll shortcut (${direction}):`, error);
    }
  })();
}

const moveShortcutBindings = [
  ['move-up-shortcut', 'move-up-shortcut-error', 'up'],
  ['move-down-shortcut', 'move-down-shortcut-error', 'down'],
  ['move-left-shortcut', 'move-left-shortcut-error', 'left'],
  ['move-right-shortcut', 'move-right-shortcut-error', 'right'],
];
for (const [inputId, errorId, direction] of moveShortcutBindings) {
  const input = document.getElementById(inputId);
  const errorElement = document.getElementById(errorId);
  if (!input) continue;
  bindShortcutCapture(input, errorElement, (shortcut) =>
    window.electronAPI.setMoveShortcut(direction, shortcut));
  (async () => {
    try {
      const shortcuts = await window.electronAPI.getMoveShortcuts();
      if (shortcuts && shortcuts[direction]) {
        input.value = formatShortcut(shortcuts[direction]);
      }
    } catch (error) {
      console.error(`[Settings] Could not load move shortcut (${direction}):`, error);
    }
  })();
}

loadShortcut(minimizeShortcutInput, () => window.electronAPI.getMinimizeShortcut());
loadShortcut(pauseShortcutInput, () => window.electronAPI.getPauseShortcut());
loadResumeInfo();

// Listen for Cmd+Shift+S trigger from main process
window.electronAPI.onTriggerCapture(() => {
  startCapture();
});

// Keyboard scroll commands (no mouse): up/down for conversation, left/right for code blocks.
// Scrolling is smooth and incremental (little by little); mouse-wheel scrolling is untouched.
window.electronAPI.onScrollCommand((direction) => {
  const scroller = document.getElementById('messages-scroll');
  if (!scroller) return;
  if (direction === 'up' || direction === 'down') {
    const amount = Math.max(48, Math.round(scroller.clientHeight * 0.12));
    scroller.scrollBy({ top: direction === 'up' ? -amount : amount, behavior: 'smooth' });
    return;
  }
  // left/right: scroll code blocks horizontally (all visible <pre> blocks shift together).
  const step = 72;
  const delta = direction === 'left' ? -step : step;
  let movedAny = false;
  scroller.querySelectorAll('.message pre').forEach((pre) => {
    if (pre.scrollWidth > pre.clientWidth) {
      pre.scrollBy({ left: delta, behavior: 'smooth' });
      movedAny = true;
    }
  });
  if (!movedAny) {
    scroller.scrollBy({ left: delta, behavior: 'smooth' });
  }
});

// Global-hold scroll ticks (driven by the main process from the native helper).
window.electronAPI.onScrollStep((direction) => {
  scrollHoldTick(direction);
});

// ─── Keyboard hold actions (no mouse) ─────────────────────────────────
// Single press = one step; holding the key = smooth continuous action.
// Note: hold detection uses DOM key events, so the overlay window must have
// keyboard focus (click once into the panel) for holds to engage. Single
// presses also work via global shortcuts.
const MOVE_HOLD_PX = 10;
const SCROLL_HOLD_TICK_MS = 30;
const MOVE_HOLD_TICK_MS = 25;
let moveShortcutsState = {};
let scrollShortcutsState = {};
let moveHoldTimer = null;
let scrollHoldTimer = null;

async function loadShortcutStates() {
  try {
    moveShortcutsState = (await window.electronAPI.getMoveShortcuts()) || {};
  } catch (error) {
    console.error('[Settings] Could not load move shortcuts:', error);
    moveShortcutsState = {};
  }
  try {
    scrollShortcutsState = (await window.electronAPI.getScrollShortcuts()) || {};
  } catch (error) {
    console.error('[Settings] Could not load scroll shortcuts:', error);
    scrollShortcutsState = {};
  }
}

function acceleratorKeyFromEventFor(event) {
  const key = acceleratorKeyFromEvent(event);
  if (!key) return null;
  const parts = [];
  if (event.metaKey || event.ctrlKey) parts.push('CommandOrControl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

function directionForShortcut(event, map) {
  const accel = acceleratorKeyFromEventFor(event);
  if (!accel) return null;
  for (const direction of ['up', 'down', 'left', 'right']) {
    if (map[direction] === accel) return direction;
  }
  return null;
}

function stopHold(kind) {
  if (kind === 'move' && moveHoldTimer) {
    clearInterval(moveHoldTimer);
    moveHoldTimer = null;
  } else if (kind === 'scroll' && scrollHoldTimer) {
    clearInterval(scrollHoldTimer);
    scrollHoldTimer = null;
  }
}

function stopAllHolds() {
  stopHold('move');
  stopHold('scroll');
}

function scrollHoldTick(direction) {
  const scroller = document.getElementById('messages-scroll');
  if (!scroller) return;
  if (direction === 'up' || direction === 'down') {
    const delta = Math.max(28, Math.round(scroller.clientHeight * 0.05));
    scroller.scrollBy({ top: direction === 'up' ? -delta : delta });
    return;
  }
  const delta = 36;
  let movedAny = false;
  scroller.querySelectorAll('.message pre').forEach((pre) => {
    if (pre.scrollWidth > pre.clientWidth) {
      pre.scrollLeft += direction === 'left' ? -delta : delta;
      movedAny = true;
    }
  });
  if (!movedAny) {
    scroller.scrollBy({ left: direction === 'left' ? -delta : delta });
  }
}

document.addEventListener('keydown', (event) => {
  const moveDir = directionForShortcut(event, moveShortcutsState);
  const scrollDir = directionForShortcut(event, scrollShortcutsState);

  if (scrollDir) {
    event.preventDefault();
    if (!scrollHoldTimer) scrollHoldTick(scrollDir);
    stopHold('scroll');
    scrollHoldTimer = setInterval(() => scrollHoldTick(scrollDir), SCROLL_HOLD_TICK_MS);
    return;
  }

  if (moveDir) {
    event.preventDefault();
    const deltas = {
      up: [0, -MOVE_HOLD_PX],
      down: [0, MOVE_HOLD_PX],
      left: [-MOVE_HOLD_PX, 0],
      right: [MOVE_HOLD_PX, 0],
    };
    const [dx, dy] = deltas[moveDir];
    if (!moveHoldTimer) {
      window.electronAPI.moveWindowBy(dx, dy);
    }
    stopHold('move');
    moveHoldTimer = setInterval(() => window.electronAPI.moveWindowBy(dx, dy), MOVE_HOLD_TICK_MS);
  }
});

document.addEventListener('keyup', (event) => {
  if (
    directionForShortcut(event, moveShortcutsState) ||
    directionForShortcut(event, scrollShortcutsState)
  ) {
    stopAllHolds();
  }
});

window.addEventListener('blur', () => {
  stopAllHolds();
  // Don't let transient blur events disarm capture while ask-mode is active.
  if (!askModeActive) setTextCapture(false);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopAllHolds();
    askModeActive = false;
    setTextCapture(false);
  }
});

loadShortcutStates();

// ─── Audio Settings UI ───────────────────────────────────────────────
let currentGainNode = null;

async function populateAudioDevices() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();

    const savedInput = localStorage.getItem(AUDIO_INPUT_STORAGE_KEY);
    const currentInput = savedInput || '';
    const currentOutput = audioOutputSelect.value;
    const defaultInput = devices.find(
      device => device.kind === 'audioinput' && device.deviceId === 'default',
    );
    const defaultInputName = (defaultInput?.label || '')
      .replace(/^Default\s*[-—]\s*/i, '')
      .trim();

    audioInputSelect.innerHTML =
      '<option value="">Choose audio input</option>';
    const defaultInputOption = document.createElement('option');
    defaultInputOption.value = 'default';
    defaultInputOption.textContent =
      defaultInputName && !/^default$/i.test(defaultInputName)
        ? `Default input (${defaultInputName})`
        : 'Default microphone';
    audioInputSelect.appendChild(defaultInputOption);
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

// ─── System volume (macOS; helps when BlackHole Multi-Output Device makes
// ─── the normal volume keys ineffective) ───────────────────────────────
async function loadSystemVolume() {
  if (!systemVolumeSlider) return;
  try {
    const v = await window.electronAPI.getSystemVolume();
    if (v === null) {
      if (systemVolumeError) systemVolumeError.textContent = 'System volume is only available on macOS.';
      systemVolumeSlider.disabled = true;
      return;
    }
    systemVolumeSlider.value = String(v);
    if (systemVolumeValue) systemVolumeValue.textContent = `${v}%`;
  } catch (error) {
    console.error('[Settings] Could not load system volume:', error);
    if (systemVolumeError) systemVolumeError.textContent = `Could not load system volume: ${error.message}`;
  }
}

if (systemVolumeSlider) {
  systemVolumeSlider.addEventListener('input', () => {
    const v = Number(systemVolumeSlider.value);
    if (systemVolumeValue) systemVolumeValue.textContent = `${v}%`;
    window.electronAPI.setSystemVolume(v).catch((error) => {
      console.error('[Settings] Could not set system volume:', error);
    });
  });
  loadSystemVolume();
}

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

// ─── Font size (slider + shortcuts) ───────────────────────────────────
const fontSizeSlider = document.getElementById('font-size-slider');
const fontSizeValue = document.getElementById('font-size-value');
const fontSizeError = document.getElementById('font-size-error');

function applyFontSizeToPage(percent) {
  document.documentElement.style.setProperty('--app-font-scale', String(percent / 100));
}

function updateFontSizeDisplay(percent) {
  if (fontSizeSlider) fontSizeSlider.value = String(percent);
  if (fontSizeValue) fontSizeValue.textContent = `${percent}%`;
  applyFontSizeToPage(percent);
}

async function loadFontSize() {
  try {
    updateFontSizeDisplay(await window.electronAPI.getFontSize());
  } catch (error) {
    console.error('[Settings] Could not load font size:', error);
    if (fontSizeError) fontSizeError.textContent = `Could not load font size: ${error.message}`;
  }
}

window.electronAPI.onFontSizeChange(updateFontSizeDisplay);

if (fontSizeSlider) {
  fontSizeSlider.addEventListener('input', () => {
    const percent = Number(fontSizeSlider.value);
    updateFontSizeDisplay(percent);
    if (fontSizeError) fontSizeError.textContent = '';
    window.electronAPI.previewFontSize(percent);
  });
  fontSizeSlider.addEventListener('change', async () => {
    try {
      updateFontSizeDisplay(await window.electronAPI.setFontSize(Number(fontSizeSlider.value)));
      if (fontSizeError) fontSizeError.textContent = '';
    } catch (error) {
      console.error('[Settings] Could not save font size:', error);
      if (fontSizeError) fontSizeError.textContent = `Could not save font size: ${error.message}`;
    }
  });
}

window.electronAPI.onFontSizeStep((delta) => {
  window.electronAPI.getFontSize().then((current) => {
    const next = Math.min(150, Math.max(70, current + delta));
    updateFontSizeDisplay(next);
    window.electronAPI.setFontSize(next).catch((error) => {
      console.error('[Settings] Could not save font size step:', error);
    });
  }).catch((error) => {
    console.error('[Settings] Could not read font size step:', error);
  });
});

const fontSizeShortcutBindings = [
  ['font-size-inc-shortcut', 'font-size-inc-shortcut-error', 'increase'],
  ['font-size-dec-shortcut', 'font-size-dec-shortcut-error', 'decrease'],
];
for (const [inputId, errorId, direction] of fontSizeShortcutBindings) {
  const input = document.getElementById(inputId);
  const errorElement = document.getElementById(errorId);
  if (!input) continue;
  bindShortcutCapture(input, errorElement, (shortcut) =>
    window.electronAPI.setFontSizeShortcut(direction, shortcut));
  (async () => {
    try {
      const shortcuts = await window.electronAPI.getFontSizeShortcuts();
      if (shortcuts && shortcuts[direction]) {
        input.value = formatShortcut(shortcuts[direction]);
      }
    } catch (error) {
      console.error(`[Settings] Could not load font-size shortcut (${direction}):`, error);
    }
  })();
}

loadFontSize();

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
const cursorLockStatus = document.getElementById('cursor-lock-status');
let isOverWidget = false;
let isDragging = false;
let cursorLockActive = false;
let cursorLockRequestPending = false;
let dragStartScreenX = 0;
let dragStartScreenY = 0;
let windowStartX = 0;
let windowStartY = 0;

function updateCursorLockStatus(status) {
  cursorLockStatus.textContent = status;
  const unavailable = status.startsWith('Cursor control unavailable:');
  cursorLockStatus.classList.toggle('error', unavailable);
  if (unavailable || status.startsWith('Cursor lock released')) {
    cursorLockActive = false;
    cursorLockRequestPending = false;
  }
}

function releaseLocalCursorLock() {
  const shouldUnlock = cursorLockActive || cursorLockRequestPending;
  cursorLockActive = false;
  cursorLockRequestPending = false;
  if (shouldUnlock) {
    window.electronAPI.setCursorLock(false).catch((error) => {
      console.error('[Cursor control] Could not release cursor lock:', error);
    });
  }
}

window.electronAPI.getCursorLockStatus()
  .then(updateCursorLockStatus)
  .catch((error) => console.error('[Cursor control] Could not get helper status:', error));
window.electronAPI.onCursorLockStatus(updateCursorLockStatus);
document.getElementById('cursor-permission-btn').addEventListener('click', async () => {
  try {
    const permissionGranted = await window.electronAPI.requestCursorControl();
    if (!permissionGranted) {
      cursorLockStatus.classList.add('error');
    }
  } catch (error) {
    console.error('[Cursor control] Permission request failed:', error);
    updateCursorLockStatus(`Cursor control unavailable: ${error.message}`);
  }
});

// Panel mousedown → start drag (get window position, record cursor).
// The whole panel is draggable except interactive controls and the scroll area.
chatContainer.addEventListener('mousedown', async (e) => {
  if (e.button !== 0) return;
  if (e.target.closest('button, select, input, textarea, a')) return;
  if (e.target.closest('#messages-scroll, .settings-panel, .status-bar, .action-area, .capture-agent-row, .loading-indicator, #followup-form, .footer')) return;
  releaseLocalCursorLock();
  e.preventDefault();
  // Get the current window position before starting drag
  const pos = await window.electronAPI.getWindowPosition();
  windowStartX = pos[0];
  windowStartY = pos[1];
  dragStartScreenX = e.screenX;
  dragStartScreenY = e.screenY;
  isDragging = true;
});

// The overlay is ALWAYS mouse-interactive. No hover-detection or dynamic
// click-through toggling: that mechanism repeatedly failed on macOS and made
// parts of the UI dead. The window is non-focusable, so clicks never steal
// focus from the background app; only keystrokes are routed via the helper.
// NOTE: setIgnoreMouseEvents is an ipcRenderer.send (returns undefined), so it
// must not be chained with .then/.catch — that would crash this whole script.
try {
  window.electronAPI.setIgnoreMouseEvents(false);
} catch (error) {
  console.error('[Click] Could not set ignore-mouse-events:', error);
}

document.addEventListener('mousemove', (e) => {
  if (!isDragging) return;
  // Use screenX/screenY for absolute coords — works across window edges
  const dx = e.screenX - dragStartScreenX;
  const dy = e.screenY - dragStartScreenY;
  window.electronAPI.moveWindow(windowStartX + dx, windowStartY + dy);
});

document.addEventListener('mouseup', () => {
  if (isDragging) {
    isDragging = false;
  }
});

function isTextEntryTarget(target) {
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  if (!(target instanceof HTMLInputElement)) return false;
  return ['email', 'number', 'password', 'search', 'tel', 'text', 'url'].includes(target.type);
}

let textCaptureArmed = false;
let textTarget = null;
let askModeActive = false;

function setTextCapture(armed) {
  if (textCaptureArmed !== armed) {
    textCaptureArmed = armed;
    window.electronAPI.setTextCapture(armed);
  }
}

window.electronAPI.onTextCaptureDisarmed(() => {
  textCaptureArmed = false;
  textTarget = null;
});

// Global shortcut → focus the follow-up box and arm typing (no mouse needed).
// Pressing it again disarms and returns keyboard access to the background app.
// Global shortcut → focus the follow-up box and arm typing (no mouse needed).
// The MAIN process toggles and sends an explicit active flag each press.
window.electronAPI.onFocusFollowup((active) => {
  if (!active) {
    askModeActive = false;
    setTextCapture(false);
    textTarget = null;
    try {
      document.body.focus({ preventScroll: true });
    } catch (_) { /* ignore */ }
    try {
      followupInput.blur();
    } catch (_) { /* ignore */ }
    // Force the visual blurred state even if DOM focus lingers.
    followupInput.classList.add('input-blurred');
    console.log('[Ask] toggle -> off');
    return;
  }
  askModeActive = true;
  followupInput.classList.remove('input-blurred');
  textTarget = followupInput;
  try {
    followupInput.focus({ preventScroll: true });
  } catch (_) { /* ignore */ }
  try {
    const len = followupInput.value ? followupInput.value.length : 0;
    followupInput.setSelectionRange(len, len);
  } catch (_) { /* ignore */ }
  setTextCapture(true);
  try {
    followupInput.scrollIntoView({ block: 'nearest' });
  } catch (_) { /* ignore */ }
  console.log('[Ask] toggle -> on');
});

function dispatchTextInput(el) {
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

// Handles a captured keystroke aimed at a shortcut-capture field (e.g. the
// "Ask" / "Hide" / "Pause" inputs). Builds an accelerator from modifier flags
// and the pressed key, then saves it through the field's handler.
async function handleShortcutCaptureKey(payload) {
  const field = shortcutCaptureFields.get(textTarget);
  if (!field) return;

  const special = payload.special;

  if (special === 'Escape') {
    setTextCapture(false);
    return;
  }
  if (special === 'Backspace') {
    textTarget.value = '';
    field.error.textContent = '';
    return;
  }

  const hasModifier = payload.cmd || payload.ctrl || payload.alt || payload.shift;
  if (!hasModifier) {
    field.error.textContent = 'Use at least one modifier key.';
    return;
  }

  let keyName = payload.name || null;
  if (!keyName) {
    if (special) {
      keyName = special;
    } else if (typeof payload.chars === 'string' && payload.chars.length > 0) {
      keyName = payload.chars.toUpperCase();
    }
  }
  if (keyName === ' ') keyName = 'Space';
  // Only accept keys Electron can reliably register: A-Z, 0-9, F1-F24, and the
  // named specials. Punctuation (e.g. "=", "-") is NOT a valid accelerator key
  // in Electron and fails registration — reject it with clear feedback.
  const validSpecial = new Set([
    'Enter', 'Tab', 'Backspace', 'Escape', 'Delete', 'Insert',
    'Home', 'End', 'PageUp', 'PageDown', 'Space', 'Left', 'Right', 'Up', 'Down',
  ]);
  const validKeyName =
    keyName != null &&
    (validSpecial.has(keyName) ||
      /^[A-Z0-9]$/.test(keyName) ||
      /^F([1-9]|1[0-9]|2[0-4])$/.test(keyName));
  if (!validKeyName) {
    field.error.textContent = 'Press a letter, number, or function key (with a modifier).';
    return;
  }

  const parts = [];
  if (payload.cmd || payload.ctrl) parts.push('CommandOrControl');
  if (payload.alt) parts.push('Alt');
  if (payload.shift) parts.push('Shift');
  parts.push(keyName);
  field.error.textContent = '';

  try {
    const result = await field.save(parts.join('+'));
    if (result.success) {
      textTarget.value = formatShortcut(result.shortcut);
      // One-shot: after a successful bind, disarm capture so later typing
      // returns to the background app.
      setTextCapture(false);
    } else {
      field.error.textContent = result.error || 'Shortcut could not be registered.';
    }
  } catch (error) {
    console.error('[Settings] Could not save shortcut:', error);
    field.error.textContent = `Could not save shortcut: ${error.message}`;
  }
}

// Handles keystrokes captured globally by the native helper while the text
// capture is armed. Text is inserted directly into the last-clicked text field,
// so no OS focus is ever needed (the background window keeps its focus).
window.electronAPI.onTextCaptureInput((payload) => {
  const el = textTarget && isTextEntryTarget(textTarget) ? textTarget : null;
  if (!el) {
    setTextCapture(false);
    return;
  }
  if (shortcutCaptureFields.has(el)) {
    void handleShortcutCaptureKey(payload);
    return;
  }
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const special = payload.special;

  if (special) {
    if (special === 'Backspace') {
      if (start === end && start > 0) {
        el.setRangeText('', start - 1, start, 'end');
        dispatchTextInput(el);
      } else if (start !== end) {
        el.setRangeText('', start, end, 'end');
        dispatchTextInput(el);
      }
    } else if (special === 'Enter') {
      if (el instanceof HTMLTextAreaElement && followupForm) {
        followupForm.requestSubmit();
      }
    } else if (special === 'Escape') {
      setTextCapture(false);
    } else if (special === 'Left' && start === end && start > 0) {
      el.setSelectionRange(start - 1, start - 1);
    } else if (special === 'Right' && start === end && start < el.value.length) {
      el.setSelectionRange(start + 1, start + 1);
    }
    return;
  }

  if (payload.chars) {
    el.setRangeText(payload.chars, start, end, 'end');
    dispatchTextInput(el);
  }
});

document.addEventListener('focusin', (event) => {
  if (isTextEntryTarget(event.target)) setTextCapture(true);
});

// Clicking a text field arms global key capture: the helper forwards typed keys
// into the overlay, so typing works without the window ever taking OS focus.
document.addEventListener('pointerdown', (event) => {
  if (isTextEntryTarget(event.target)) {
    try {
      event.target.focus({ preventScroll: true });
    } catch (_) {
      // ignore focus errors on non-focusable targets
    }
    // Remember which field the user clicked; insertion always targets it.
    textTarget = event.target;
    try {
      const len = event.target.value ? event.target.value.length : 0;
      event.target.setSelectionRange(len, len);
    } catch (_) {
      // ignore selection errors on odd inputs
    }
    setTextCapture(true);
  }
}, true);

// Belt-and-braces: some GPUs/drivers skip pointer events on opaque windows.
document.addEventListener('mousedown', (event) => {
  if (isTextEntryTarget(event.target)) {
    textTarget = event.target;
    setTextCapture(true);
  }
}, true);

document.addEventListener('focusout', (event) => {
  if (isTextEntryTarget(event.target) && !isTextEntryTarget(event.relatedTarget)) {
    textTarget = null;
    setTextCapture(false);
  }
});

// ─── Initialize ──────────────────────────────────────────────────────
loadAgentOptions();
initSTT();
