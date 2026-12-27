import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GripHorizontal,
  ImagePlus,
  Mic,
  MonitorUp,
  Send,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MascotScene, type MascotState } from './MascotScene';
import { PROVIDERS, WALKTHROUGH_SCENARIOS } from '../lib/desktopSamples';
import type { TraceProvider } from '../lib/traces';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  meta?: string;
}

interface ChatDockProps {
  messages: ChatMessage[];
  mascotState: MascotState;
  pointDirection: 'left' | 'right' | null;
  visemeLevel: number;
  customModelUrl: string | null;
  customImageUrl: string | null;
  onUploadMascotImage: (dataUrl: string, fileName: string) => void;
  screenVision: boolean;
  onToggleScreenVision: () => void;
  isSharingScreen: boolean;
  onToggleShareScreen: () => void;
  isTauri: boolean;
  voiceMuted: boolean;
  onToggleVoiceMuted: () => void;
  provider: TraceProvider;
  onProviderChange: (p: TraceProvider) => void;
  isCollapsed: boolean;
  onToggleCollapsed: () => void;
  isRecording: boolean;
  liveTranscript?: string;
  onVoicePressStart: () => void;
  onVoicePressEnd: () => void;
  isBusy: boolean;
  onSubmitPrompt: (text: string) => void;
  onLaunchWalkthrough: (scenarioId: string) => void;
  onOpenInspector: (tab?: 'providers' | 'voice' | 'mcp' | 'traces' | 'avatar' | 'setup') => void;
  mascotGlideTarget: { x: number; y: number } | null;
}

/**
 * Floating, draggable frosted-glass companion dock combining the live 3D or custom-image
 * mascot with a collapsible chat box, See Screen ON/OFF privacy switch, live screen share,
 * Hold-to-Talk mic, and free-tier provider switcher.
 */
