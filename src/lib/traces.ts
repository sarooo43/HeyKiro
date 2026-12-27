export type TraceProvider =
  | 'gemini-helium'
  | 'groq-llama-vision'
  | 'openrouter-free'
  | 'cerebras-free'
  | 'mistral-free'
  | 'sambanova-free'
  | 'huggingface-free'
  | 'github-models'
  | 'omniparser-v2'
  | 'ui-tars-local';

export interface TurnTrace {
  id: string;
  timestamp: number;
  query: string;
  provider: TraceProvider;
  captureMs: number;
  vadTrimMs: number;
  whisperMs: number;
  visionMs: number;
  totalMs: number;
  groundingCount: number;
  groundingAccuracyPct: number | null;
  mcpToolsCalled: string[];
  mode: 'live' | 'walkthrough';
}

export interface TraceSummary {
  totalTurns: number;
  avgVisionMs: number;
  p95VisionMs: number;
  avgWhisperMs: number;
  avgGroundingAccuracyPct: number | null;
  avgCaptureMs: number;
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return Math.round(sorted[idx]);
}

export function computeTraceSummary(traces: TurnTrace[]): TraceSummary {
  if (traces.length === 0) {
    return {
      totalTurns: 0,
      avgVisionMs: 0,
      p95VisionMs: 0,
      avgWhisperMs: 0,
      avgGroundingAccuracyPct: null,
      avgCaptureMs: 0,
    };
  }

  const visionValues = traces.map((t) => t.visionMs);
  const whisperValues = traces.filter((t) => t.whisperMs > 0).map((t) => t.whisperMs);
  const accuracyValues = traces
    .map((t) => t.groundingAccuracyPct)
    .filter((v): v is number => v !== null);
  const captureValues = traces.map((t) => t.captureMs);

  const avg = (arr: number[]) =>
    arr.length === 0 ? 0 : Math.round(arr.reduce((sum, n) => sum + n, 0) / arr.length);

  return {
    totalTurns: traces.length,
    avgVisionMs: avg(visionValues),
    p95VisionMs: percentile(visionValues, 95),
    avgWhisperMs: avg(whisperValues),
    avgGroundingAccuracyPct:
      accuracyValues.length === 0
        ? null
        : Math.round(
            (accuracyValues.reduce((sum, n) => sum + n, 0) / accuracyValues.length) * 10
          ) / 10,
    avgCaptureMs: avg(captureValues),
  };
}

/**
 * Formats recorded session traces into an OpenTelemetry OTLP-compatible span payload
 * suitable for export to Langfuse, Jaeger, or Grafana Tempo.
 */
export function buildOtlpExport(traces: TurnTrace[]) {
  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'heykiro-desktop' } },
            { key: 'telemetry.sdk.language', value: { stringValue: 'rust+typescript' } },
          ],
        },
        scopeSpans: [
          {
            scope: { name: 'heykiro.agent.pipeline', version: '1.0.0' },
            spans: traces.map((trace) => ({
              traceId: trace.id.replace(/[^a-f0-9]/gi, '').padEnd(32, '0').slice(0, 32),
              spanId: trace.id.replace(/[^a-f0-9]/gi, '').padEnd(16, 'a').slice(0, 16),
              name: `turn:${trace.provider}`,
              startTimeUnixNano: String(trace.timestamp * 1_000_000),
              endTimeUnixNano: String((trace.timestamp + trace.totalMs) * 1_000_000),
              attributes: [
                { key: 'ai.provider', value: { stringValue: trace.provider } },
                { key: 'ai.mode', value: { stringValue: trace.mode } },
                { key: 'latency.capture_ms', value: { intValue: trace.captureMs } },
                { key: 'latency.vad_trim_ms', value: { intValue: trace.vadTrimMs } },
                { key: 'latency.whisper_ms', value: { intValue: trace.whisperMs } },
                { key: 'latency.vision_ms', value: { intValue: trace.visionMs } },
                { key: 'grounding.count', value: { intValue: trace.groundingCount } },
                {
                  key: 'mcp.tools',
                  value: { stringValue: trace.mcpToolsCalled.join(',') },
                },
              ],
            })),
          },
        ],
      },
    ],
  };
}
