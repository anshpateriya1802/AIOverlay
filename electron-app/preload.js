const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // Existing: audio transcription
    onTranscription: (callback) => ipcRenderer.on('transcription', callback),
    onResponse: (callback) => ipcRenderer.on('response', callback),
    generateResponse: (text, history, mode) => ipcRenderer.invoke('generate-response', text, history, mode),
    getAgentOptions: () => ipcRenderer.invoke('get-agent-options'),
    setAgentSelection: (task, selection) => ipcRenderer.invoke('set-agent-selection', task, selection),
    getProviderQuotas: () => ipcRenderer.invoke('get-provider-quotas'),
    getMicrophoneAccessStatus: () => ipcRenderer.invoke('get-microphone-access-status'),
    getSystemVolume: () => ipcRenderer.invoke('get-system-volume'),
    setSystemVolume: (value) => ipcRenderer.invoke('set-system-volume', value),
    getOpenRouterManagementKeyStatus: () => ipcRenderer.invoke('get-openrouter-management-key-status'),
    saveOpenRouterManagementKey: (key) => ipcRenderer.invoke('save-openrouter-management-key', key),
    removeOpenRouterManagementKey: () => ipcRenderer.invoke('remove-openrouter-management-key'),

    // Screen capture + vision analysis (Parakeet AI-style)
    captureScreen: () => ipcRenderer.invoke('capture-screen'),
    analyzeScreenshot: (base64Image, history) => ipcRenderer.invoke('analyze-screenshot', base64Image, history),

    // Window visibility control (hide overlay during screenshot)
    hideOverlay: () => ipcRenderer.invoke('hide-overlay'),
    showOverlay: () => ipcRenderer.invoke('show-overlay'),
    togglePanel: () => ipcRenderer.invoke('toggle-panel'),
    getMinimizeShortcut: () => ipcRenderer.invoke('get-minimize-shortcut'),
    setMinimizeShortcut: (shortcut) => ipcRenderer.invoke('set-minimize-shortcut', shortcut),
    getPauseShortcut: () => ipcRenderer.invoke('get-pause-shortcut'),
    setPauseShortcut: (shortcut) => ipcRenderer.invoke('set-pause-shortcut', shortcut),
    getScrollShortcuts: () => ipcRenderer.invoke('get-scroll-shortcuts'),
    setScrollShortcut: (direction, shortcut) => ipcRenderer.invoke('set-scroll-shortcut', direction, shortcut),
    getMoveShortcuts: () => ipcRenderer.invoke('get-move-shortcuts'),
    setMoveShortcut: (direction, shortcut) => ipcRenderer.invoke('set-move-shortcut', direction, shortcut),
    moveWindowBy: (dx, dy) => ipcRenderer.send('move-window-by', dx, dy),
    getFollowupShortcut: () => ipcRenderer.invoke('get-followup-shortcut'),
    setFollowupShortcut: (shortcut) => ipcRenderer.invoke('set-followup-shortcut', shortcut),
    onFocusFollowup: (callback) => ipcRenderer.on('focus-followup', (_event, active) => callback(active)),
    getFontSizeShortcuts: () => ipcRenderer.invoke('get-font-size-shortcuts'),
    setFontSizeShortcut: (direction, shortcut) => ipcRenderer.invoke('set-font-size-shortcut', direction, shortcut),
    getFontSize: () => ipcRenderer.invoke('get-font-size'),
    setFontSize: (percent) => ipcRenderer.invoke('set-font-size', percent),
    previewFontSize: (percent) => ipcRenderer.send('preview-font-size', percent),
    onFontSizeChange: (callback) => ipcRenderer.on('font-size-changed', (_event, percent) => callback(percent)),
    onFontSizeStep: (callback) => ipcRenderer.on('font-size-step', (_event, delta) => callback(delta)),
    setTextCapture: (armed) => ipcRenderer.send('set-text-capture', armed),
    onScrollStep: (callback) => ipcRenderer.on('scroll-step', (_event, direction) => callback(direction)),
    onTextCaptureInput: (callback) => ipcRenderer.on('text-capture-input', (_event, payload) => callback(payload)),
    onTextCaptureDisarmed: (callback) => ipcRenderer.on('text-capture-disarmed', (_event) => callback()),
    getTransparency: () => ipcRenderer.invoke('get-transparency'),
    setTransparency: (percent) => ipcRenderer.invoke('set-transparency', percent),
    previewTransparency: (percent) => ipcRenderer.send('preview-transparency', percent),
    onTransparencyChange: (callback) => ipcRenderer.on('transparency-changed', (_event, percent) => callback(percent)),
    selectResume: () => ipcRenderer.invoke('select-resume'),
    getResumeInfo: () => ipcRenderer.invoke('get-resume-info'),
    removeResume: () => ipcRenderer.invoke('remove-resume'),
    quitApp: () => ipcRenderer.invoke('quit-app'),

    // Mouse-event forwarding for click-through on transparent areas
    setIgnoreMouseEvents: (ignore, opts) => ipcRenderer.send('set-ignore-mouse-events', ignore, opts),
    setOverlayKeyboardFocus: (focusable) => ipcRenderer.send('set-overlay-keyboard-focus', focusable),
    getCursorLockStatus: () => ipcRenderer.invoke('get-cursor-lock-status'),
    requestCursorControl: () => ipcRenderer.invoke('request-cursor-control'),
    setCursorLock: (locked, x, y) => ipcRenderer.invoke('set-cursor-lock', locked, x, y),
    onCursorLockStatus: (callback) => ipcRenderer.on('cursor-lock-status', (_event, status) => callback(status)),

    // Manual window dragging (replaces -webkit-app-region:drag)
    getWindowPosition: () => ipcRenderer.invoke('get-window-position'),
    moveWindow: (x, y) => ipcRenderer.send('move-window', x, y),

    // Listen for keyboard shortcut trigger from main process
    onTriggerCapture: (callback) => ipcRenderer.on('trigger-capture', callback),
    onToggleListening: (callback) => ipcRenderer.on('toggle-listening', callback),
    onScrollCommand: (callback) => ipcRenderer.on('scroll-command', (_event, direction) => callback(direction)),
});
