import { useState, type ChangeEvent } from 'react';
import { Check, Copy, Download, Play, Upload, Volume2, X } from 'lucide-react';
import { BENCHMARK_ROWS, FREE_VOICE_REPOS, MCP_TOOLS, PROVIDERS } from '../lib/desktopSamples';
import { buildOtlpExport, computeTraceSummary, type TraceProvider, type TurnTrace } from '../lib/traces';
import { callMcpToolSafe } from '../lib/tauriBridge';
import { mapCoordToLogicalPixels } from '../lib/spatialParser';
import { speakWithVisemes, type NeuralVoiceName, type VoiceEngine } from '../lib/speechEngine';
import { cleanupVoiceTranscript, type FlowCleanupResult } from '../lib/voiceFlow';
import type { MascotState } from './MascotScene';

export type InspectorTab = 'providers' | 'voice' | 'mcp' | 'traces' | 'avatar' | 'setup';

interface InspectorDrawerProps {
  open: boolean;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;
  traces: TurnTrace[];
  provider: TraceProvider;
  onProviderChange: (p: TraceProvider) => void;
  providerStatus: Record<string, boolean>;
  voiceEngine: VoiceEngine;
  onVoiceEngineChange: (e: VoiceEngine) => void;
  neuralVoice: NeuralVoiceName;
  onNeuralVoiceChange: (v: NeuralVoiceName) => void;
  smartVoiceCleanup: boolean;
  onSmartVoiceCleanupChange: (v: boolean) => void;
  skipSpokenSymbols: boolean;
  onSkipSpokenSymbolsChange: (v: boolean) => void;
  onSendCleanedVoice: (result: FlowCleanupResult) => void;
  onUploadModel: (url: string, fileName: string) => void;
  onClearCustomModel: () => void;
  customModelName: string | null;
  onUploadMascotImage: (dataUrl: string, fileName: string) => void;
  onClearMascotImage: () => void;
  customImageName: string | null;
  mascotState: MascotState;
  onSetMascotState: (state: MascotState) => void;
  ignoringCursor: boolean;
  hoveredTarget: string | null;
  isTauri: boolean;
}

