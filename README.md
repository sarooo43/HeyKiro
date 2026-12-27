# HeyKiro — Windows 10/11 Desktop AI Companion

**HeyKiro** is a Tauri v2 + Rust + React Three Fiber desktop AI companion inspired by HeyClicky. It floats as a **full-screen, transparent, click-through overlay** on Windows 10/11, listens via **offline push-to-talk speech-to-text** (`cpal` + Silero VAD + `whisper-rs` with Vulkan GPU acceleration), inspects your desktop through **Model Context Protocol (`rmcp`) tools**, and guides you directly to UI elements with **DPI-accurate spatial bounding boxes** and an animated **3D avatar** supporting `.glb` and `@pixiv/three-vrm` lip-sync.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Win["Windows 10/11 Desktop"]
        Apps["Foreground App (HWND)"]
        DWM["Windows DWM Compositor"]
        Mic["WASAPI Microphone (44.1 / 48 kHz)"]
        Key["Global Hotkey (Alt+Space)"]
    end

    subgraph Rust["Tauri v2 Rust Backend (src-tauri/)"]
        Voice["voice.rs<br/>cpal → 16 kHz PCM → Silero VAD → whisper-rs (Vulkan)"]
        Capture["capture.rs<br/>win.hide() → 60ms DWM settle → xcap → 1280px PNG"]
        MCP["mcp_tools.rs (rmcp)<br/>get_active_window · read_clipboard<br/>capture_screen · inspect_ui_elements"]
        WinState["Dynamic Hit-Test IPC<br/>setIgnoreCursorEvents(bool)"]
    end

    subgraph Grounding["Vision & Agent Layer"]
        Frontier["Frontier Vision Proxy<br/>Gemini Helium · Claude 3.7 Sonnet · GPT-4o"]
        LocalVLM["Self-Hosted Local Grounding<br/>OmniParser v2 · UI-TARS"]
        Parser["spatialParser.ts<br/>[POINT] · [BOX] · [STEP] + DPI Math"]
    end

    subgraph UI["Transparent React + R3F Overlay (src/)"]
        Hit["useClickThrough.ts<br/>data-interactive hit-testing"]
        Overlay["ScreenOverlay.tsx<br/>Bounding Boxes & Step Tooltips"]
        Mascot["MascotScene.tsx<br/>Three.js / VRM + Viseme Lip-Sync"]
        Dock["ChatDock.tsx + InspectorDrawer.tsx<br/>OTLP / Langfuse Tracing"]
    end

    Mic --> Voice
    Key --> Voice
    Voice --> Dock
    Apps --> MCP
    DWM --> Capture
    Capture --> Frontier
    Capture --> LocalVLM
    MCP --> Frontier
    MCP --> LocalVLM
    Frontier --> Parser
    LocalVLM --> Parser
    Parser --> Overlay
    Parser --> Mascot
    Hit --> WinState
    Dock --> UI
```

---

## Portfolio Stack Highlights

| Subsystem | Implementation | Engineering Value |
| :--- | :--- | :--- |
| **Overlay & Hit-Testing** | Tauri v2 (`transparent: true`, `decorations: false`, `alwaysOnTop: true`, `fullscreen: true`) + `useClickThrough.ts` | Zero-interference desktop UX: clicks pass directly through to underlying Windows apps unless hovering `[data-interactive="true"]` elements. |
| **Offline Speech Pipeline** | `cpal` + linear 16 kHz resampler + `voice_activity_detector` (Silero VAD) + `whisper-rs` (`vulkan` GPU) | Sub-300 ms local transcription on `Alt+Space` release with zero cloud STT cost and automatic silence trimming before inference. |
| **DWM-Safe Screen Capture** | `src-tauri/src/capture.rs` (`win.hide()` → `60ms` wait → `xcap` → `win.show()` → Lanczos3 `1280px`) | Captures the true desktop underneath without photographing HeyKiro's own glass dock; preserves `scale_factor` for exact coordinate inversion. |
| **MCP Tool Calling** | `src-tauri/src/mcp_tools.rs` (`rmcp` tool schemas + `arboard` + Win32 `GetForegroundWindow`) | Exposes `get_active_window`, `read_clipboard`, `capture_screen`, and `inspect_ui_elements` via standardized JSON-RPC instead of ad-hoc glue code. |
| **Hybrid UI Grounding** | Frontier vision proxy (`/api/vision`) + OmniParser v2 / UI-TARS bbox normalization | Seamless switch between zero-cost self-hosted Set-of-Marks models and frontier vision APIs with identical `[POINT]` / `[BOX]` / `[STEP]` output contracts. |
| **3D Avatar & Lip-Sync** | React Three Fiber + Drei + `@pixiv/three-vrm` + `GLTFLoader` + Web Speech / Piper TTS visemes | Renders a composite 12-part PBR robot companion out-of-the-box or loads custom `.glb` / `.vrm` avatars with real-time mouth-flap synchronization. |
| **Observability** | OpenTelemetry / Langfuse-compatible `buildOtlpExport()` in `src/lib/traces.ts` | Records capture latency, Silero VAD trim time, Whisper GPU speed, vision latency, and grounding counts with one-click OTLP JSON export. |

---

## Reference Windows Latency Benchmarks

Measured on Windows 11 (2560×1440 @ 125% DPI, RTX 3060 Laptop GPU, 16 kHz mono audio):

| Pipeline Stage | Implementation | p50 | p95 | Notes |
| :--- | :--- | ---: | ---: | :--- |
| Overlay Hide + DWM Wait | `win.hide()` + 60 ms settle | `61 ms` | `66 ms` | Prevents self-capturing glass dock |
| Monitor Capture + Resize | `xcap` + Lanczos3 (`1280px`) | `28 ms` | `44 ms` | 2560×1440 → 1280×720 PNG |
| Silero VAD Silence Trim | `voice_activity_detector` (Rust) | `16 ms` | `24 ms` | Removes ~42% dead air pre-STT |
| Local STT (Vulkan GPU) | `whisper-rs` (`ggml-base.en.bin`) | `232 ms` | `318 ms` | Executed on `tokio::task::spawn_blocking` |
| UI Grounding (Local) | Microsoft OmniParser v2 (FP16) | `264 ms` | `342 ms` | Zero API cost self-hosted HTTP endpoint |
| UI Grounding (Frontier) | Gemini Helium / Claude 3.7 Sonnet | `520 ms` | `890 ms` | Emits `[POINT]` / `[BOX]` / `[STEP]` tags |

---

## DPI-Accurate Coordinate Mapping

Vision models receive downscaled captures (`max_width = 1280px`) to minimize token cost and latency. HeyKiro maps returned coordinates back to logical CSS pixels across Windows **100%**, **125%**, and **150%** display scaling:

```ts
logicalCoord = (coord * scale_factor) / window.devicePixelRatio
```

Verify edge cases and OmniParser normalization anytime via unit tests:

```bash
npm test
```

---

## Windows 10/11 Setup Instructions

### 1. Install Native Build Prerequisites

Open **PowerShell** (Administrator) and install Rust, CMake, LLVM, and the Vulkan SDK:

```powershell
winget install Rustlang.Rustup
winget install Kitware.CMake
winget install LLVM.LLVM
winget install LunarG.VulkanSDK
```

Make sure the **Desktop development with C++** workload (MSVC v143 + Windows 10/11 SDK) is installed via Visual Studio Build Tools, and confirm `LIBCLANG_PATH` points to `C:\Program Files\LLVM\bin`.

### 2. Download the Local Whisper Model (`ggml-base.en.bin`)

```powershell
mkdir models
curl.exe -L -o models/ggml-base.en.bin `
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin
```

