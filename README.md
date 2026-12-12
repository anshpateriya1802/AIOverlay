# SilentGuide / AIOverlay

SilentGuide is an Electron desktop overlay that combines live audio transcription with AI-generated answers and screen-question analysis. It is designed for macOS but may run on Windows or Linux with platform-specific permission and audio limitations.

## Features

- Electron overlay with a frameless, transparent, always-on-top interface
- Live speech transcription with Whisper through Transformers.js
- WebGPU transcription with an automatic WASM fallback
- OpenCode, Gemini, OpenAI, or OpenRouter text and vision responses with fallback
- Screen capture and screenshot analysis
- Selectable microphone or BlackHole system-audio input
- Listening remains paused until an audio input is explicitly selected and resumed
- Conversation history limited to the latest 10 messages
- Global shortcuts for hide/show and screen capture
- Header minimize button and customizable hide/show shortcut
- Close button to quit the application
- Optional locally saved resume context for AI responses
- Session clearing and OS-level content protection

## Project layout

- `electron-app/` - The main runnable Electron application
- `electron-app/index.js` - Main Electron process, LLM providers, window setup, IPC, and shortcuts
- `electron-app/renderer.js` - Whisper transcription, audio capture, UI behavior, and conversation handling
- `electron-app/index.html` - Overlay interface
- `electron-app/preload.js` - Restricted IPC bridge for the renderer
- `backend/` - Experimental Rust audio backend
- `backend_python/` - Experimental Python workspace; no source entry point is currently present
- `plan.md` - Implementation status and project goals

## Prerequisites

### macOS

Install:

- macOS
- Node.js 18 or newer
- npm
- Microphone and screen-recording permissions

Optional for meeting-audio capture:

- [BlackHole](https://existential.audio/blackhole/)
- A macOS Multi-Output Device that sends sound to both speakers and BlackHole

### Windows or Linux

Install:

- Node.js 18 or newer
- npm

The audio-device and desktop-capture behavior may differ from macOS. The app is primarily configured and tested for macOS.

## Installation

Open a terminal in the repository root:

```bash
cd /Users/anshpateriya/Documents/android_Studio/AIOverlay/electron-app
npm install
```

Dependencies are already listed in `package.json`, so `npm install` restores or updates the Electron app dependencies.

## API configuration

Copy the example environment file if needed:

```bash
cd /Users/anshpateriya/Documents/android_Studio/AIOverlay/electron-app
cp .env.example .env
```

Edit `.env` and replace the placeholder values:

```dotenv
OPENCODE_API_KEY=your_opencode_console_api_key_here
OPENCODE_MODEL=gpt-6-luna
# For OpenCode Go, use https://opencode.ai/inference/go/openai/v1
OPENCODE_BASE_URL=https://opencode.ai/inference/openai/v1

GEMINI_API_KEY=your_gemini_api_key_here
OPENAI_API_KEY=your_openai_api_key_here

GEMINI_MODEL=gemini-3.8-flash
GEMINI_VISION_MODEL=gemini-3.8-flash
OPENAI_MODEL=gpt-4o-mini
OPENAI_BASE_URL=https://api.openai.com/v1

OPENROUTER_API_KEY=your_openrouter_api_key_here
OPENROUTER_MODEL=nvidia/nemotron-3-ultra-550b-a55b:free,meta/muse-ember-1.1:free
OPENROUTER_VISION_MODEL=meta/muse-ember-1.1:free

LLM_PROVIDER=openrouter,gemini
```

Provider settings:

- `OPENCODE_API_KEY` enables OpenCode Console. Create a personal API key at [OpenCode Console](https://opencode.ai/console).
- `OPENCODE_MODEL` sets the OpenCode model (default `gpt-6-luna`).
- `OPENCODE_VISION_MODEL` optionally selects a separate model for screenshot analysis.
- `OPENCODE_BASE_URL` defaults to `https://opencode.ai/inference/openai/v1`; for OpenCode Go use `https://opencode.ai/inference/go/openai/v1`.
- `GEMINI_API_KEY` enables Google Gemini.
- `GEMINI_MODEL` sets a comma-separated Gemini text-model fallback list.
- `GEMINI_VISION_MODEL` sets a comma-separated Gemini screenshot-model fallback list.
- `OPENAI_API_KEY` enables OpenAI or an OpenAI-compatible API.
- `OPENAI_MODEL` sets the OpenAI text model.
- `OPENAI_BASE_URL` optionally overrides the OpenAI-compatible API URL.
- `OPENROUTER_API_KEY` enables OpenRouter.
- `OPENROUTER_MODEL` sets the ordered text-model fallback list: NVIDIA Nemotron 3 Ultra (free) first, then Meta Muse Ember 1.1 (free).
- `OPENROUTER_VISION_MODEL` sets the OpenRouter screenshot model. Screenshots use Muse Ember because Nemotron 3 Ultra is text-only; if Muse is unavailable, the app tries the next configured provider.
- `LLM_PROVIDER` accepts a comma-separated provider order using `openrouter`, `opencode`, `gemini`, and `openai`. Providers without configured keys are skipped.

If `LLM_PROVIDER` is omitted, configured providers are tried in this order:

1. OpenRouter
2. OpenCode
3. Gemini
4. OpenAI

For text, OpenRouter tries Nemotron 3 Ultra first and Muse Ember if Nemotron is unavailable or rate-limited. For screenshots, it uses Muse Ember because Nemotron is text-only. If OpenRouter fails, the app continues through the remaining configured providers in `LLM_PROVIDER`; those providers need valid API keys. The example uses Gemini after OpenRouter; set current text and vision model IDs for your Gemini API access. Screenshot errors report each attempted provider so a later fallback error does not hide the original OpenRouter failure. Microphone audio is transcribed locally and sent as text.

OpenCode Console requests use its OpenAI-compatible Chat Completions endpoint and include a stable session ID. Console usage is subject to the selected plan and model availability; free-tier chat models may require using OpenCode directly rather than another client. See the [OpenCode Console model docs](https://opencode.ai/docs/console/models/) and [API setup docs](https://opencode.ai/docs/console/harnesses/).

At least one provider key must be configured for AI text or vision responses.

> Never commit `.env` or real API keys. If an API key is exposed in source control or logs, revoke it and generate a replacement immediately.

## Running the app

Start the Electron application:

```bash
cd /Users/anshpateriya/Documents/android_Studio/AIOverlay/electron-app
npm start
```

The app opens as an overlay window and remains running until it is quit.

Stop it with:

- `Control+C` in the terminal
- `Cmd+Q` on macOS
- Closing the Electron process

## macOS permissions

On the first run, macOS may request microphone access so Electron can enumerate and open audio input devices. SilentGuide starts paused and does not stream audio until you select an input and press **Resume**.

1. Open **System Settings**.
2. Open **Privacy & Security**.
3. Grant **Microphone** access to Electron or Visual Studio Code when prompted.
4. Grant **Screen Recording** access on the first screen-capture attempt.
5. Restart the app after changing system permissions.

If screen capture cannot start:

1. Open **System Settings > Privacy & Security > Screen Recording**.
2. Enable the Electron app.
3. Quit and restart the app.

## Audio setup

The app loads the `Xenova/whisper-tiny.en` model for local speech recognition. It tries WebGPU first and falls back to WASM if WebGPU is unavailable.

To transcribe your own microphone:

1. Open the gear/settings panel in the overlay.
2. Select a physical microphone or **Default microphone**.
3. Press **Resume** to start capture.

To transcribe meeting or system audio on macOS:

1. Install [BlackHole 2ch](https://existential.audio/blackhole/).
2. Open **Audio MIDI Setup**.
3. Create a **Multi-Output Device**.
4. Select both BlackHole and your normal speakers or headphones.
5. Set the Multi-Output Device as your macOS output or Google Meet speaker output.
6. In SilentGuide settings, select **BlackHole 2ch** as the input.
7. Press **Resume**. The app captures the selected BlackHole loopback input rather than opening the physical microphone as its input, and it does not play the loopback back through the app. The **Level** meter should move when remote audio plays.

This routes system output into the local Whisper pipeline; it captures desktop audio, not only Google Meet. Keep Google Meet's microphone set to your normal microphone so other participants can hear you. Obtain any consent required for meeting transcription.

If the level meter stays flat, confirm BlackHole is checked as an active device inside **Audio MIDI Setup > Multi-Output Device**, that macOS or Meet is outputting to that Multi-Output Device, and that **BlackHole 2ch** is selected as SilentGuide's input. SilentGuide does not fall back to the physical microphone if BlackHole fails.

## Controls

### Buttons

- **Capture & Solve** - Hides the overlay briefly, captures the screen, and asks the configured vision provider to solve visible questions.
- **Trash** - Clears the visible session messages and conversation history.
- **Gear** - Opens the audio input, output, and volume settings.
- **Transparency** - Settings slider adjusts the overlay from 0% to 80% transparency (higher is more transparent); the value is saved for future launches.
- **Minus** - Minimizes the SilentGuide panel until it is shown again.
- **×** - Quits SilentGuide and stops the application.
- **Ⅱ Pause** - Stops the selected audio input and transcription queue. **▶ Resume** starts listening to the selected input.

### Resume context

1. Open the gear/settings panel.
2. Select **Choose file** beside **Resume** and choose a PDF, DOCX, TXT, or Markdown file.
3. SilentGuide extracts selectable text and saves it in its local Electron user-data directory for future launches.
4. The saved resume is included as context in text and screenshot-analysis requests to the configured AI provider. Remove it with **Remove** in settings.

Resume files must be 10 MB or smaller, and extracted text is limited to 25,000 characters. Scanned/image-only PDFs are not OCR-processed; use a searchable PDF or text-based document. Resume content stays on the device until an AI request is made, at which point its text is sent to the configured provider and may count toward that provider's usage.

To change the minimize/restore shortcut:

1. Open the gear/settings panel.
2. Click the **Hide** shortcut field.
3. Press a key combination containing at least one modifier key, such as `Cmd+Shift+M`, `Ctrl+Shift+M`, or `Alt+H`.
4. SilentGuide validates and saves the shortcut immediately.

To change the listening pause/resume shortcut, click the **Pause** field and press a key combination with at least one modifier, such as `Cmd+Shift+P` or `Ctrl+Alt+P`. The shortcut toggles listening even while the panel is hidden.

Both custom shortcuts are stored in the Electron user-data directory and remain active after restarting the app. If a shortcut is already registered by another application or conflicts with another SilentGuide shortcut, the previous shortcut remains active.

### Shortcuts

| Shortcut | Action |
|---|---|
| `Cmd+Shift+S` / `Ctrl+Shift+S` | Capture the screen and analyze it |
| `Cmd+Shift+H` / `Ctrl+Shift+H` | Hide or show the overlay (default; customizable) |
| `Cmd+Shift+P` / `Ctrl+Shift+P` | Pause or resume listening (default; customizable) |

## Testing and validation

The package does not currently define an automated test script.

```bash
npm start
```

Basic smoke test:

1. Start the app.
2. Confirm the overlay appears.
3. Confirm the status changes to `Listening`.
4. Speak into the selected input and confirm transcription appears.
5. Test `Cmd+Shift+S` / `Ctrl+Shift+S`.
6. Grant screen-recording permission if prompted.
7. Confirm a screenshot answer appears.
8. Test hide/show and clear-session behavior.

To check a configured Gemini key directly:

```bash
cd /Users/anshpateriya/Documents/android_Studio/AIOverlay/electron-app
node test-gemini.js
```

Do not leave real keys in test scripts or commit them to source control.

## Experimental Rust backend

The `backend/` directory contains an experimental Rust audio pipeline. It requires a compatible Rust toolchain and an audio input device.

```bash
cd /Users/anshpateriya/Documents/android_Studio/AIOverlay/backend
cargo run
```

This backend is not currently the main application entry point. It expects local Whisper model setup and a loopback device such as BlackHole before full transcription can work.

## Troubleshooting

### The app starts but no AI response appears

- Confirm at least one API key exists in `electron-app/.env`.
- Confirm the key is valid and has quota.
- Check the terminal and Electron developer console for provider errors.
- Try setting `LLM_PROVIDER` explicitly.

### Whisper does not start

- Confirm microphone permission is granted.
- Select a valid input device in the gear/settings panel.
- Wait for the Whisper model download on the first run.
- Use a network connection for the initial model download.
- If WebGPU fails, the app should fall back to WASM.

### Google Meet audio is not transcribed

- Install BlackHole 2ch and make sure it appears in the SilentGuide **In** selector.
- Route Google Meet's speaker output to a macOS Multi-Output Device that includes BlackHole and your headphones or speakers.
- Select **BlackHole 2ch** in SilentGuide and press **Resume**; the level meter should move when remote audio plays.
- Keep your physical microphone selected in Google Meet. SilentGuide remains paused until you resume and captures only the selected input.

### The overlay is missing

- Try `Cmd+Shift+H` / `Ctrl+Shift+H`.
- Confirm the Electron process is running.
- Quit and restart the app.

### The app cannot capture the screen

- Grant Screen Recording permission in macOS Privacy & Security settings.
- Restart Electron after granting permission.
- Verify that another Electron window is not blocking capture.

### Electron dependencies fail to install

```bash
cd /Users/anshpateriya/Documents/android_Studio/AIOverlay/electron-app
npm ci
npm start
```

Do not delete `node_modules` as an alternative to diagnosing dependency errors in unrelated work unless a clean dependency reinstall is required.
