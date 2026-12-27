import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOtlpExport, computeTraceSummary, percentile, type TurnTrace } from './traces';

const sampleTraces: TurnTrace[] = [
  {
    id: '0123456789abcdef',
    timestamp: 1700000000000,
    query: 'First',
    provider: 'gemini-helium',
    captureMs: 60,
    vadTrimMs: 15,
    whisperMs: 200,
    visionMs: 400,
    totalMs: 675,
    groundingCount: 2,
    groundingAccuracyPct: 95,
    mcpToolsCalled: ['capture_screen'],
    mode: 'live',
  },
  {
    id: 'fedcba9876543210',
    timestamp: 1700000010000,
    query: 'Second',
    provider: 'omniparser-v2',
    captureMs: 80,
    vadTrimMs: 20,
    whisperMs: 300,
    visionMs: 800,
    totalMs: 1200,
    groundingCount: 4,
    groundingAccuracyPct: 99,
    mcpToolsCalled: ['capture_screen', 'inspect_ui_elements'],
    mode: 'walkthrough',
  },
];

test('percentile returns exact ordered bucket', () => {
  assert.equal(percentile([], 95), 0);
  assert.equal(percentile([100, 500, 200, 900], 50), 200);
  assert.equal(percentile([100, 500, 200, 900], 95), 900);
});

test('computeTraceSummary aggregates latency and grounding metrics', () => {
  const summary = computeTraceSummary(sampleTraces);
  assert.equal(summary.totalTurns, 2);
  assert.equal(summary.avgVisionMs, 600);
  assert.equal(summary.p95VisionMs, 800);
  assert.equal(summary.avgWhisperMs, 250);
  assert.equal(summary.avgCaptureMs, 70);
  assert.equal(summary.avgGroundingAccuracyPct, 97);
});

test('buildOtlpExport emits valid resourceSpans structure', () => {
  const otlp = buildOtlpExport(sampleTraces);
  assert.equal(otlp.resourceSpans.length, 1);
  assert.equal(otlp.resourceSpans[0].scopeSpans[0].spans.length, 2);
  assert.equal(otlp.resourceSpans[0].scopeSpans[0].spans[0].name, 'turn:gemini-helium');
});