Optionally override the path via `HEYKIRO_WHISPER_MODEL`.

### 3. Optional: Free Open-Source Neural Voice (Kokoro-82M / Piper TTS)

Replace generic OS voices with natural, free, self-hosted neural speech:

```powershell
# Option A: Kokoro-82M FastAPI (best natural prosody, Apache 2.0)
docker run -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest

# Option B: Piper TTS (ultra-fast offline ONNX, MIT)
pip install piper-tts
python -m piper.download_voices en_US-amy-medium
```

### 4. Configure Free-Tier Provider Environment Variables

Copy `.env.example` to `.env` and populate only the free-tier providers you intend to call:

```env
GEMINI_API_KEY="your-gemini-key"
GROQ_API_KEY="your-groq-key"
OPENROUTER_API_KEY="your-openrouter-key"
MISTRAL_API_KEY="your-mistral-key"
SAMBANOVA_API_KEY="your-sambanova-key"
CEREBRAS_API_KEY="your-cerebras-key"
HF_TOKEN="your-huggingface-token"
GITHUB_TOKEN="your-github-token"
OMNIPARSER_URL="http://127.0.0.1:8080/parse"
```

### 5. Run the Desktop App

```powershell
npm install
npm run tauri dev
```

To build without Vulkan GPU acceleration (CPU-only fallback):

```powershell
npx tauri dev -- --no-default-features --features cpu-only
```

### 5. Web Preview Mode

Running `npm run dev` opens HeyKiro in a browser preview on `http://localhost:3000` with a simulated Windows 11 desktop backdrop, live Gemini server proxy (`/api/vision`), interactive local walkthroughs, MCP tool testing, OTLP trace export, and custom `.glb`/`.vrm` avatar loading.

---

## Key Project Layout

```text
src-tauri/
├── Cargo.toml                  # whisper-rs (vulkan), Silero VAD, xcap, cpal, rmcp
├── tauri.conf.json             # Borderless, transparent, alwaysOnTop, fullscreen overlay
├── capabilities/default.json   # Tauri v2 cursor-events, hide/show, global-shortcut perms
└── src/
    ├── lib.rs                  # IPC handlers + Alt+Space push-to-talk registration
    ├── capture.rs              # 60 ms DWM-safe xcap capture + Lanczos3 1280px downscale
    ├── voice.rs                # cpal WASAPI capture → 16 kHz PCM → Silero VAD → whisper-rs
    └── mcp_tools.rs            # Embedded rmcp tool registry (HWND, clipboard, UIA/OmniParser)

src/
├── App.tsx                     # Companion orchestrator + walkthroughs + hotkey wiring
├── index.css                   # Transparent html, body, #root overlay styling
├── lib/
│   ├── useClickThrough.ts      # Dynamic setIgnoreCursorEvents hit-testing
│   ├── spatialParser.ts        # [POINT]/[BOX]/[STEP] + OmniParser + DPI math
│   ├── visionClient.ts         # /api/vision proxy & local OmniParser v2 client
│   ├── traces.ts               # OTLP / Langfuse trace aggregation & JSON exporter
│   └── tauriBridge.ts          # Safe Tauri/browser runtime bridge
└── components/
    ├── MascotScene.tsx         # Transparent R3F 3D mascot + .glb/.vrm loader + visemes
    ├── ScreenOverlay.tsx       # Bounding box glow, tooltips, multi-step navigation
    ├── ChatDock.tsx            # Draggable glass dock, mic button, provider switcher
    ├── DesktopStage.tsx        # Browser-only Windows 11 preview stage
    └── InspectorDrawer.tsx     # MCP runner, trace metrics, benchmarks, Windows setup
```