export function ChatDock({
  messages,
  mascotState,
  pointDirection,
  visemeLevel,
  customModelUrl,
  customImageUrl,
  onUploadMascotImage,
  screenVision,
  onToggleScreenVision,
  isSharingScreen,
  onToggleShareScreen,
  isTauri,
  voiceMuted,
  onToggleVoiceMuted,
  provider,
  onProviderChange,
  isCollapsed,
  onToggleCollapsed,
  isRecording,
  liveTranscript,
  onVoicePressStart,
  onVoicePressEnd,
  isBusy,
  onSubmitPrompt,
  onLaunchWalkthrough,
  onOpenInspector,
  mascotGlideTarget,
}: ChatDockProps) {
  const [input, setInput] = useState('');
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStateRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isBusy]);

  const handleDragStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, select, input, a, label')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: dragOffset.x,
      origY: dragOffset.y,
    };
  };

  const handleDragMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    const clampedX = Math.max(-window.innerWidth + 420, Math.min(20, dragStateRef.current.origX + dx));
    const clampedY = Math.max(-window.innerHeight + 180, Math.min(20, dragStateRef.current.origY + dy));
    setDragOffset({ x: clampedX, y: clampedY });
  };

  const handleDragEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      dragStateRef.current = null;
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isBusy) return;
    onSubmitPrompt(trimmed);
    setInput('');
  };

  const handleQuickImagePick = (e: ChangeEvent<HTMLInputElement>) => {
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

  const stateLabel =
    mascotState === 'listening'
      ? 'Listening'
      : mascotState === 'thinking'
        ? 'Thinking'
        : mascotState === 'pointing'
          ? 'Guiding'
          : mascotState === 'speaking'
            ? 'Speaking'
            : screenVision
              ? isSharingScreen
                ? 'Watching live screen'
                : 'Watching page'
              : 'Screen off';

  const dockTransform = `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`;

  return (
    <>
      {/* Detached spring-gliding mascot when pointing directly beside a UI element */}
      {mascotGlideTarget && (
        <div
          data-interactive="true"
          data-interactive-label="HeyKiro Mascot"
          className="fixed top-0 left-0 z-40 w-[148px] h-[148px] pointer-events-auto transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
          style={{
            transform: `translate3d(${mascotGlideTarget.x}px, ${mascotGlideTarget.y}px, 0)`,
          }}
        >
          <MascotScene
            state={mascotState}
            pointDirection={pointDirection}
            visemeLevel={visemeLevel}
            customModelUrl={customModelUrl}
            customImageUrl={customImageUrl}
            compact
          />
        </div>
      )}

      {/* Floating Draggable Frosted-Glass Companion Dock */}
      <aside
        aria-label="HeyKiro AI companion dock"
        data-interactive="true"
        data-interactive-label="Companion Dock"
        className="fixed right-5 bottom-16 z-40 flex flex-col items-end w-[min(392px,calc(100vw-24px))] transition-transform duration-150"
        style={{ transform: dockTransform }}
      >
        <div className="w-full rounded-2xl bg-[#0e1520]/82 border border-white/[0.15] shadow-[0_24px_64px_rgba(0,0,0,0.56),inset_0_1px_0_rgba(255,255,255,0.1)] overflow-hidden">
          {/* Frosted Dock Header */}
          <div
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/[0.1] bg-white/[0.04] backdrop-blur-xl cursor-grab active:cursor-grabbing select-none"
          >
            <div className="flex items-center gap-2 min-w-0">
              <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold text-white tracking-tight whitespace-nowrap">
                HeyKiro
              </span>
              <span className="text-slate-500 text-xs">·</span>
              <span
                className={`text-xs truncate whitespace-nowrap ${
                  screenVision ? 'text-sky-300' : 'text-slate-400'
                }`}
                data-testid="mascot-status"
              >
                {stateLabel}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <label
                title="Upload mascot image"
                aria-label="Upload mascot image"
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleQuickImagePick}
                  className="sr-only"
                />
              </label>
              <button
                type="button"
                onClick={onToggleVoiceMuted}
                aria-label={voiceMuted ? 'Unmute spoken responses' : 'Mute spoken responses'}
                title={voiceMuted ? 'Unmute voice' : 'Mute voice'}
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                {voiceMuted ? (
                  <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onOpenInspector('providers')}
                aria-label="Open free-tier providers, voice repos, and settings"
                title="Providers, Voice & Systems"
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onToggleCollapsed}
                aria-expanded={!isCollapsed}
                aria-label={isCollapsed ? 'Expand chat box' : 'Collapse chat box'}
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                {isCollapsed ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Mascot Viewport (clean dark surface sibling — no backdrop-blur over WebGL canvas) */}
          {!mascotGlideTarget && (
            <div className={`relative w-full bg-[#0a0f17]/88 border-b border-white/[0.08] ${isCollapsed ? 'h-[136px]' : 'h-[172px]'}`}>
              <MascotScene
                state={mascotState}
                pointDirection={pointDirection}
                visemeLevel={visemeLevel}
                customModelUrl={customModelUrl}
                customImageUrl={customImageUrl}
              />
            </div>
          )}

          {/* Collapsible Frosted Glass Chat & Controls Body */}
          {!isCollapsed && (
            <div className="bg-white/[0.025] backdrop-blur-xl">
              {/* See Screen ON/OFF privacy bar + optional browser live screen share */}
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-white/[0.08]">
                <button
                  type="button"
                  role="switch"
                  aria-checked={screenVision}
                  data-testid="see-screen-toggle"
                  onClick={onToggleScreenVision}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    screenVision
                      ? 'bg-emerald-500/18 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/25'
                      : 'bg-white/[0.05] border-white/12 text-slate-300 hover:bg-white/[0.1]'
                  }`}
                >
                  {screenVision ? (
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {screenVision ? 'See Screen: ON' : 'See Screen: OFF'}
                </button>

                {!isTauri && screenVision && (
                  <button
                    type="button"
                    onClick={onToggleShareScreen}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isSharingScreen
                        ? 'bg-sky-500/22 border-sky-400/50 text-sky-200'
                        : 'bg-white/[0.05] border-white/12 text-slate-200 hover:bg-white/[0.1]'
                    }`}
                  >
                    <MonitorUp className="w-3.5 h-3.5" aria-hidden="true" />
                    {isSharingScreen ? 'Sharing Live' : 'Share Screen'}
                  </button>
                )}

                {!screenVision && (
                  <span className="text-[11px] text-slate-400 truncate">
                    Private — cannot watch
                  </span>
                )}
              </div>

              {/* Provider switcher row */}
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-white/[0.07]">
                <label className="sr-only" htmlFor="provider-switcher">
                  AI Provider
                </label>
                <select
                  id="provider-switcher"
                  value={provider}
                  onChange={(e) => onProviderChange(e.target.value as TraceProvider)}
                  className="min-w-0 flex-1 rounded-lg bg-[#161e2c]/90 border border-white/14 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-400 cursor-pointer"
                >
                  {PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} — {p.modeLabel}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onOpenInspector('providers')}
                  className="text-[11px] font-medium text-sky-300 hover:text-sky-200 px-1.5 py-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Providers
                </button>
              </div>

              {/* Conversation list with automatic scroll to bottom */}
              <div className="max-h-[215px] overflow-y-auto kiro-scroll px-3.5 py-3 space-y-2.5">
                {messages.length === 0 && !isBusy ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-slate-300/90 leading-relaxed">
                      Ask me anything{screenVision ? ' about your current task or page' : ' in private text mode'}, or hold{' '}
                      <span className="font-mono text-slate-100">Alt+Space</span> to speak.
                    </p>
                    <div className="flex flex-col gap-1.5">
                      {WALKTHROUGH_SCENARIOS.map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => onLaunchWalkthrough(sc.id)}
                          className="text-left rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] px-3 py-2 text-xs text-slate-100 transition-colors cursor-pointer"
                        >
                          {sc.title}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    {messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                          msg.role === 'user'
                            ? 'ml-8 bg-sky-500/20 border border-sky-400/30 text-sky-50'
                            : msg.role === 'error'
                              ? 'bg-rose-950/70 border border-rose-500/40 text-rose-100'
                              : 'mr-4 bg-white/[0.07] border border-white/[0.11] text-slate-100'
                        }`}
                      >
                        <p>{msg.text.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1')}</p>
                        {msg.meta && (
                          <p className="mt-1 text-[10px] font-mono tabular-nums text-slate-300/80">
                            {msg.meta}
                          </p>
                        )}
                      </div>
                    ))}
                    {isBusy && (
                      <div
                        className="mr-8 rounded-xl px-3 py-2 text-xs bg-white/[0.06] border border-white/[0.1] text-slate-300"
                        data-testid="thinking-bubble"
                      >
                        {screenVision ? 'Inspecting your screen & thinking…' : 'Thinking…'}
                      </div>
                    )}
                    <div ref={messagesEndRef} />
                  </>
                )}
              </div>

              {/* Quick walkthrough links when chat already has messages */}
              {messages.length > 0 && (
                <div className="px-3.5 pb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                  {WALKTHROUGH_SCENARIOS.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => onLaunchWalkthrough(sc.id)}
                      className="text-[11px] text-slate-300/80 hover:text-sky-300 underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {sc.title}
                    </button>
                  ))}
                </div>
              )}

              {/* Input bar */}
              <form
                onSubmit={handleSubmit}
                className="flex items-center gap-2 px-3 py-2.5 border-t border-white/[0.1] bg-white/[0.03]"
              >
                <label htmlFor="kiro-chat-input" className="sr-only">
                  Ask HeyKiro
                </label>
                <input
                  id="kiro-chat-input"
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={screenVision ? 'Ask about your screen or task...' : 'Ask anything (screen off)...'}
                  disabled={isBusy}
                  className="flex-1 min-w-0 bg-transparent text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none py-1.5"
                />
                <button
                  type="submit"
                  disabled={isBusy || !input.trim()}
                  aria-label="Send message"
                  className="p-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-slate-700/80 disabled:text-slate-400 text-slate-950 transition-colors cursor-pointer shrink-0"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </form>
            </div>
          )}

          {/* Live interim speech preview while holding mic */}
          {isRecording && (
            <div
              data-testid="live-transcript-bar"
              className="px-3.5 py-2 border-t border-emerald-400/25 bg-emerald-950/55 text-[11px] text-emerald-100 leading-snug"
            >
              {liveTranscript
                ? liveTranscript
                : 'Listening… if you misspeak, just correct yourself and keep talking.'}
            </div>
          )}

          {/* Persistent Hold-to-Talk microphone bar */}
          <div className="flex items-center gap-2 px-3 py-2 border-t border-white/[0.1] bg-[#0a1019]/78 backdrop-blur-xl">
            <button
              type="button"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                onVoicePressStart();
              }}
              onPointerUp={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
                onVoicePressEnd();
              }}
              onPointerCancel={() => {
                if (isRecording) onVoicePressEnd();
              }}
              aria-pressed={isRecording}
              className={`flex-1 inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer select-none whitespace-nowrap ${
                isRecording
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 border border-white/[0.12]'
              }`}
            >
              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              {isRecording ? 'Release to Clean & Send' : 'Hold Mic · Alt+Space'}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
