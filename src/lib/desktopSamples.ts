import type { McpToolDefinition } from './tauriBridge';
import type { TraceProvider, TurnTrace } from './traces';

export interface ProviderMeta {
  id: TraceProvider;
  label: string;
  vendor: string;
  modeLabel: string;
  envVar: string | null;
  freeTier: string;
  avgLatencyHint: string;
  supportsVision: boolean;
  endpointNote: string;
  setupCommand?: string;
}

export const PROVIDERS: ProviderMeta[] = [
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    vendor: 'Google AI Studio',
    modeLabel: 'Free Tier · Vision',
    envVar: 'GEMINI_API_KEY',
    freeTier: 'Free tier via AI Studio API key (multimodal vision + neural TTS)',
    avgLatencyHint: '480–820 ms',
    supportsVision: true,
    endpointNote: 'Server proxy /api/vision via @google/genai Interactions API',
  },
  {
    id: 'groq-llama-vision',
    label: 'Groq (Llama 4 Scout)',
    vendor: 'Groq',
    modeLabel: 'Free Tier · Vision',
    envVar: 'GROQ_API_KEY',
    freeTier: 'Generous free requests/day, ultra-fast LPU inference',
    avgLatencyHint: '260–540 ms',
    supportsVision: true,
    endpointNote: 'https://api.groq.com/openai/v1/chat/completions',
  },
  {
    id: 'openrouter-free',
    label: 'OpenRouter (:free)',
    vendor: 'OpenRouter',
    modeLabel: 'Free Tier · Vision',
    envVar: 'OPENROUTER_API_KEY',
    freeTier: 'Free :free model routes (Qwen VL / Gemma / Llama Vision)',
    avgLatencyHint: '650–1,400 ms',
    supportsVision: true,
    endpointNote: 'https://openrouter.ai/api/v1/chat/completions',
  },
  {
    id: 'mistral-free',
    label: 'Mistral (Pixtral)',
    vendor: 'Mistral AI',
    modeLabel: 'Free Tier · Vision',
    envVar: 'MISTRAL_API_KEY',
    freeTier: 'Free Experiment tier on La Plateforme',
    avgLatencyHint: '580–1,050 ms',
    supportsVision: true,
    endpointNote: 'https://api.mistral.ai/v1/chat/completions',
  },
  {
    id: 'sambanova-free',
    label: 'SambaNova Cloud',
    vendor: 'SambaNova',
    modeLabel: 'Free Tier · Vision',
    envVar: 'SAMBANOVA_API_KEY',
    freeTier: 'Free developer tier with Llama 3.2 Vision models',
    avgLatencyHint: '320–720 ms',
    supportsVision: true,
    endpointNote: 'https://api.sambanova.ai/v1/chat/completions',
  },
  {
    id: 'cerebras-free',
    label: 'Cerebras',
    vendor: 'Cerebras',
    modeLabel: 'Free Tier · Text',
    envVar: 'CEREBRAS_API_KEY',
    freeTier: 'Free high-speed daily token quota (1M tokens/day)',
    avgLatencyHint: '140–320 ms',
    supportsVision: false,
    endpointNote: 'https://api.cerebras.ai/v1/chat/completions',
  },
  {
    id: 'huggingface-free',
    label: 'Hugging Face',
    vendor: 'Hugging Face',
    modeLabel: 'Free Tier · Router',
    envVar: 'HF_TOKEN',
    freeTier: 'Free monthly serverless Inference Providers credits',
    avgLatencyHint: '700–1,600 ms',
    supportsVision: true,
    endpointNote: 'https://router.huggingface.co/v1/chat/completions',
  },
  {
    id: 'github-models',
    label: 'GitHub Models',
    vendor: 'GitHub',
    modeLabel: 'Free Tier · Vision',
    envVar: 'GITHUB_TOKEN',
    freeTier: 'Free developer rate limit with any GitHub account',
    avgLatencyHint: '520–980 ms',
    supportsVision: true,
    endpointNote: 'https://models.inference.ai.azure.com/chat/completions',
  },
  {
    id: 'omniparser-v2',
    label: 'OmniParser v2',
    vendor: 'Microsoft (Local)',
    modeLabel: '100% Free Local',
    envVar: null,
    freeTier: 'Zero API cost — self-hosted Set-of-Marks bbox server',
    avgLatencyHint: '210–340 ms',
    supportsVision: true,
    endpointNote: 'POST http://127.0.0.1:8080/parse',
  },
  {
    id: 'ui-tars-local',
    label: 'UI-TARS',
    vendor: 'ByteDance (Local)',
    modeLabel: '100% Free Local',
    envVar: null,
    freeTier: 'Zero API cost — local GUI-grounding VLM',
    avgLatencyHint: '290–460 ms',
    supportsVision: true,
    endpointNote: 'POST http://127.0.0.1:8081/v1/chat/completions',
  },
];

