export interface PointTag {
  type: 'point';
  x: number;
  y: number;
  label: string;
}

export interface BoxTag {
  type: 'box';
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StepTag {
  type: 'step';
  current: number;
  total: number;
}

export type SpatialTag = PointTag | BoxTag | StepTag;

export interface ParsedVisionResponse {
  cleanText: string;
  spokenText: string;
  points: PointTag[];
  boxes: BoxTag[];
  step: StepTag | null;
  tags: SpatialTag[];
}

export interface OmniParserElement {
  id: number | string;
  label: string;
  bbox: [number, number, number, number]; // [x1, y1, x2, y2] normalized 0..1 or px
  elementType?: 'button' | 'input' | 'icon' | 'menu' | 'text';
  confidence?: number;
}

export interface LogicalPoint {
  x: number;
  y: number;
  label: string;
}

export interface LogicalBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const POINT_REGEX = /\[POINT:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?):([^\]]+)\]/g;
const BOX_REGEX =
  /\[BOX:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)\]/g;
const STEP_REGEX = /\[STEP:(\d+)\/(\d+)\]/g;

/**
 * Extracts HeyKiro spatial action tags ([POINT], [BOX], [STEP]) from a vision LLM
 * response while returning clean prose suitable for display and TTS synthesis.
 */
export function parseSpatialTags(raw: string): ParsedVisionResponse {
  const points: PointTag[] = [];
  const boxes: BoxTag[] = [];
  const tags: SpatialTag[] = [];
  let step: StepTag | null = null;

  for (const match of raw.matchAll(POINT_REGEX)) {
    const tag: PointTag = {
      type: 'point',
      x: Number(match[1]),
      y: Number(match[2]),
      label: match[3].trim(),
    };
    if (Number.isFinite(tag.x) && Number.isFinite(tag.y) && tag.label.length > 0) {
      points.push(tag);
      tags.push(tag);
    }
  }

  for (const match of raw.matchAll(BOX_REGEX)) {
    const tag: BoxTag = {
      type: 'box',
      x: Number(match[1]),
      y: Number(match[2]),
      width: Number(match[3]),
      height: Number(match[4]),
    };
    if (
      Number.isFinite(tag.x) &&
      Number.isFinite(tag.y) &&
      tag.width > 0 &&
      tag.height > 0
    ) {
      boxes.push(tag);
      tags.push(tag);
    }
  }

  for (const match of raw.matchAll(STEP_REGEX)) {
    const current = Number(match[1]);
    const total = Number(match[2]);
    if (total > 0 && current >= 1) {
      step = {
        type: 'step',
        current: Math.min(current, total),
        total,
      };
      tags.push(step);
    }
  }

  const cleanText = raw
    .replace(POINT_REGEX, '')
    .replace(BOX_REGEX, '')
    .replace(STEP_REGEX, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const spokenText = cleanText
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|mailto:)[^)]+\)/gi, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/(\d+)\s*[×xX]\s*(\d+)/g, '$1 by $2')
    .replace(/[·•|—–]/g, ', ')
    .replace(/[*#_~^`[\]{}<>\\/=+$€£¥@&;:"]/g, ' ')
    .replace(/\s+([,.?!])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    cleanText,
    spokenText,
    points,
    boxes,
    step,
    tags,
  };
}

/**
 * Converts Microsoft OmniParser v2 / UI-TARS bounding-box detections into
 * HeyKiro spatial tags at the target capture resolution (default 1280px wide).
 */
export function normalizeOmniParserElements(
  elements: OmniParserElement[],
  captureWidth: number,
  captureHeight: number,
  selectedIndex = 0
): SpatialTag[] {
  const el = elements[selectedIndex];
  if (!el) return [];

  const [rawX1, rawY1, rawX2, rawY2] = el.bbox;
  const isNormalized =
    rawX1 >= 0 && rawX1 <= 1 && rawY1 >= 0 && rawY1 <= 1 && rawX2 <= 1 && rawY2 <= 1;

  const x1 = isNormalized ? rawX1 * captureWidth : rawX1;
  const y1 = isNormalized ? rawY1 * captureHeight : rawY1;
  const x2 = isNormalized ? rawX2 * captureWidth : rawX2;
  const y2 = isNormalized ? rawY2 * captureHeight : rawY2;

  const width = Math.max(8, Math.round(x2 - x1));
  const height = Math.max(8, Math.round(y2 - y1));
  const x = Math.round(x1);
  const y = Math.round(y1);

  return [
    { type: 'box', x, y, width, height },
    {
      type: 'point',
      x: Math.round(x + width / 2),
      y: Math.round(y + height / 2),
      label: el.label,
    },
  ];
}

/**
 * Converts a coordinate from downscaled capture space (e.g. 1280px wide) back
 * to logical CSS pixels across Windows 100%, 125%, and 150% DPI scaling:
 *   logicalCoord = (coord * scaleFactor) / devicePixelRatio
 */
export function mapCoordToLogicalPixels(
  coord: number,
  scaleFactor: number,
  devicePixelRatio: number
): number {
  const safeDpr = devicePixelRatio > 0 ? devicePixelRatio : 1;
  const safeScale = scaleFactor > 0 ? scaleFactor : 1;
  return (coord * safeScale) / safeDpr;
}

export function mapPointToLogicalPixels(
  point: PointTag,
  scaleFactor: number,
  devicePixelRatio: number
): LogicalPoint {
  return {
    x: Math.round(mapCoordToLogicalPixels(point.x, scaleFactor, devicePixelRatio)),
    y: Math.round(mapCoordToLogicalPixels(point.y, scaleFactor, devicePixelRatio)),
    label: point.label,
  };
}

export function mapBoxToLogicalPixels(
  box: BoxTag,
  scaleFactor: number,
  devicePixelRatio: number
): LogicalBox {
  return {
    x: Math.round(mapCoordToLogicalPixels(box.x, scaleFactor, devicePixelRatio)),
    y: Math.round(mapCoordToLogicalPixels(box.y, scaleFactor, devicePixelRatio)),
    width: Math.max(
      12,
      Math.round(mapCoordToLogicalPixels(box.width, scaleFactor, devicePixelRatio))
    ),
    height: Math.max(
      12,
      Math.round(mapCoordToLogicalPixels(box.height, scaleFactor, devicePixelRatio))
    ),
  };
}

/**
 * Computes a viewport-clamped anchor position so the 3D mascot glides cleanly
 * beside a highlighted UI target without overlapping the bounding box, tooltip,
 * or clipping off-screen.
 */
export function computeMascotAnchor(
  target: { x: number; y: number },
  viewport: { width: number; height: number },
  mascotSize = 148,
  margin = 20,
  targetBox?: { width: number; height: number }
): { x: number; y: number; side: 'left' | 'right' } {
  const halfW = (targetBox?.width ?? 0) / 2;
  const preferLeft = target.x > viewport.width * 0.58;
  const gap = 32;
  const rawX = preferLeft
    ? target.x - halfW - mascotSize - gap
    : target.x + halfW + gap;
  const rawY = target.y - mascotSize * 0.55;

  const maxX = Math.max(margin, viewport.width - mascotSize - margin);
  const maxY = Math.max(margin, viewport.height - mascotSize - margin - 56);

  return {
    x: Math.round(Math.min(Math.max(rawX, margin), maxX)),
    y: Math.round(Math.min(Math.max(rawY, margin), maxY)),
    side: preferLeft ? 'left' : 'right',
  };
}
