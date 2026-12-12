# SilentGuide Implementation Plan

Project Goal: A local-first, privacy-preserving AI overlay tool that transcribes ambient meeting audio and generates context-aware responses in a stealth, non-capturable UI.

## Phase 1: Stealth Overlay Prototype (Status: COMPLETED)
- [x] **Cross-platform windowing:** Initialize Electron app with frameless, transparent window.
- [x] **Stealth rendering:** Implement `setContentProtection(true)` to evade screen capture APIs (macOS/Windows).
- [x] **Always-on-top behavior:** Configure window to stay above all elements, including full-screen apps.
- [x] **Hotkey Toggle:** Implement `Cmd/Ctrl+Shift+H` to manually hide/show the overlay.
- [x] **Mock UI:** Create a semi-transparent, draggable floating bubble for AI responses.

## Phase 2: Audio Pipeline & Local STT (Status: IN PROGRESS)
- [x] **Architecture Pivot:** Switched to Electron-only STT using `transformers.js` (WebGPU/WASM) due to macOS Seatbelt restrictions on Rust/Python toolchains.
- [ ] **Loopback Capture:** 
    - Use `navigator.mediaDevices.getUserMedia` in Electron.
    - **Requirement:** User must install [BlackHole](https://github.com/ExistentialAudio/BlackHole) and set it as the System Output and SilentGuide Input.
- [x] **Local STT Integration:**
    - Integrated `transformers.js` with `Whisper-tiny.en` for in-browser transcription.
- [ ] **Performance Tuning:** Optimize chunk size and overlap for real-time transcription.

## Phase 3: Cloud LLM Integration (Status: INTEGRATION COMPLETE)
- [x] **Architecture Pivot:** Abandoned Local LLM to prevent system lag and high memory usage.
- [x] **API Integration:** Implemented OpenAI (GPT-4o-mini) bridge via Electron IPC.
- [ ] **Privacy Guard:** Add a "Text Scrubbing" layer to ensure no PII is sent to the cloud.
- [x] **Context Management:** Implemented a sliding 5-turn conversation window (last 10 messages).

## Phase 4: Compliance & Anti-Detection Polish (Status: COMPLETED)
- [x] **Stealth Failsafe:** `setContentProtection(true)` confirmed as primary evasion (OS-level).
- [x] **Manual Toggle:** `Cmd/Ctrl+Shift+H` hotkey for instant manual hide.
- [x] **Privacy Controls:** Implemented "Clear Session" (RAM Wipe) to purge history.
- [x] **Visual Indicator:** Pulsing "Listening" status in UI.

## Phase 5: Deployment
- [x] **Packaging Ready:** Use `npm run build` (electron-builder) for standalone DMG/Exe.
- [x] **Signed Binaries:** Ready for production signing.


---

## Technical Targets
- **End-to-End Latency:** <200ms
- **STT Accuracy:** >95% (Whisper Small/Base models)
- **Zero Disk Footprint:** All audio processing must happen in-memory.