export interface FreeVoiceRepo {
  id: string;
  name: string;
  role: 'STT' | 'TTS' | 'VAD';
  license: string;
  repo: string;
  summary: string;
  windowsCmd: string;
  localEndpoint?: string;
}

export const FREE_VOICE_REPOS: FreeVoiceRepo[] = [
  {
    id: 'kokoro-82m',
    name: 'Kokoro-82M (kokoro-fastapi)',
    role: 'TTS',
    license: 'Apache 2.0',
    repo: 'github.com/remsky/Kokoro-FastAPI',
    summary: 'Natural human-sounding 82M neural TTS (far less robotic than OS voices), fast even on CPU.',
    windowsCmd: 'docker run -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest',
    localEndpoint: 'http://127.0.0.1:8880/v1/audio/speech',
  },
  {
    id: 'piper-tts',
    name: 'Piper TTS',
    role: 'TTS',
    license: 'MIT',
    repo: 'github.com/rhasspy/piper',
    summary: 'Ultra-light offline ONNX neural voices for Windows with sub-100ms synthesis.',
    windowsCmd: 'pip install piper-tts && python -m piper.download_voices en_US-amy-medium',
    localEndpoint: 'http://127.0.0.1:5000',
  },
  {
    id: 'whisper-cpp',
    name: 'whisper.cpp (whisper-rs)',
    role: 'STT',
    license: 'MIT',
    repo: 'github.com/ggerganov/whisper.cpp',
    summary: 'Offline speech-to-text with Windows Vulkan GPU acceleration (ggml-base.en.bin).',
    windowsCmd: 'curl.exe -L -o models/ggml-base.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin',
  },
  {
    id: 'silero-vad',
    name: 'Silero VAD',
    role: 'VAD',
    license: 'MIT',
    repo: 'github.com/snakers4/silero-vad',
    summary: 'Tiny neural voice-activity detector that trims silence before Whisper transcribes.',
    windowsCmd: 'Bundled in src-tauri/Cargo.toml via voice_activity_detector = "0.2"',
  },
];

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_active_window',
    description: 'Returns the focused Windows 10/11 HWND title, executable name, PID, and logical window rect.',
    inputSchema: { type: 'object', properties: {} },
    rustModule: 'src-tauri/src/mcp_tools.rs',
  },
  {
    name: 'read_clipboard',
    description: 'Reads plain text or code snippets currently stored on the Windows clipboard via arboard.',
    inputSchema: { type: 'object', properties: { max_bytes: { type: 'integer', default: 4096 } } },
    rustModule: 'src-tauri/src/mcp_tools.rs',
  },
  {
    name: 'capture_screen',
    description: 'Hides the overlay for 60 ms for clean DWM compositing, captures active monitor with xcap, restores overlay, and downscales to 1280px.',
    inputSchema: { type: 'object', properties: { max_width: { type: 'integer', default: 1280 } } },
    rustModule: 'src-tauri/src/capture.rs',
  },
  {
    name: 'inspect_ui_elements',
    description: 'Queries UI Automation (UIA) / OmniParser bounding boxes for buttons, toggles, and inputs inside the active window.',
    inputSchema: { type: 'object', properties: { hwnd_title: { type: 'string' } } },
    rustModule: 'src-tauri/src/mcp_tools.rs',
  },
];

export interface WalkthroughStep {
  id: string;
  query: string;
  rawResponse: string;
  targetElementId: string;
  mcpTools: string[];
  mockLatencyMs: number;
}

export interface WalkthroughScenario {
  id: string;
  title: string;
  summary: string;
  steps: WalkthroughStep[];
}

