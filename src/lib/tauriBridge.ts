export interface CaptureResult {
  imageBase64: string;
  mimeType: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  scaleFactor: number;
  captureMs: number;
}

export interface VoiceTranscriptResult {
  transcript: string;
  vadTrimMs: number;
  whisperMs: number;
  speechDurationMs: number;
  discardedSilenceMs: number;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  rustModule: string;
}

export interface ActiveWindowInfo {
  title: string;
  processName: string;
  pid: number;
  bounds: { x: number; y: number; width: number; height: number };
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

export async function invokeTauri<T>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function setIgnoreCursorEventsSafe(ignore: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setIgnoreCursorEvents(ignore);
  } catch (err) {
    console.warn('setIgnoreCursorEvents unavailable:', err);
  }
}

export async function captureScreenTauri(): Promise<CaptureResult> {
  if (isTauriRuntime()) {
    return invokeTauri<CaptureResult>('capture_screen', { maxWidth: 1280 });
  }

  const started = performance.now();
  await new Promise((r) => setTimeout(r, 60));
  return {
    imageBase64: '',
    mimeType: 'image/png',
    width: 1280,
    height: Math.round((window.innerHeight / Math.max(1, window.innerWidth)) * 1280),
    originalWidth: window.innerWidth * window.devicePixelRatio,
    originalHeight: window.innerHeight * window.devicePixelRatio,
    scaleFactor: window.innerWidth / 1280,
    captureMs: Math.round(performance.now() - started),
  };
}

export async function callMcpToolSafe<T = Record<string, unknown>>(
  name: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  if (isTauriRuntime()) {
    return invokeTauri<T>('mcp_call_tool', { name, args });
  }

  // Deterministic preview responses when running outside Windows Tauri host
  if (name === 'get_active_window') {
    return {
      title: 'Windows Settings — Display & Scale',
      processName: 'SystemSettings.exe',
      pid: 14820,
      bounds: { x: 180, y: 88, width: 880, height: 610 },
    } as T;
  }

  if (name === 'read_clipboard') {
    try {
      const text = await navigator.clipboard.readText();
      return { content: text || '(Clipboard empty)' } as T;
    } catch {
      return { content: 'cargo tauri dev --features vulkan' } as T;
    }
  }

  if (name === 'inspect_ui_elements') {
    return {
      elements: [
        { id: 'dpi_select', label: 'Scale (125% Recommended)', role: 'ComboBox', rect: [512, 232, 188, 36] },
        { id: 'res_select', label: 'Display Resolution', role: 'ComboBox', rect: [512, 286, 188, 36] },
        { id: 'night_toggle', label: 'Night Light Toggle', role: 'ToggleSwitch', rect: [646, 356, 52, 28] },
        { id: 'hdr_toggle', label: 'HDR Calibration', role: 'ToggleSwitch', rect: [646, 408, 52, 28] },
        { id: 'hdr_apply', label: 'Save Profile', role: 'Button', rect: [586, 468, 114, 34] },
      ],
    } as T;
  }

  return { ok: true, tool: name, args } as T;
}
