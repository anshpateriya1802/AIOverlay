const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // Existing: audio transcription
    onTranscription: (callback) => ipcRenderer.on('transcription', callback),
    onResponse: (callback) => ipcRenderer.on('response', callback),
    generateResponse: (text, history) => ipcRenderer.invoke('generate-response', text, history),
    getProviderQuotas: () => ipcRenderer.invoke('get-provider-quotas'),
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

    // Manual window dragging (replaces -webkit-app-region:drag)
    getWindowPosition: () => ipcRenderer.invoke('get-window-position'),
    moveWindow: (x, y) => ipcRenderer.send('move-window', x, y),

    // Listen for keyboard shortcut trigger from main process
    onTriggerCapture: (callback) => ipcRenderer.on('trigger-capture', callback),
    onToggleListening: (callback) => ipcRenderer.on('toggle-listening', callback),
});