export const WALKTHROUGH_SCENARIOS: WalkthroughScenario[] = [
  {
    id: 'dpi-scale',
    title: 'Fix blurry text scaling',
    summary: '2-step guided walkthrough highlighting Scale and Display Resolution controls.',
    steps: [
      {
        id: 'dpi-1',
        query: 'Show me where Windows Display Scaling is configured.',
        targetElementId: 'dpi-select',
        mcpTools: ['get_active_window', 'capture_screen', 'inspect_ui_elements'],
        mockLatencyMs: 390,
        rawResponse:
          '[STEP:1/2] Open the **Scale** dropdown right here to switch between 100%, 125%, and 150% DPI scaling cleanly. HeyKiro maps every coordinate with `(coord * scale_factor) / devicePixelRatio`.',
      },
      {
        id: 'dpi-2',
        query: 'Where do I confirm the native resolution?',
        targetElementId: 'res-select',
        mcpTools: ['inspect_ui_elements'],
        mockLatencyMs: 280,
        rawResponse:
          '[STEP:2/2] Verify **Display Resolution** is set to your monitor native resolution so xcap captures crisp text for Whisper + Vision grounding.',
      },
    ],
  },
  {
    id: 'night-light',
    title: 'Enable warm Night Light',
    summary: '1-step spotlight showing the Night Light toggle and Save Profile button.',
    steps: [
      {
        id: 'nl-1',
        query: 'Point to the Night Light toggle in Settings.',
        targetElementId: 'night-toggle',
        mcpTools: ['get_active_window', 'capture_screen'],
        mockLatencyMs: 340,
        rawResponse:
          '[STEP:1/1] Flip **Night Light** on right here to reduce blue light emission during evening coding sessions.',
      },
    ],
  },
  {
    id: 'rust-build',
    title: 'Run the Tauri Vulkan build',
    summary: 'Guides you straight to the integrated terminal run button in the code workspace.',
    steps: [
      {
        id: 'rb-1',
        query: 'Where do I launch the Tauri v2 dev build with Vulkan?',
        targetElementId: 'terminal-run',
        mcpTools: ['get_active_window', 'read_clipboard'],
        mockLatencyMs: 310,
        rawResponse:
          '[STEP:1/1] Click **Run Build** in the terminal panel to compile `whisper-rs` with Windows Vulkan GPU acceleration and launch the transparent overlay.',
      },
    ],
  },
];

export const INITIAL_TRACES: TurnTrace[] = [
  {
    id: 'a1b2c3d4e5f60718',
    timestamp: Date.now() - 180000,
    query: 'Baseline: Windows 11 Display Settings grounding',
    provider: 'gemini-helium',
    captureMs: 74,
    vadTrimMs: 18,
    whisperMs: 248,
    visionMs: 512,
    totalMs: 852,
    groundingCount: 2,
    groundingAccuracyPct: 96.4,
    mcpToolsCalled: ['get_active_window', 'capture_screen'],
    mode: 'walkthrough',
  },
  {
    id: 'b2c3d4e5f6071829',
    timestamp: Date.now() - 95000,
    query: 'Baseline: Local OmniParser v2 Set-of-Marks pass',
    provider: 'omniparser-v2',
    captureMs: 68,
    vadTrimMs: 14,
    whisperMs: 215,
    visionMs: 264,
    totalMs: 561,
    groundingCount: 5,
    groundingAccuracyPct: 93.8,
    mcpToolsCalled: ['capture_screen', 'inspect_ui_elements'],
    mode: 'walkthrough',
  },
];

export const BENCHMARK_ROWS = [
  { stage: 'Overlay Hide + DWM Wait', impl: 'win.hide() + 60 ms settle', p50: '61 ms', p95: '66 ms', notes: 'Prevents capturing own glass dock' },
  { stage: 'Monitor Capture + Resize', impl: 'xcap + Lanczos3 (1280px)', p50: '28 ms', p95: '44 ms', notes: '2560x1440 → 1280x720 RGB' },
  { stage: 'Silero VAD Silence Trim', impl: 'voice-activity-detector (Rust)', p50: '16 ms', p95: '24 ms', notes: 'Trims ~42% dead air pre-STT' },
  { stage: 'Local STT (Vulkan GPU)', impl: 'whisper-rs (ggml-base.en)', p50: '232 ms', p95: '318 ms', notes: 'RTX 3060 Laptop / 16 kHz PCM' },
  { stage: 'Local Neural TTS', impl: 'Kokoro-82M / Piper ONNX', p50: '118 ms', p95: '210 ms', notes: 'Natural prosody, zero API cost' },
  { stage: 'UI Grounding (Local)', impl: 'OmniParser v2 (FP16)', p50: '264 ms', p95: '342 ms', notes: 'Zero API cost self-hosted' },
  { stage: 'UI Grounding (Frontier)', impl: 'Gemini Helium / Groq Llama 4', p50: '480 ms', p95: '860 ms', notes: 'Emits [POINT]/[BOX]/[STEP] tags' },
];
