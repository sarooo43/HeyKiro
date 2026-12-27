import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMascotAnchor,
  mapBoxToLogicalPixels,
  mapCoordToLogicalPixels,
  mapPointToLogicalPixels,
  normalizeOmniParserElements,
  parseSpatialTags,
} from './spatialParser';

test('parseSpatialTags extracts POINT, BOX, and STEP tags and strips them from prose', () => {
  const input =
    '[STEP:1/3] Click **Scale** to adjust Windows DPI. [BOX:420,210,180,40] [POINT:510,230:Open Scale Menu]';
  const parsed = parseSpatialTags(input);

  assert.equal(parsed.step?.current, 1);
  assert.equal(parsed.step?.total, 3);
  assert.equal(parsed.boxes.length, 1);
  assert.deepEqual(parsed.boxes[0], {
    type: 'box',
    x: 420,
    y: 210,
    width: 180,
    height: 40,
  });
  assert.equal(parsed.points.length, 1);
  assert.deepEqual(parsed.points[0], {
    type: 'point',
    x: 510,
    y: 230,
    label: 'Open Scale Menu',
  });
  assert.equal(parsed.cleanText, 'Click **Scale** to adjust Windows DPI.');
  assert.equal(parsed.spokenText, 'Click Scale to adjust Windows DPI.');
});

test('parseSpatialTags ignores malformed or zero-dimension boxes', () => {
  const input = 'No valid boxes [BOX:10,20,0,50] [STEP:5/3]';
  const parsed = parseSpatialTags(input);

  assert.equal(parsed.boxes.length, 0);
  assert.equal(parsed.step?.current, 3);
  assert.equal(parsed.step?.total, 3);
});

test('DPI coordinate mapping matches Windows 100%, 125%, and 150% scaling formula', () => {
  // 1920px monitor downscaled to 1280px => scaleFactor = 1.5
  const scaleFactor = 1920 / 1280;

  assert.equal(mapCoordToLogicalPixels(640, scaleFactor, 1.0), 960);
  assert.equal(mapCoordToLogicalPixels(640, scaleFactor, 1.25), 768);
  assert.equal(mapCoordToLogicalPixels(640, scaleFactor, 1.5), 640);

  const pt = mapPointToLogicalPixels(
    { type: 'point', x: 640, y: 360, label: 'Center' },
    scaleFactor,
    1.25
  );
  assert.deepEqual(pt, { x: 768, y: 432, label: 'Center' });

  const box = mapBoxToLogicalPixels(
    { type: 'box', x: 200, y: 100, width: 100, height: 40 },
    scaleFactor,
    1.5
  );
  assert.deepEqual(box, { x: 200, y: 100, width: 100, height: 40 });
});

test('normalizeOmniParserElements converts normalized bboxes to capture coordinates', () => {
  const tags = normalizeOmniParserElements(
    [{ id: 1, label: 'Apply Settings', bbox: [0.5, 0.25, 0.7, 0.35], confidence: 0.96 }],
    1280,
    720,
    0
  );
  assert.equal(tags.length, 2);
  assert.deepEqual(tags[0], { type: 'box', x: 640, y: 180, width: 256, height: 72 });
  assert.deepEqual(tags[1], { type: 'point', x: 768, y: 216, label: 'Apply Settings' });
});

test('computeMascotAnchor keeps mascot inside viewport bounds', () => {
  const rightEdge = computeMascotAnchor(
    { x: 1400, y: 860 },
    { width: 1440, height: 900 },
    156,
    20
  );
  assert.equal(rightEdge.side, 'left');
  assert.ok(rightEdge.x <= 1440 - 156 - 20);
  assert.ok(rightEdge.y <= 900 - 156 - 20 - 52);

  const leftEdge = computeMascotAnchor(
    { x: 40, y: 20 },
    { width: 1440, height: 900 },
    156,
    20
  );
  assert.equal(leftEdge.side, 'right');
  assert.ok(leftEdge.x >= 20);
  assert.ok(leftEdge.y >= 20);
});