export function InspectorDrawer({
  open,
  activeTab,
  onTabChange,
  onClose,
  traces,
  provider,
  onProviderChange,
  providerStatus,
  voiceEngine,
  onVoiceEngineChange,
  neuralVoice,
  onNeuralVoiceChange,
  smartVoiceCleanup,
  onSmartVoiceCleanupChange,
  skipSpokenSymbols,
  onSkipSpokenSymbolsChange,
  onSendCleanedVoice,
  onUploadModel,
  onClearCustomModel,
  customModelName,
  onUploadMascotImage,
  onClearMascotImage,
  customImageName,
  mascotState,
  onSetMascotState,
  ignoringCursor,
  hoveredTarget,
  isTauri,
}: InspectorDrawerProps) {
  const [mcpOutput, setMcpOutput] = useState<string>('');
  const [runningTool, setRunningTool] = useState<string | null>(null);
  const [dpiSample, setDpiSample] = useState<number>(1.25);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [testingVoice, setTestingVoice] = useState(false);
  const [flowSampleInput, setFlowSampleInput] = useState(
    'um turn on night light wait sorry actually what settings can I see right now'
  );
  const [flowPreview, setFlowPreview] = useState<FlowCleanupResult | null>(null);
  const [cleaningSample, setCleaningSample] = useState(false);

  if (!open) return null;

  const summary = computeTraceSummary(traces);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleRunTool = async (name: string) => {
    setRunningTool(name);
    try {
      const result = await callMcpToolSafe(name);
      setMcpOutput(JSON.stringify(result, null, 2));
    } catch (err) {
      setMcpOutput(JSON.stringify({ error: err instanceof Error ? err.message : 'Tool failed' }, null, 2));
    } finally {
      setRunningTool(null);
    }
  };

  const handleExportOtlp = () => {
    const payload = buildOtlpExport(traces);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'heykiro-otlp-traces.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleModelFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    onUploadModel(url, file.name);
  };

  const handleImageFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUploadMascotImage(reader.result, file.name);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleTestVoice = () => {
    setTestingVoice(true);
    speakWithVisemes(
      'Hey! **I am HeyKiro** — your desktop companion [BOX:10,20,30,40] | ready at `1920 × 1080` 🚀',
      {
        engine: voiceEngine,
        voice: neuralVoice,
        allowSymbols: !skipSpokenSymbols,
        onEnd: () => setTestingVoice(false),
      }
    );
  };

  const handlePreviewFlowCleanup = async (sendAfter = false) => {
    const trimmed = flowSampleInput.trim();
    if (!trimmed) return;
    if (sendAfter && flowPreview && flowPreview.rawText === trimmed && flowPreview.cleanedText) {
      onSendCleanedVoice(flowPreview);
      return;
    }
    setCleaningSample(true);
    try {
      const result = await cleanupVoiceTranscript(trimmed, smartVoiceCleanup);
      setFlowPreview(result);
      if (sendAfter && result.cleanedText) {
        onSendCleanedVoice(result);
      }
    } finally {
      setCleaningSample(false);
    }
  };

  const tabs: { id: InspectorTab; label: string }[] = [
    { id: 'providers', label: 'Free-Tier Providers' },
    { id: 'voice', label: 'Voice Repos' },
    { id: 'avatar', label: 'Mascot & DPI' },
    { id: 'mcp', label: 'MCP Tools' },
    { id: 'traces', label: 'Traces' },
    { id: 'setup', label: 'Windows Setup' },
  ];

  const envSnippet = PROVIDERS.filter((p) => p.envVar)
    .map((p) => `${p.envVar}=""  # ${p.label} — ${p.freeTier}`)
    .join('\n');

  const mappedX = Math.round(mapCoordToLogicalPixels(640, 1920 / 1280, dpiSample));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
      data-interactive="true"
      data-interactive-label="Systems Inspector"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="HeyKiro Systems Inspector"
        className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-2xl kiro-glass overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.1] bg-white/[0.03]">
          <div>
            <h2 className="text-base font-semibold text-white">Systems Inspector</h2>
            <p className="text-xs text-slate-300/80 mt-0.5">
              {isTauri ? 'Native Tauri v2 host' : 'Browser preview mode'} · Cursor pass-through:{' '}
              {ignoringCursor ? 'Active' : `Interactive (${hoveredTarget ?? 'Dock'})`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tab strip */}
        <div className="flex items-center gap-1 px-5 py-2.5 border-b border-white/[0.08] bg-white/[0.02] overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'bg-sky-500/22 text-sky-200 border border-sky-400/35'
                  : 'text-slate-300/85 hover:text-white border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto kiro-scroll p-5 space-y-5 text-sm">
          {activeTab === 'providers' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.1] p-4 space-y-1.5">
                <h3 className="text-sm font-semibold text-white">Free-Tier AI Providers</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  To keep API keys secure, secrets are managed outside the browser UI. In AI Studio add any provider key below in{' '}
                  <span className="font-medium text-white">Settings &gt; Secrets</span> (or your local{' '}
                  <span className="font-mono text-sky-300">.env</span> file on Windows), and the server proxy automatically routes requests to it.
                </p>
              </div>

              <div className="divide-y divide-white/[0.08] border border-white/[0.1] rounded-xl overflow-hidden bg-white/[0.02]">
                {PROVIDERS.map((p) => {
                  const isReady = p.envVar ? Boolean(providerStatus[p.id]) : true;
                  const isSelected = provider === p.id;
                  return (
                    <div key={p.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-white">{p.label}</span>
                          <span className="text-[11px] text-slate-400">· {p.vendor}</span>
                          <span className="text-[11px] text-slate-400">· {p.avgLatencyHint}</span>
                        </div>
                        <p className="text-xs text-slate-300/85">{p.freeTier}</p>
                        <p className="text-[11px] font-mono text-slate-400">
                          {p.envVar ? `${p.envVar} · ${isReady ? 'Configured in Secrets' : 'Not set yet'}` : 'Local self-hosted · No API key needed'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onProviderChange(p.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          isSelected
                            ? 'bg-sky-500 text-slate-950 border-sky-400'
                            : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/12 text-slate-100'
                        }`}
                      >
                        {isSelected ? 'Selected' : 'Use Provider'}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200">Windows .env template for all free tiers</span>
                  <button
                    type="button"
                    onClick={() => handleCopy('env-all', envSnippet)}
                    className="inline-flex items-center gap-1.5 text-xs text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    {copiedId === 'env-all' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedId === 'env-all' ? 'Copied' : 'Copy .env template'}
                  </button>
                </div>
                <pre className="rounded-xl bg-[#090d14]/80 border border-white/[0.08] p-3.5 text-[11px] font-mono text-slate-300 overflow-x-auto">
                  {envSnippet}
                </pre>
              </div>
            </div>
          )}

          {activeTab === 'voice' && (
            <div className="space-y-5">
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.1] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Active Voice Engine</h3>
                    <p className="text-xs text-slate-300/85">
                      Use natural neural speech instead of the generic built-in browser synthesizer.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleTestVoice}
                    disabled={testingVoice}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-xs px-3.5 py-2 cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {testingVoice ? 'Speaking…' : 'Test Voice'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'neural', label: 'Neural Voice (Default)' },
                      { id: 'kokoro', label: 'Kokoro-82M Local (Free Repo)' },
                      { id: 'browser', label: 'Browser Natural Fallback' },
                    ] as { id: VoiceEngine; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onVoiceEngineChange(opt.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        voiceEngine === opt.id
                          ? 'bg-sky-500/22 border-sky-400/45 text-sky-200'
                          : 'bg-white/[0.05] border-white/12 text-slate-200 hover:bg-white/[0.1]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {voiceEngine === 'neural' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-xs text-slate-400">Voice style:</span>
                    {(['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'] as NeuralVoiceName[]).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => onNeuralVoiceChange(v)}
                        className={`px-2.5 py-1 rounded-md text-xs border cursor-pointer ${
                          neuralVoice === v
                            ? 'bg-white/15 border-white/30 text-white'
                            : 'bg-transparent border-white/10 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-white/[0.04] border border-white/[0.1] p-4 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">Wispr Flow Voice Rules</h3>
                  <p className="text-xs text-slate-300/85">
                    Keep spoken replies clean and automatically remove mistakes when you correct yourself mid-sentence.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-slate-100">Auto-remove speech mistakes & fillers</p>
                      <p className="text-[11px] text-slate-400">
                        Drops mistaken phrases after &ldquo;wait no&rdquo;, &ldquo;actually&rdquo;, &ldquo;I mean&rdquo;, or &ldquo;scratch that&rdquo; before sending.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={smartVoiceCleanup}
                      aria-label="Toggle auto-remove speech mistakes"
                      onClick={() => onSmartVoiceCleanupChange(!smartVoiceCleanup)}
                      className={`px-3 py-1 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                        smartVoiceCleanup
                          ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                          : 'bg-white/[0.05] border-white/12 text-slate-300'
                      }`}
                    >
                      {smartVoiceCleanup ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-slate-100">Skip symbols & extra spaces in speech</p>
                      <p className="text-[11px] text-slate-400">
                        Never pronounces markdown, slashes, brackets, or spaces unless you explicitly ask for them.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={skipSpokenSymbols}
                      aria-label="Toggle skip symbols in speech"
                      onClick={() => onSkipSpokenSymbolsChange(!skipSpokenSymbols)}
                      className={`px-3 py-1 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                        skipSpokenSymbols
                          ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                          : 'bg-white/[0.05] border-white/12 text-slate-300'
                      }`}
                    >
                      {skipSpokenSymbols ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>

                <div className="pt-2 border-t border-white/[0.08] space-y-2">
                  <label htmlFor="flow-test-input" className="text-xs font-medium text-slate-200 block">
                    Try Self-Correction
                  </label>
                  <input
                    id="flow-test-input"
                    type="text"
                    value={flowSampleInput}
                    onChange={(e) => setFlowSampleInput(e.target.value)}
                    placeholder="Say a mistake and correct it..."
                    className="w-full rounded-lg bg-[#090d14]/80 border border-white/[0.12] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePreviewFlowCleanup(false)}
                      disabled={cleaningSample || !flowSampleInput.trim()}
                      className="rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/12 px-3 py-1.5 text-xs font-medium text-slate-100 cursor-pointer disabled:opacity-50"
                    >
                      {cleaningSample ? 'Cleaning…' : 'Preview Cleanup'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePreviewFlowCleanup(true)}
                      disabled={cleaningSample || !flowSampleInput.trim()}
                      className="rounded-lg bg-sky-500 hover:bg-sky-400 px-3 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer disabled:opacity-50"
                    >
                      Clean & Send to HeyKiro
                    </button>
                  </div>
                  {flowPreview && (
                    <div
                      data-testid="flow-preview-result"
                      className="rounded-lg bg-emerald-950/45 border border-emerald-400/30 p-3 space-y-1 text-xs"
                    >
                      <p className="text-emerald-100 font-medium">
                        Final message: {flowPreview.cleanedText}
                      </p>
                      <p className="text-[11px] text-emerald-200/75">
                        {flowPreview.hadCorrection
                          ? `Removed mistake (${flowPreview.removedSummary || 'self-correction'}) · ${flowPreview.engine === 'ai' ? 'AI cleanup' : 'Local cleanup'}`
                          : 'No mistake detected · sent unchanged'}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-white">Best Free Open-Source Voice Repos (Windows)</h3>
                <div className="space-y-2.5">
                  {FREE_VOICE_REPOS.map((repo) => (
                    <div key={repo.id} className="rounded-xl bg-white/[0.03] border border-white/[0.09] p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-white">{repo.name}</span>
                          <span className="text-[11px] text-sky-300">· {repo.role}</span>
                          <span className="text-[11px] text-slate-400">· {repo.license}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(repo.id, repo.windowsCmd)}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                        >
                          {copiedId === repo.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          {copiedId === repo.id ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <p className="text-xs text-slate-300/85">{repo.summary}</p>
                      <pre className="rounded-lg bg-[#090d14]/80 border border-white/[0.07] px-3 py-2 text-[11px] font-mono text-slate-300 overflow-x-auto">
                        {repo.windowsCmd}
                      </pre>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'avatar' && (
            <div className="space-y-5">
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.1] p-4 space-y-3">
                <h3 className="text-sm font-semibold text-white">Custom Mascot Image (.png / .jpg / .webp / .gif)</h3>
                <p className="text-xs text-slate-300/85">
                  Upload any mascot image to replace the default 3D robot. It floats, reacts to your voice while speaking, and glides beside UI highlights automatically.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs px-3.5 py-2 cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    Choose Mascot Image
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageFileChange}
                      className="sr-only"
                    />
                  </label>
                  {customImageName && (
                    <button
                      type="button"
                      onClick={onClearMascotImage}
                      className="text-xs text-slate-300 hover:text-white underline underline-offset-4 cursor-pointer"
                    >
                      Switch back to 3D Kiro ({customImageName})
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-xl bg-white/[0.03] border border-white/[0.09] p-4 space-y-3">
                <h3 className="text-sm font-semibold text-white">Load Custom 3D .glb or .vrm Avatar</h3>
                <p className="text-xs text-slate-300/85">
                  Supports Ready Player Me <span className="font-mono text-slate-200">.glb</span> models and{' '}
                  <span className="font-mono text-slate-200">@pixiv/three-vrm</span> avatars with automatic lip-sync expression mapping.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 rounded-lg bg-white/10 hover:bg-white/16 border border-white/15 text-white font-medium text-xs px-3.5 py-2 cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    Choose .glb / .vrm file
                    <input
                      type="file"
                      accept=".glb,.gltf,.vrm"
                      onChange={handleModelFileChange}
                      className="sr-only"
                    />
                  </label>
                  {customModelName && (
                    <button
                      type="button"
                      onClick={onClearCustomModel}
                      className="text-xs text-slate-300 hover:text-white underline underline-offset-4 cursor-pointer"
                    >
                      Reset 3D model ({customModelName})
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-white">Preview Mascot Animation State</h3>
                <div className="flex flex-wrap gap-2">
                  {(['idle', 'listening', 'thinking', 'pointing', 'speaking'] as MascotState[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => onSetMascotState(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize border transition-colors cursor-pointer ${
                        mascotState === st
                          ? 'bg-sky-500/22 border-sky-400/45 text-sky-200'
                          : 'bg-white/[0.05] border-white/12 text-slate-200 hover:bg-white/[0.1]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-white/[0.03] border border-white/[0.09] p-4 space-y-3">
                <h3 className="text-sm font-semibold text-white">Windows DPI Mapping Check</h3>
                <p className="text-xs text-slate-300 font-mono">
                  logicalCoord = (coord × scale_factor) / window.devicePixelRatio
                </p>
                <div className="flex items-center gap-2">
                  {[1.0, 1.25, 1.5].map((dpr) => (
                    <button
                      key={dpr}
                      type="button"
                      onClick={() => setDpiSample(dpr)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono tabular-nums border cursor-pointer ${
                        dpiSample === dpr
                          ? 'bg-sky-500/22 border-sky-400/45 text-sky-200'
                          : 'bg-white/[0.05] border-white/12 text-slate-200'
                      }`}
                    >
                      {Math.round(dpr * 100)}% DPI
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-200 font-mono tabular-nums">
                  1920px capture downscaled to 1280px (scale_factor = 1.50): x = 640 → {mappedX} logical CSS px
                </p>
              </div>
            </div>
          )}

          {activeTab === 'mcp' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-300 leading-relaxed">
                Embedded Model Context Protocol (<span className="font-mono text-white">rmcp</span>) tool registry exposed by the Rust backend so frontier vision models and local UI-TARS agents share standardized JSON-RPC tools.
              </p>
              <div className="divide-y divide-white/[0.08] border border-white/[0.1] rounded-xl overflow-hidden bg-white/[0.02]">
                {MCP_TOOLS.map((tool) => (
                  <div key={tool.name} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-medium text-sky-300">{tool.name}</span>
                        <span className="text-[11px] text-slate-400 font-mono">{tool.rustModule}</span>
                      </div>
                      <p className="text-xs text-slate-300/85">{tool.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRunTool(tool.name)}
                      disabled={runningTool === tool.name}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/12 px-3 py-1.5 text-xs font-medium text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3 h-3" aria-hidden="true" />
                      {runningTool === tool.name ? 'Running...' : 'Test Call'}
                    </button>
                  </div>
                ))}
              </div>

              {mcpOutput && (
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-slate-200">Tool Output</span>
                  <pre className="rounded-xl bg-[#090d14]/80 border border-white/[0.08] p-3.5 text-[11px] font-mono text-slate-200 overflow-x-auto max-h-52">
                    {mcpOutput}
                  </pre>
                </div>
              )}
            </div>
          )}

          {activeTab === 'traces' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">OpenTelemetry & Langfuse Traces</h3>
                  <p className="text-xs text-slate-300/85">Session turn latencies across capture, Silero VAD, Whisper, and grounding.</p>
                </div>
                <button
                  type="button"
                  onClick={handleExportOtlp}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 px-3 py-1.5 text-xs font-medium text-sky-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Export OTLP JSON
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Recorded Turns', value: String(summary.totalTurns) },
                  { label: 'Avg Vision', value: `${summary.avgVisionMs} ms` },
                  { label: 'p95 Vision', value: `${summary.p95VisionMs} ms` },
                  {
                    label: 'Grounding Accuracy',
                    value: summary.avgGroundingAccuracyPct !== null ? `${summary.avgGroundingAccuracyPct}%` : 'N/A',
                  },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-xl bg-white/[0.04] border border-white/[0.09] p-3.5">
                    <span className="text-[11px] text-slate-300/80 block">{stat.label}</span>
                    <span className="text-lg font-semibold font-mono tabular-nums text-white mt-1 block">
                      {stat.value}
                    </span>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto border border-white/[0.1] rounded-xl bg-white/[0.02]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-white/[0.04] text-slate-300 border-b border-white/[0.08]">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Query</th>
                      <th className="py-2.5 px-3 font-medium">Provider</th>
                      <th className="py-2.5 px-3 font-medium text-right">Capture</th>
                      <th className="py-2.5 px-3 font-medium text-right">Whisper</th>
                      <th className="py-2.5 px-3 font-medium text-right">Vision</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-slate-200">
                    {traces.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 px-3 max-w-[220px] truncate">{t.query}</td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-sky-300">{t.provider}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{t.captureMs} ms</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {t.whisperMs > 0 ? `${t.whisperMs} ms` : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{t.visionMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-white">Reference Windows Latency Benchmarks</h3>
                <div className="overflow-x-auto border border-white/[0.1] rounded-xl bg-white/[0.02]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-white/[0.04] text-slate-300 border-b border-white/[0.08]">
                      <tr>
                        <th className="py-2 px-3 font-medium">Pipeline Stage</th>
                        <th className="py-2 px-3 font-medium">Implementation</th>
                        <th className="py-2 px-3 font-medium text-right">p50</th>
                        <th className="py-2 px-3 font-medium text-right">p95</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] text-slate-200">
                      {BENCHMARK_ROWS.map((row) => (
                        <tr key={row.stage}>
                          <td className="py-2 px-3 text-white">{row.stage}</td>
                          <td className="py-2 px-3 font-mono text-[11px] text-slate-300/85">{row.impl}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{row.p50}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{row.p95}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'setup' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-white">1. Install Windows Build Prerequisites</h3>
                <pre className="rounded-xl bg-[#090d14]/80 border border-white/[0.08] p-3.5 text-[11px] font-mono text-slate-200 overflow-x-auto">
{`winget install Kitware.CMake
winget install LLVM.LLVM
winget install Rustlang.Rustup
winget install LunarG.VulkanSDK   # Optional for whisper-rs Vulkan GPU acceleration`}
                </pre>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-white">2. Download Local Whisper Model</h3>
                <pre className="rounded-xl bg-[#090d14]/80 border border-white/[0.08] p-3.5 text-[11px] font-mono text-slate-200 overflow-x-auto">
{`mkdir models
curl.exe -L -o models/ggml-base.en.bin \`
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin`}
                </pre>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-white">3. Optional: Launch Free Local Kokoro-82M Neural Voice</h3>
                <pre className="rounded-xl bg-[#090d14]/80 border border-white/[0.08] p-3.5 text-[11px] font-mono text-slate-200 overflow-x-auto">
{`docker run -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest`}
                </pre>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-white">4. Launch Tauri v2 Transparent Overlay</h3>
                <pre className="rounded-xl bg-[#090d14]/80 border border-white/[0.08] p-3.5 text-[11px] font-mono text-slate-200 overflow-x-auto">
{`npm install
npm run tauri dev          # Default: vulkan GPU feature enabled`}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
