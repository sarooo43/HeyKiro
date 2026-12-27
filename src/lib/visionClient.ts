import {
  normalizeOmniParserElements,
  parseSpatialTags,
  type OmniParserElement,
  type ParsedVisionResponse,
} from './spatialParser';
import { captureScreenTauri } from './tauriBridge';
import type { TraceProvider } from './traces';

export interface UiElementMapItem {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VisionQueryRequest {
  prompt: string;
  provider: TraceProvider;
  screenVisionEnabled: boolean;
  activeWindowTitle: string;
  pageContext?: string;
  liveFrame?: { imageBase64: string; mimeType: string; width: number; height: number } | null;
  uiElements?: UiElementMapItem[];
}

export interface VisionQueryResult {
  rawText: string;
  parsed: ParsedVisionResponse;
  captureMs: number;
  visionMs: number;
  scaleFactor: number;
  provider: TraceProvider;
  mcpToolsCalled: string[];
  sawScreen: boolean;
}

/**
 * Executes a live query through `/api/vision` (or self-hosted OmniParser v2).
 * When `screenVisionEnabled` is false, ZERO screenshot, window title, page context,
 * or DOM UI element data is ever captured or transmitted.
 */
export async function runVisionQuery(req: VisionQueryRequest): Promise<VisionQueryResult> {
  let captureMs = 0;
  let imageBase64 = '';
  let mimeType = 'image/png';
  let scaleFactor = 1;
  let captureHeight = 720;

  if (req.screenVisionEnabled) {
    if (req.liveFrame && req.liveFrame.imageBase64) {
      imageBase64 = req.liveFrame.imageBase64;
      mimeType = req.liveFrame.mimeType;
      scaleFactor = window.innerWidth / Math.max(1, req.liveFrame.width);
      captureHeight = req.liveFrame.height;
      captureMs = 18;
    } else {
      const cap = await captureScreenTauri();
      captureMs = cap.captureMs;
      imageBase64 = cap.imageBase64;
      mimeType = cap.mimeType;
      scaleFactor = cap.scaleFactor;
      captureHeight = cap.height;
    }
  }

  const hintsInCaptureSpace = req.screenVisionEnabled
    ? (req.uiElements ?? []).map((el) => ({
        id: el.id,
        label: el.label,
        x: el.x / Math.max(scaleFactor, 0.01),
        y: el.y / Math.max(scaleFactor, 0.01),
        width: el.width / Math.max(scaleFactor, 0.01),
        height: el.height / Math.max(scaleFactor, 0.01),
      }))
    : [];

  const started = performance.now();

  if (req.provider === 'omniparser-v2') {
    if (!req.screenVisionEnabled) {
      throw new Error('See Screen is turned OFF. Turn See Screen ON so OmniParser v2 can inspect your screen.');
    }
    if (!imageBase64) {
      throw new Error(
        'OmniParser v2 requires a live screenshot frame. Click "Share Screen" while See Screen is ON (or run the Windows Tauri app).'
      );
    }
    const localResp = await fetch('http://127.0.0.1:8080/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64_image: imageBase64 }),
    });
    if (!localResp.ok) {
      throw new Error(
        `Local OmniParser v2 returned HTTP ${localResp.status}. Start it on 127.0.0.1:8080 or switch to Gemini Helium.`
      );
    }
    const data = (await localResp.json()) as { parsed_content_list?: OmniParserElement[] };
    const elements = data.parsed_content_list ?? [];
    const tags = normalizeOmniParserElements(elements, 1280, captureHeight, 0);
    const first = elements[0];
    const box = tags.find((t) => t.type === 'box');
    const pt = tags.find((t) => t.type === 'point');
    const synthetic = [
      first ? `OmniParser v2 detected **${first.label}**.` : 'No UI elements detected.',
      box && box.type === 'box' ? `[BOX:${box.x},${box.y},${box.width},${box.height}]` : '',
      pt && pt.type === 'point' ? `[POINT:${pt.x},${pt.y}:${pt.label}]` : '',
    ]
      .filter(Boolean)
      .join(' ');
    return {
      rawText: synthetic,
      parsed: parseSpatialTags(synthetic),
      captureMs,
      visionMs: Math.round(performance.now() - started),
      scaleFactor,
      provider: req.provider,
      mcpToolsCalled: ['capture_screen', 'inspect_ui_elements'],
      sawScreen: true,
    };
  }

  const response = await fetch('/api/vision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: req.prompt,
      provider: req.provider,
      screenVisionEnabled: req.screenVisionEnabled,
      imageBase64: req.screenVisionEnabled ? imageBase64 : '',
      mimeType,
      activeWindowTitle: req.screenVisionEnabled ? req.activeWindowTitle : '',
      pageContext: req.screenVisionEnabled ? (req.pageContext ?? '') : '',
      uiElements: hintsInCaptureSpace,
    }),
  });

  const payload = (await response.json()) as {
    rawText?: string;
    error?: string;
    visionMs?: number;
    mcpToolsCalled?: string[];
    sawScreen?: boolean;
  };

  if (!response.ok) {
    throw new Error(payload.error || `AI request failed (HTTP ${response.status}).`);
  }

  const rawText = payload.rawText ?? '';
  return {
    rawText,
    parsed: parseSpatialTags(rawText),
    captureMs,
    visionMs: payload.visionMs ?? Math.round(performance.now() - started),
    scaleFactor,
    provider: req.provider,
    mcpToolsCalled: payload.mcpToolsCalled ?? (req.screenVisionEnabled ? ['get_active_window'] : []),
    sawScreen: Boolean(payload.sawScreen),
  };
}
