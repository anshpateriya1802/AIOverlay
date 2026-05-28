const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // Existing: audio transcription
    onTranscription: (callback) => ipcRenderer.on('transcription', callback),
    onResponse: (callback) => ipcRenderer.on('response', callback),
    generateResponse: (text, history) => ipcRenderer.invoke('generate-response', text, history),

    // Screen capture + vision analysis (Parakeet AI-style)
    captureScreen: () => ipcRenderer.invoke('capture-screen'),
    analyzeScreenshot: (base64Image, history) => ipcRenderer.invoke('analyze-screenshot', base64Image, history),

    // Window visibility control (hide overlay during screenshot)
    hideOverlay: () => ipcRenderer.invoke('hide-overlay'),
    showOverlay: () => ipcRenderer.invoke('show-overlay'),

    // Mouse-event forwarding for click-through on transparent areas
    setIgnoreMouseEvents: (ignore, opts) => ipcRenderer.send('set-ignore-mouse-events', ignore, opts),

    // Manual window dragging (replaces -webkit-app-region:drag)
    getWindowPosition: () => ipcRenderer.invoke('get-window-position'),
    moveWindow: (x, y) => ipcRenderer.send('move-window', x, y),

    // Listen for keyboard shortcut trigger from main process
    onTriggerCapture: (callback) => ipcRenderer.on('trigger-capture', callback),
});
