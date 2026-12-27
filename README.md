# SilentGuide / AIOverlay

SilentGuide is an Electron desktop overlay that combines live audio transcription with AI-generated answers and screen-question analysis. The Electron app is the primary application. macOS is the most recently exercised platform; Windows and Linux instructions are included, but overlay, permissions, and system-audio behavior can vary by OS and desktop environment.

## Features

- Electron overlay with a frameless, transparent, always-on-top interface
- Live speech transcription with Whisper through Transformers.js
- WebGPU transcription with an automatic WASM fallback
- OpenCode, Gemini, OpenAI, or OpenRouter text and vision responses with fallback
- Screen capture and screenshot analysis
- Selectable microphone or OS-provided/virtual loopback input (BlackHole on macOS)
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

## Platform support and prerequisites

The instructions below run the Electron app from source; this repository does not currently define a packaged installer or a production build command.

All platforms need:

- [Node.js 18 or newer](https://nodejs.org/) with npm
- An internet connection for dependency installation and the first local Whisper model download
- At least one configured AI provider API key for generated answers (local transcription can run without an AI key)
- Microphone/audio-input permission for the selected input

### Windows

- Use a Windows version supported by the installed Electron release.
- Allow desktop apps to access the microphone in **Settings > Privacy & security > Microphone**.
- Meeting/system audio requires an input device exposed to Windows, such as **Stereo Mix** when the sound driver provides it, or a virtual audio routing device. SilentGuide does not implement native Windows WASAPI loopback capture.
- Global shortcuts may conflict with Windows or other apps; change them in SilentGuide Settings if needed.

### macOS

- Allow SilentGuide/Electron microphone access. macOS uses the microphone permission category for audio inputs, including BlackHole.
- Screen capture prompts for **Screen Recording** permission (the exact System Settings name can vary by macOS version).
- For meeting/system audio, install [BlackHole 2ch](https://existential.audio/blackhole/) and configure a Multi-Output Device as described in [Audio setup](#audio-setup).

### Linux

- Use a Linux distribution and desktop environment supported by the installed Electron release.
- Install the distro equivalents of Electron's GTK 3, NSS, GBM, ALSA, X11/XCB, XSS, XTST, and XKBCommon runtime libraries.
- Audio access depends on ALSA, PulseAudio, or PipeWire permissions and device configuration.
- X11 generally offers the most predictable overlay behavior. Under Wayland, the compositor may restrict global shortcuts, always-on-top, click-through, window positioning, or screen capture. Screen capture may require `xdg-desktop-portal` and PipeWire.
- Electron window transparency may be limited by Wayland/compositor support; use X11 if the transparency slider has no visible effect.

## Installation

If you have not already cloned the repository:

```bash
git clone https://github.com/anshpateriya1802/AIOverlay.git
cd AIOverlay
```

From the repository root, install the Electron app's locked dependencies on Windows, macOS, or Linux:

```text
cd electron-app
npm ci
```

If you intentionally change dependencies, use `npm install` and commit the updated `package-lock.json`. The Electron app and its `package.json` are inside `electron-app/`; running npm from the repository root is not the app setup.

## API configuration

Create `electron-app/.env` from the example once. If `.env` already exists, do not overwrite it:

PowerShell:

```powershell
cd electron-app
Copy-Item .env.example .env
```

Command Prompt:

```bat
cd electron-app
copy .env.example .env
```

macOS or Linux:

```sh
cd electron-app
cp .env.example .env
```

Edit `electron-app/.env` with a text editor. Replace placeholder values for providers you use and remove or leave blank the unused provider keys. Do not copy real keys into source files, screenshots, issue reports, or chat messages.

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

QWEN_API_KEY=your_model_studio_api_key_here
QWEN_BASE_URL=https://YOUR_WORKSPACE_ID.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1
QWEN_VISION_MODEL=qwen4-max

# Cloudflare Workers AI hosted vision model (free daily allocation is limited)
CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
CLOUDFLARE_API_TOKEN=your_cloudflare_api_token
CLOUDFLARE_VISION_MODEL=@cf/meta/llama-3.2-11b-vision-instruct

OPENROUTER_API_KEY=your_openrouter_api_key_here
# Optional, separate OpenRouter Management key for account-wide credits:
# OPENROUTER_MANAGEMENT_KEY=your_openrouter_management_key_here
# OPENROUTER_MODEL=provider/model
# OPENROUTER_VISION_MODEL=provider/model

LLM_PROVIDER=openrouter,cloudflare,qwen,gemini
```

Provider settings:

- `OPENCODE_API_KEY` enables OpenCode Console. Create a personal API key at [OpenCode Console](https://opencode.ai/console).
- `OPENCODE_MODEL` sets the OpenCode model (default `gpt-6-luna`).
- `OPENCODE_VISION_MODEL` optionally selects a separate model for screenshot analysis.
- `OPENCODE_BASE_URL` defaults to `https://opencode.ai/inference/openai/v1`; for OpenCode Go use `https://opencode.ai/inference/go/openai/v1`.
- `GEMINI_API_KEY` enables Google Gemini. Create a key in [Google AI Studio](https://aistudio.google.com/apikey).
- `GEMINI_MODEL` sets a comma-separated Gemini text-model fallback list.
- `GEMINI_VISION_MODEL` sets a comma-separated Gemini screenshot-model fallback list.
- `OPENAI_API_KEY` enables OpenAI or an OpenAI-compatible API. Create a key at [OpenAI API keys](https://platform.openai.com/api-keys).
- `OPENAI_MODEL` sets the OpenAI text model.
- `OPENAI_BASE_URL` optionally overrides the OpenAI-compatible API URL.
- `QWEN_API_KEY` enables Alibaba Cloud Model Studio's Qwen screenshot provider.
- `QWEN_BASE_URL` is the OpenAI-compatible endpoint for your Model Studio workspace. For Singapore, replace `YOUR_WORKSPACE_ID` with the workspace ID shown in the console.
- `QWEN_VISION_MODEL` selects the screenshot model (default `qwen4-max`).
- Model Studio's eligible new users currently receive a 1-million-token `qwen4-max` free quota in Singapore, valid for 90 days. Enable **Free Quota Only** in the Singapore console to prevent pay-as-you-go charges after the quota is exhausted. Check the console for your current balance.
- `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` enable hosted screenshot analysis through [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/models/llama-3.2-11b-vision-instruct/). Create an API token with Workers AI access in the Cloudflare dashboard; find your account ID in the dashboard URL or account details.
- `CLOUDFLARE_VISION_MODEL` selects the screenshot model (default `@cf/meta/llama-3.2-11b-vision-instruct`). The model is hosted by Cloudflare and is not Chinese-origin. Cloudflare requires accepting Meta's model license before first use; the model docs provide the one-time `prompt: "agree"` request.
- Workers AI Free includes 10,000 Neurons per day. At the published Llama vision rates, that is about 2,267 input tokens or 162 output tokens per day, shared between input and output; a full screenshot answer may exceed it quickly. Keep the Cloudflare account on Workers Free to avoid paid overages. SilentGuide cannot read the remaining Neurons; quota status is shown as unavailable. When Cloudflare errors, SilentGuide stops provider fallback rather than silently switching to a potentially paid provider.
- `OPENROUTER_API_KEY` enables OpenRouter. Create a key at [OpenRouter Keys](https://openrouter.ai/settings/keys).
- `OPENROUTER_MANAGEMENT_KEY` is optional and separate from the inference API key. To create one, sign in to [OpenRouter](https://openrouter.ai/settings/keys), open **Settings > Keys**, and create a **Management key** (not a regular inference key). Enter it in SilentGuide Settings (stored with Electron's secure storage) or set it in `.env`. It enables account-wide credits; without it, the meter can show a per-key spending limit when one is set.
- `OPENROUTER_MODEL` optionally adds text-model fallbacks after NVIDIA Nemotron 3.5 Super VL (free variant) and Nemotron 3 Ultra (free).
- `OPENROUTER_VISION_MODEL` adds custom image-model fallbacks that are tried before OpenRouter's free vision router and built-in free vision models.
- `LLM_PROVIDER` accepts a comma-separated fallback order using `openrouter`, `cloudflare`, `opencode`, `qwen`, `gemini`, and `openai`. OpenRouter is always attempted first when its key is configured; other configured providers follow the preferred order and then the defaults. Cloudflare and Qwen are available for screenshot analysis when their required credentials are configured.

If `LLM_PROVIDER` is omitted, configured providers are tried in this order:

1. OpenRouter
2. Cloudflare Workers AI (vision, if configured)
3. Alibaba Qwen (vision, if configured)
4. Gemini
5. OpenAI

For text, OpenRouter tries Nemotron 3.5 Super VL (free variant) first, then Nemotron 3 Ultra, with reasoning disabled; each gets up to 10 seconds within a 20-second OpenRouter budget. For screenshots, configured vision models are tried first; otherwise it starts with OpenRouter's `openrouter/free` router, then the explicit free Gemma and Nemotron models. If those fail and Cloudflare is configured, it tries Cloudflare Workers AI's hosted Llama vision model; a Cloudflare error stops provider fallback to avoid silently using a potentially paid provider. The Workers Free allocation is small for full screenshot answers. Alibaba Qwen `qwen4-max` follows only when Cloudflare is not configured, followed by Gemini and OpenAI. Select a model in the capture selector to prioritize it. OpenCode is available when explicitly included in `LLM_PROVIDER`. Gemini screenshot requests retry transient 429/503 errors once and time out after 30 seconds before moving to another configured model or provider. Set current text and vision model IDs for your Gemini API access. Text errors include each attempted provider so a later fallback error does not hide the original failure. Providers with invalid credentials or exhausted credits cannot serve as fallbacks. Microphone audio is transcribed locally and sent as text.

OpenCode Console requests use its OpenAI-compatible Chat Completions endpoint and include a stable session ID. Console usage is subject to the selected plan and model availability; free-tier chat models may require using OpenCode directly rather than another client. See the [OpenCode Console model docs](https://opencode.ai/docs/console/models/) and [API setup docs](https://opencode.ai/docs/console/harnesses/).

At least one provider key must be configured for AI text or vision responses.

> Never commit `.env` or real API keys. If an API key is exposed in source control or logs, revoke it and generate a replacement immediately.

## Running the app

Start the Electron application from `electron-app/` on Windows, macOS, or Linux:

```text
cd electron-app
npm start
```

The app opens as an overlay window and remains running until it is quit. Keep the terminal open to see startup and provider logs. `npm start` is the available development run command; there is no installer/build script yet.

Stop it with **Ctrl+C** in the terminal on any platform, or use the app's **×** button. On macOS, **Cmd+Q** also quits.

## OS permissions

### Windows

1. Open **Settings > Privacy & security > Microphone**.
2. Enable microphone access and **Let desktop apps access your microphone**.
3. If audio input is missing, check Windows sound input settings and the device driver's privacy or control panel.
4. For screen capture, allow desktop-app capture if your Windows version or security software prompts for it.

### macOS

On first launch, macOS may request microphone access so Electron can enumerate and open audio-input devices. SilentGuide starts paused and does not stream until you select an input and press **Resume**.

1. Open **System Settings > Privacy & Security > Microphone** and allow Electron/SilentGuide (or the terminal/editor used to launch it, if macOS attributes the request there).
2. Grant **Screen Recording** permission when the first screen capture prompts for it. The setting name may differ on newer macOS releases.
3. Quit and restart the app after changing permissions.

If screen capture fails, revisit **System Settings > Privacy & Security > Screen Recording**, enable the app that macOS lists, and restart SilentGuide.

### Linux

- Confirm the user session can access the selected audio device through the active ALSA, PulseAudio, or PipeWire setup. Log out and back in if you change device-group membership.
- On Wayland, install and enable the desktop's `xdg-desktop-portal` implementation and PipeWire if screen capture prompts for portal access.
- If the overlay behaves incorrectly under Wayland, try an X11 session where available. Compositor restrictions are not always overrideable by Electron.

## Audio setup

The app loads `Xenova/whisper-base.en` for local speech recognition, trying WebGPU before WASM. The smaller `whisper-tiny.en` model is only used if the Base model cannot load on either backend. The Base model is larger, so the first download takes longer.

### Microphone input (all platforms)

1. Open the gear/settings panel in the overlay.
2. Select a physical microphone or **Default microphone** under **In**.
3. Press **Resume** to start capture.
4. Check the **Level** meter; it should move while audio reaches the selected input.

### macOS system/meeting audio

1. Install [BlackHole 2ch](https://existential.audio/blackhole/).
2. Open **Audio MIDI Setup**.
3. Create a **Multi-Output Device**.
4. Select both BlackHole and your normal speakers or headphones. Enable **Drift Correction** for BlackHole when your speakers/headphones are the primary device.
5. Set the Multi-Output Device as your macOS output or Google Meet speaker output (**Google Meet > Settings > Audio > Speakers**).
6. In SilentGuide settings, select **BlackHole 2ch** as the input.
7. Press **Resume**. The app captures the selected BlackHole loopback input rather than opening the physical microphone as its input, and it does not play the loopback back through the app. The **Level** meter should move when remote audio plays.

This routes system output into the local Whisper pipeline; it captures desktop audio, not only Google Meet. Keep Google Meet's microphone set to your normal microphone so other participants can hear you. Obtain any consent required for meeting transcription.

If the level meter stays flat, open SilentGuide Settings and read the capture diagnostic under **In**: it reports the selected input, opened track, track state, channel count, sample rate, peak level, and macOS microphone permission. Confirm BlackHole is active in **Audio MIDI Setup > Multi-Output Device**, macOS or Meet outputs to that device, and **BlackHole 2ch** is selected as SilentGuide's input. If SilentGuide labels the default input as your built-in microphone, that is not BlackHole. The **Out** selector in SilentGuide only controls its own playback; it does not route macOS or Meet audio. SilentGuide does not fall back to the physical microphone if BlackHole fails.

### Windows system/meeting audio

SilentGuide uses a selected Windows audio input; it does not currently use native WASAPI loopback capture. To capture system/meeting output:

1. Open **Settings > System > Sound > More sound settings > Recording**. If **Stereo Mix** is listed, enable it (including **Show Disabled Devices** if needed), select it as SilentGuide's **In** input, and press **Resume**.
2. If Stereo Mix is unavailable, install and configure a virtual routing tool such as [VB-CABLE](https://vb-audio.com/Cable/) or [VoiceMeeter](https://vb-audio.com/Voicemeeter/).
3. Route Meet's speaker output to the virtual playback input and select its corresponding recording input in SilentGuide (for VB-CABLE these are typically **CABLE Input** and **CABLE Output**, respectively).
4. Configure the virtual mixer or Windows **Listen to this device** option to monitor the meeting on headphones if needed. Confirm the **Level** meter moves during remote audio.

The exact routing steps depend on the driver or virtual mixer. Do not select your physical microphone if you want to avoid capturing your own voice.

### Linux system/meeting audio

With PulseAudio or PipeWire, a device named **Monitor of ...** or **Monitor Source** may be available for the output device:

1. In your desktop sound settings or `pavucontrol`, set the meeting's output to the device you want to monitor.
2. Select that device's monitor source under SilentGuide **In** and press **Resume**.
3. Confirm the **Level** meter moves during remote audio.

If no monitor source is listed, configure a PipeWire/PulseAudio loopback source using your distribution's audio tools. Device and portal names differ by distribution and desktop environment. SilentGuide captures the selected input only; it does not silently fall back to your physical microphone.

## Controls

### Buttons

- **Capture & Solve** - Hides the overlay briefly, captures the screen, and asks the configured vision provider to solve visible questions.
- **Capture model** - Dropdown directly beneath **Capture & Solve** selects the primary screenshot-analysis provider/model. Other configured providers remain fallbacks.
- **Follow-up chat** - Ask a question beneath the conversation; responses use the current conversation and work while listening is paused.
- **Trash** - Clears the visible session messages and conversation history.
- **Gear** - Opens shortcuts, resume context, audio input/output, volume, and transparency settings.
- **macOS focus** - Clicking overlay controls does not activate SilentGuide; focusing a text-entry field temporarily enables keyboard input.
- **Stationary shared cursor (macOS)** - While the pointer is over SilentGuide, the app keeps the single system cursor stationary; it does not draw a second cursor. Mouse input is still forwarded to the overlay. Leaving the panel releases the cursor; press **Escape** as an emergency release. This requires the Swift runtime and macOS Accessibility permission for the cursor helper; if permission or helper startup fails, the app reports the reason in Settings and keeps ordinary pointer behavior.
- **AI model selection** - Settings lets you choose the primary provider/model for live listening answers. Screenshot capture has its own dropdown beneath **Capture & Solve**. **Automatic** preserves the configured default order; other configured providers remain available as fallbacks.
- **DSA answers** - For data-structures-and-algorithms problems, answers explain the brute-force approach first and then the optimal approach, including complexity and complete optimal code.
- **AI quota** - Lists each configured model. OpenRouter reports shared dollar credits or a shared per-key spending limit, not per-model token balances; other providers may not expose exact remaining quota. No local token estimate is shown.
- **Transparency** - Settings slider adjusts only the panel background from opaque at 0% to transparent at 100%; text and controls remain fully opaque. The value is saved for future launches.
- Press `Cmd+Shift+0` / `Ctrl+Shift+0` to reset the panel background to opaque and show the overlay.
- **Minus** - Minimizes the SilentGuide panel until it is shown again.
- **×** - Quits SilentGuide and stops the application.
- **Ⅱ Pause** - Stops the selected audio input and transcription queue. **▶ Resume** starts listening to the selected input.

For cursor control during development, install the Swift runtime (included with Xcode Command Line Tools). In Settings, press **Request / Retry cursor permission** and allow SilentGuide in **System Settings > Privacy & Security > Accessibility**. If your macOS version also requests **Input Monitoring**, enable that too, then return to SilentGuide and press **Request / Retry cursor permission** again. The helper status appears in Settings.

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
| `Cmd+Shift+0` / `Ctrl+Shift+0` | Reset transparency to opaque and show the overlay |
| `Cmd+Shift+Opt+↑` / `Ctrl+Shift+Alt+↑` | Scroll conversation up (keyboard only) |
| `Cmd+Shift+Opt+↓` / `Ctrl+Shift+Alt+↓` | Scroll conversation down (keyboard only) |
| `Cmd+Shift+Opt+←` / `Ctrl+Shift+Alt+←` | Scroll code blocks left (keyboard only) |
| `Cmd+Shift+Opt+→` / `Ctrl+Shift+Alt+→` | Scroll code blocks right (keyboard only) |

## Testing and validation

Run the Electron app's focused quota tests and syntax smoke checks from the repository root:

```text
npm --prefix electron-app test
node --check electron-app/index.js
node --check electron-app/preload.js
```

The renderer is an ES module. For an additional syntax check, use a macOS/Linux shell:

```sh
node --input-type=module --check < electron-app/renderer.js
```

Or use Windows PowerShell:

```powershell
Get-Content .\electron-app\renderer.js -Raw | node --input-type=module --check
```

Basic manual smoke test on Windows, macOS, or Linux:

1. Start the app with `cd electron-app` followed by `npm start`.
2. Confirm the overlay appears.
3. Open Settings, select the intended audio input, and press **Resume**.
4. Confirm the **Level** meter moves and speech transcription appears. For system audio, follow the OS-specific routing steps above.
5. Test the screen-capture shortcut (`Cmd+Shift+S` on macOS, `Ctrl+Shift+S` on Windows/Linux), and grant screen-capture permission if prompted.
6. Confirm a screenshot answer appears with a valid vision provider configured.
7. Test pause/resume, hide/show, transparency, resume context, and clearing the session.

To check a Gemini API key configured in `electron-app/.env`:

```sh
cd electron-app
node test-gemini.js
```

The check reads `GEMINI_API_KEY` from `.env` and sends it in an HTTP header. Never hard-code API keys in scripts or commit them to source control. If a key has been committed or otherwise exposed, revoke it and create a replacement.

## Experimental Rust backend

The `backend/` directory contains an experimental Rust audio-input scaffold; it is not the Electron app's backend or launch path. It requires a stable Rust toolchain, Cargo, CMake, and an available default audio input. Native audio/build dependencies vary by OS:

```text
cd backend
cargo run
```

On macOS, install the Xcode Command Line Tools. On Windows, install the Visual Studio C++ build tools if a native crate requires them. On Debian/Ubuntu Linux, install the Rust build tools, pkg-config, and ALSA development headers (package names vary by release). Other Linux distributions need equivalent audio development libraries.

The current Rust source opens the OS default input, accumulates samples, and reports their count. Whisper model loading and transcription are commented out; it does not yet select BlackHole or provide complete transcription. The `backend_python/` directory has no runnable Python entry point.

## Troubleshooting

### The app starts but no AI response appears

- Confirm at least one API key exists in `electron-app/.env`.
- Confirm the key is valid and has quota.
- Check the terminal and Electron developer console for provider errors.
- Try setting `LLM_PROVIDER` explicitly.

### Whisper does not start

- Confirm microphone/audio-input permission is granted for desktop apps.
- Select a valid input device in the gear/settings panel.
- Wait for the Whisper model download on the first run.
- Use a network connection for the initial model download.
- If WebGPU fails, the app should fall back to WASM.

### Speech is transcribed incorrectly

- Confirm the selected input contains clear speech rather than music or a mix of unrelated system sounds.
- Keep the input level healthy; SilentGuide no longer aggressively amplifies quiet audio because that can turn background noise into false words.
- Utterances are grouped across brief pauses to give Whisper more context. The first run with the more accurate Base model may take longer while it downloads.

### Google Meet audio is not transcribed

- **macOS:** Use a Multi-Output Device containing BlackHole and your speakers/headphones. Set it as macOS or Meet output, select **BlackHole 2ch** as SilentGuide **In**, then press **Resume**.
- **Windows:** Use Stereo Mix if available, or configure a virtual audio cable/mixer to route Meet output to a recording input; select that input in SilentGuide.
- **Linux:** Select the PulseAudio/PipeWire monitor source corresponding to the output device used by Meet.
- On every platform, check that the **Level** meter responds to remote audio. SilentGuide captures only the selected input; it does not fall back to your physical microphone.
- BlackHole, Stereo Mix, virtual cables, and monitor sources capture routed desktop output, not exclusively Meet. Keep Meet's microphone set to the intended microphone and obtain any consent required for transcription.

### The overlay is missing

- Try `Cmd+Shift+H` on macOS or `Ctrl+Shift+H` on Windows/Linux.
- Confirm the Electron process is running.
- Quit and restart the app.

### The app cannot capture the screen

- **macOS:** Grant Screen Recording permission in System Settings > Privacy & Security and restart Electron.
- **Windows:** Check Windows privacy/security settings and any organizational screen-capture restrictions.
- **Linux:** On Wayland, install/configure the desktop portal and PipeWire; try an X11 session if the compositor prevents capture.
- Verify that another Electron window is not blocking capture.

### Global shortcuts do not work

- Check for a shortcut conflict with the OS or another app; set a different combination in SilentGuide Settings.
- Under Linux Wayland, global shortcuts may be managed exclusively by the compositor. Use an X11 session if the shortcut cannot be registered.

### Electron dependencies fail to install

```sh
cd electron-app
npm ci
npm start
```

If installation reports a missing native system library, install the matching dependency for your OS/distribution and retry. Do not delete `node_modules` unless a clean dependency reinstall is actually needed.

### AI responses fail

- Confirm at least one provider API key is set in `electron-app/.env` and is valid.
- Replace all example placeholder values; a placeholder is not a usable key.
- Check provider quota, model access, and the terminal/Electron console error.
- Set `LLM_PROVIDER` to a comma-separated order of configured providers if you need to change fallback order.
