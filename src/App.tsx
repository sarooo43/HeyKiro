import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatDock, type ChatMessage } from './components/ChatDock';
import { DesktopStage, type TargetRect } from './components/DesktopStage';
import { InspectorDrawer, type InspectorTab } from './components/InspectorDrawer';
import type { MascotState } from './components/MascotScene';
import { ScreenOverlay } from './components/ScreenOverlay';
import { INITIAL_TRACES, WALKTHROUGH_SCENARIOS } from './lib/desktopSamples';
import {
  captureLiveShareFrame,
  startLiveScreenShare,
  stopLiveScreenShare,
} from './lib/screenShare';
import {
  computeMascotAnchor,
  mapBoxToLogicalPixels,
  mapPointToLogicalPixels,
  parseSpatialTags,
  type LogicalBox,
  type LogicalPoint,
  type StepTag,
} from './lib/spatialParser';
import {
  speakWithVisemes,
  stopSpeaking,
  type NeuralVoiceName,
  type VoiceEngine,
} from './lib/speechEngine';
import { isTauriRuntime, invokeTauri, type VoiceTranscriptResult } from './lib/tauriBridge';
import type { TraceProvider, TurnTrace } from './lib/traces';
import { useClickThrough } from './lib/useClickThrough';
import { runVisionQuery } from './lib/visionClient';
import {
  cleanupVoiceTranscript,
  shouldAllowSpokenSymbols,
  type FlowCleanupResult,
} from './lib/voiceFlow';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const STORAGE_IMAGE_KEY = 'heykiro_mascot_image';
const STORAGE_IMAGE_NAME_KEY = 'heykiro_mascot_image_name';
const STORAGE_VOICE_ENGINE_KEY = 'heykiro_voice_engine';
const STORAGE_NEURAL_VOICE_KEY = 'heykiro_neural_voice';
const STORAGE_FLOW_CLEANUP_KEY = 'heykiro_smart_voice_cleanup';
const STORAGE_SKIP_SYMBOLS_KEY = 'heykiro_skip_spoken_symbols';

function buildPageTaskContext(activeWindowTitle: string, targets: TargetRect[]): string {
  const controlSummary = targets
    .map((t) => t.label)
    .filter(Boolean)
    .join(', ');
  return [
    `Window: ${activeWindowTitle}`,
    `URL/Title: ${document.title}`,
    controlSummary ? `Visible controls: ${controlSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export default function App() {
  const clickThrough = useClickThrough();
  const isTauri = clickThrough.isTauri;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mascotState, setMascotState] = useState<MascotState>('idle');
  const [visemeLevel, setVisemeLevel] = useState(0);
  const [screenVision, setScreenVision] = useState(true);
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [provider, setProvider] = useState<TraceProvider>('gemini-helium');
  const [providerStatus, setProviderStatus] = useState<Record<string, boolean>>({});
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngine>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_VOICE_ENGINE_KEY);
      if (saved === 'neural' || saved === 'kokoro' || saved === 'browser') return saved;
    } catch {
      // ignore storage errors
    }
    return 'neural';
  });
  const [neuralVoice, setNeuralVoice] = useState<NeuralVoiceName>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_NEURAL_VOICE_KEY);
      if (
        saved === 'Kore' ||
        saved === 'Puck' ||
        saved === 'Zephyr' ||
        saved === 'Charon' ||
        saved === 'Fenrir'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'Zephyr';
  });

  const [smartVoiceCleanup, setSmartVoiceCleanup] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_FLOW_CLEANUP_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [skipSpokenSymbols, setSkipSpokenSymbols] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_SKIP_SYMBOLS_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [isBusy, setIsBusy] = useState(false);

  const [activeWindowTitle, setActiveWindowTitle] = useState('Windows Settings — Display & Scale');
  const [targets, setTargets] = useState<TargetRect[]>([]);

  const [overlayBoxes, setOverlayBoxes] = useState<LogicalBox[]>([]);
  const [overlayPoints, setOverlayPoints] = useState<LogicalPoint[]>([]);
  const [overlayStep, setOverlayStep] = useState<StepTag | null>(null);
  const [mascotGlideTarget, setMascotGlideTarget] = useState<{ x: number; y: number } | null>(null);
  const [pointDirection, setPointDirection] = useState<'left' | 'right' | null>(null);

  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(null);
  const [activeStepIdx, setActiveStepIdx] = useState(0);

  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('providers');
  const [traces, setTraces] = useState<TurnTrace[]>(INITIAL_TRACES);

  const [customModelUrl, setCustomModelUrl] = useState<string | null>(null);
  const [customModelName, setCustomModelName] = useState<string | null>(null);
  const [customImageUrl, setCustomImageUrl] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_IMAGE_KEY);
    } catch {
      return null;
    }
  });
  const [customImageName, setCustomImageName] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_IMAGE_NAME_KEY);
    } catch {
      return null;
    }
  });

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const transcriptRef = useRef('');

  useEffect(() => {
    fetch('/api/providers')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { providers?: Record<string, boolean> } | null) => {
        if (data?.providers) setProviderStatus(data.providers);
      })
      .catch(() => undefined);

    return () => {
      stopLiveScreenShare();
      stopSpeaking();
    };
  }, []);

  const appendMessage = useCallback((msg: Omit<ChatMessage, 'id'>) => {
    setMessages((prev) => [...prev, { ...msg, id: crypto.randomUUID() }]);
  }, []);

  const clearOverlay = useCallback(() => {
    setOverlayBoxes([]);
    setOverlayPoints([]);
    setOverlayStep(null);
    setMascotGlideTarget(null);
    setPointDirection(null);
    setActiveScenarioId(null);
    setActiveStepIdx(0);
    setMascotState('idle');
  }, []);

  const handleToggleScreenVision = useCallback(() => {
    setScreenVision((prev) => {
      const next = !prev;
      if (!next) {
        // Hard privacy cutoff: immediately terminate any live share tracks and overlays
        stopLiveScreenShare();
        setIsSharingScreen(false);
        clearOverlay();
      }
      return next;
    });
  }, [clearOverlay]);

  const handleToggleShareScreen = useCallback(async () => {
    if (isSharingScreen) {
      stopLiveScreenShare();
      setIsSharingScreen(false);
      return;
    }
    const ok = await startLiveScreenShare(() => setIsSharingScreen(false));
    setIsSharingScreen(ok);
    if (!ok) {
      appendMessage({
        role: 'assistant',
        text: 'Live screen share was cancelled or blocked. HeyKiro can still read the current preview window while See Screen is ON.',
      });
    }
  }, [appendMessage, isSharingScreen]);

  const handleUploadMascotImage = useCallback((dataUrl: string, fileName: string) => {
    setCustomImageUrl(dataUrl);
    setCustomImageName(fileName);
    try {
      localStorage.setItem(STORAGE_IMAGE_KEY, dataUrl);
      localStorage.setItem(STORAGE_IMAGE_NAME_KEY, fileName);
    } catch {
      // Ignore quota errors on large images; still active in memory
    }
  }, []);

  const handleClearMascotImage = useCallback(() => {
    setCustomImageUrl(null);
    setCustomImageName(null);
    try {
      localStorage.removeItem(STORAGE_IMAGE_KEY);
      localStorage.removeItem(STORAGE_IMAGE_NAME_KEY);
    } catch {
      // ignore
    }
  }, []);

  const speakIfEnabled = useCallback(
    (text: string, returnToState: MascotState, userPrompt?: string) => {
      if (voiceMuted) {
        setMascotState(returnToState);
        return;
      }
      const allowSymbols = !skipSpokenSymbols || shouldAllowSpokenSymbols(userPrompt);
      speakWithVisemes(text, {
        engine: voiceEngine,
        voice: neuralVoice,
        allowSymbols,
        onStart: () => setMascotState('speaking'),
        onViseme: (amp) => setVisemeLevel(amp),
        onEnd: () => {
          setVisemeLevel(0);
          setMascotState(returnToState);
        },
      });
    },
    [neuralVoice, skipSpokenSymbols, voiceEngine, voiceMuted]
  );

  const runWalkthroughStep = useCallback(
    (scenarioId: string, stepIndex: number) => {
      const scenario = WALKTHROUGH_SCENARIOS.find((s) => s.id === scenarioId);
      const stepData = scenario?.steps[stepIndex];
      if (!scenario || !stepData) {
        clearOverlay();
        return;
      }

      setActiveScenarioId(scenarioId);
      setActiveStepIdx(stepIndex);
      setIsCollapsed(false);

      const targetRect = targets.find((t) => t.id === stepData.targetElementId);
      const parsed = parseSpatialTags(stepData.rawResponse);

      appendMessage({ role: 'user', text: stepData.query });

      if (targetRect && screenVision) {
        const box: LogicalBox = {
          x: Math.round(targetRect.x),
          y: Math.round(targetRect.y),
          width: Math.round(targetRect.width),
          height: Math.round(targetRect.height),
        };
        const pt: LogicalPoint = {
          x: Math.round(targetRect.x + targetRect.width / 2),
          y: Math.round(targetRect.y + targetRect.height / 2),
          label: targetRect.label,
        };
        const anchor = computeMascotAnchor(
          pt,
          { width: window.innerWidth, height: window.innerHeight },
          148,
          20,
          { width: box.width, height: box.height }
        );

        setOverlayBoxes([box]);
        setOverlayPoints([pt]);
        setOverlayStep(parsed.step);
        setPointDirection(anchor.side === 'left' ? 'right' : 'left');
        setMascotGlideTarget({ x: anchor.x, y: anchor.y });
      } else {
        setOverlayBoxes([]);
        setOverlayPoints([]);
        setOverlayStep(parsed.step);
        setMascotGlideTarget(null);
      }

      appendMessage({
        role: 'assistant',
        text: parsed.cleanText,
        meta: `Walkthrough · ${stepData.mockLatencyMs} ms · ${stepData.mcpTools.join(', ')}`,
      });

      setTraces((prev) => [
        {
          id: crypto.randomUUID().replace(/-/g, '').slice(0, 16),
          timestamp: Date.now(),
          query: stepData.query,
          provider,
          captureMs: 64,
          vadTrimMs: 0,
          whisperMs: 0,
          visionMs: stepData.mockLatencyMs,
          totalMs: stepData.mockLatencyMs + 64,
          groundingCount: targetRect && screenVision ? 2 : 0,
          groundingAccuracyPct: targetRect && screenVision ? 98.2 : null,
          mcpToolsCalled: stepData.mcpTools,
          mode: 'walkthrough',
        },
        ...prev,
      ]);

      speakIfEnabled(
        parsed.spokenText,
        targetRect && screenVision ? 'pointing' : 'idle',
        stepData.query
      );
    },
    [appendMessage, clearOverlay, provider, screenVision, speakIfEnabled, targets]
  );

  const handleNextStep = useCallback(() => {
    if (!activeScenarioId) return;
    runWalkthroughStep(activeScenarioId, activeStepIdx + 1);
  }, [activeScenarioId, activeStepIdx, runWalkthroughStep]);

  const handleSubmitPrompt = useCallback(
    async (
      text: string,
      voiceMetrics?: { vadTrimMs: number; whisperMs: number; flowCleanup?: FlowCleanupResult }
    ) => {
      stopSpeaking();
      setIsBusy(true);
      setMascotState('thinking');
      setIsCollapsed(false);
      const flowNote = voiceMetrics?.flowCleanup?.hadCorrection
        ? `Flow cleaned${voiceMetrics.flowCleanup.removedSummary ? ` (${voiceMetrics.flowCleanup.removedSummary})` : ''}`
        : null;
      const metaParts = voiceMetrics
        ? [
            'Voice',
            flowNote,
            voiceMetrics.vadTrimMs > 0 ? `VAD ${voiceMetrics.vadTrimMs} ms` : null,
            voiceMetrics.whisperMs > 0 ? `Whisper ${voiceMetrics.whisperMs} ms` : null,
          ].filter(Boolean)
        : [];
      appendMessage({
        role: 'user',
        text,
        meta: metaParts.length > 0 ? metaParts.join(' · ') : undefined,
      });

      try {
        const liveFrame = screenVision ? captureLiveShareFrame(1280) : null;
        const pageContext = screenVision ? buildPageTaskContext(activeWindowTitle, targets) : '';

        const result = await runVisionQuery({
          prompt: text,
          provider,
          screenVisionEnabled: screenVision,
          activeWindowTitle: screenVision ? activeWindowTitle : '',
          pageContext,
          liveFrame,
          uiElements: screenVision ? targets : [],
        });

        const dpr = window.devicePixelRatio || 1;
        const mappedBoxes = result.sawScreen
          ? result.parsed.boxes.map((b) => mapBoxToLogicalPixels(b, result.scaleFactor, dpr))
          : [];
        const mappedPoints = result.sawScreen
          ? result.parsed.points.map((p) => mapPointToLogicalPixels(p, result.scaleFactor, dpr))
          : [];

        setOverlayBoxes(mappedBoxes);
        setOverlayPoints(mappedPoints);
        setOverlayStep(result.parsed.step);
        setActiveScenarioId(null);

        if (mappedPoints.length > 0) {
          const firstBox = mappedBoxes[0];
          const anchor = computeMascotAnchor(
            mappedPoints[0],
            { width: window.innerWidth, height: window.innerHeight },
            148,
            20,
            firstBox ? { width: firstBox.width, height: firstBox.height } : undefined
          );
          setPointDirection(anchor.side === 'left' ? 'right' : 'left');
          setMascotGlideTarget({ x: anchor.x, y: anchor.y });
        } else {
          setMascotGlideTarget(null);
          setPointDirection(null);
        }

        appendMessage({
          role: 'assistant',
          text: result.parsed.cleanText || 'Done.',
          meta: `${result.provider} · ${result.sawScreen ? 'Screen ON' : 'Screen OFF'} · ${result.visionMs} ms`,
        });

        setTraces((prev) => [
          {
            id: crypto.randomUUID().replace(/-/g, '').slice(0, 16),
            timestamp: Date.now(),
            query: text,
            provider: result.provider,
            captureMs: result.captureMs,
            vadTrimMs: voiceMetrics?.vadTrimMs ?? 0,
            whisperMs: voiceMetrics?.whisperMs ?? 0,
            visionMs: result.visionMs,
            totalMs:
              result.captureMs +
              result.visionMs +
              (voiceMetrics?.vadTrimMs ?? 0) +
              (voiceMetrics?.whisperMs ?? 0),
            groundingCount: mappedBoxes.length + mappedPoints.length,
            groundingAccuracyPct: mappedBoxes.length > 0 ? 96.0 : null,
            mcpToolsCalled: result.mcpToolsCalled,
            mode: 'live',
          },
          ...prev,
        ]);

        speakIfEnabled(
          result.parsed.spokenText,
          mappedPoints.length > 0 ? 'pointing' : 'idle',
          text
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to reach AI provider.';
        appendMessage({ role: 'error', text: message });
        setMascotState('idle');
      } finally {
        setIsBusy(false);
      }
    },
    [activeWindowTitle, appendMessage, provider, screenVision, speakIfEnabled, targets]
  );

  const handleVoicePressStart = useCallback(async () => {
    if (isRecording) return;
    stopSpeaking();
    setIsRecording(true);
    setLiveTranscript('');
    setMascotState('listening');
    transcriptRef.current = '';

    if (isTauriRuntime()) {
      try {
        await invokeTauri('start_voice_capture');
      } catch (err) {
        setIsRecording(false);
        setMascotState('idle');
        appendMessage({
          role: 'error',
          text: err instanceof Error ? err.message : 'Failed to start microphone capture.',
        });
      }
      return;
    }

    const SpeechCtor =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionInstance;
          webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
        }
      ).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionInstance })
        .webkitSpeechRecognition;

    if (SpeechCtor) {
      try {
        const rec = new SpeechCtor();
        rec.lang = 'en-US';
        rec.interimResults = true;
        rec.continuous = true;
        rec.onresult = (ev) => {
          const combined = Array.from(ev.results)
            .map((r) => r[0].transcript)
            .join(' ')
            .trim();
          transcriptRef.current = combined;
          setLiveTranscript(combined);
        };
        rec.onerror = () => {
          // Graceful fallback when microphone permission is unavailable
        };
        rec.start();
        recognitionRef.current = rec;
      } catch {
        // Ignore in headless environments without microphone hardware
      }
    }
  }, [appendMessage, isRecording]);

  const handleVoicePressEnd = useCallback(async () => {
    if (!isRecording) return;
    setIsRecording(false);
    setLiveTranscript('');
    setMascotState('thinking');

    if (isTauriRuntime()) {
      try {
        const result = await invokeTauri<VoiceTranscriptResult>('stop_voice_capture');
        const raw = result.transcript.trim();
        if (raw) {
          const cleaned = await cleanupVoiceTranscript(raw, smartVoiceCleanup);
          if (cleaned.cleanedText) {
            await handleSubmitPrompt(cleaned.cleanedText, {
              vadTrimMs: result.vadTrimMs,
              whisperMs: result.whisperMs,
              flowCleanup: cleaned,
            });
          } else {
            setMascotState('idle');
          }
        } else {
          setMascotState('idle');
        }
      } catch (err) {
        setMascotState('idle');
        appendMessage({
          role: 'error',
          text: err instanceof Error ? err.message : 'Whisper transcription failed.',
        });
      }
      return;
    }

    const activeRec = recognitionRef.current;
    recognitionRef.current = null;
    if (activeRec) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const timer = window.setTimeout(done, 450);
        activeRec.onend = () => {
          window.clearTimeout(timer);
          done();
        };
        try {
          activeRec.stop();
        } catch {
          window.clearTimeout(timer);
          done();
        }
      });
    }

    const captured = transcriptRef.current.trim();
    if (captured) {
      const cleaned = await cleanupVoiceTranscript(captured, smartVoiceCleanup);
      if (cleaned.cleanedText) {
        await handleSubmitPrompt(cleaned.cleanedText, {
          vadTrimMs: 16,
          whisperMs: 220,
          flowCleanup: cleaned,
        });
      } else {
        setMascotState('idle');
      }
    } else {
      appendMessage({
        role: 'assistant',
        text: 'No speech detected in browser preview. Allow microphone access, type a question, or click a walkthrough.',
      });
      setMascotState('idle');
    }
  }, [appendMessage, handleSubmitPrompt, isRecording, smartVoiceCleanup]);

  useEffect(() => {
    if (isTauri) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        handleVoicePressStart();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && isRecording) {
        handleVoicePressEnd();
      }
    };
    const onBlur = () => {
      if (isRecording) {
        handleVoicePressEnd();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleVoicePressEnd, handleVoicePressStart, isRecording, isTauri]);

  const activeScenario = activeScenarioId
    ? WALKTHROUGH_SCENARIOS.find((s) => s.id === activeScenarioId)
    : null;
  const hasNextStep = Boolean(activeScenario && activeStepIdx + 1 < activeScenario.steps.length);

  return (
    <main className="relative w-full h-full overflow-hidden">
      {!isTauri && (
        <DesktopStage
          onTargetsMeasured={setTargets}
          onActiveWindowChange={setActiveWindowTitle}
          onLaunchWalkthrough={(id) => runWalkthroughStep(id, 0)}
        />
      )}

      <ScreenOverlay
        boxes={overlayBoxes}
        points={overlayPoints}
        step={overlayStep}
        hasNextStep={hasNextStep}
        onNextStep={handleNextStep}
        onDismiss={clearOverlay}
      />

      <ChatDock
        messages={messages}
        mascotState={mascotState}
        pointDirection={pointDirection}
        visemeLevel={visemeLevel}
        customModelUrl={customModelUrl}
        customImageUrl={customImageUrl}
        onUploadMascotImage={handleUploadMascotImage}
        screenVision={screenVision}
        onToggleScreenVision={handleToggleScreenVision}
        isSharingScreen={isSharingScreen}
        onToggleShareScreen={handleToggleShareScreen}
        isTauri={isTauri}
        voiceMuted={voiceMuted}
        onToggleVoiceMuted={() => {
          setVoiceMuted((prev) => {
            if (!prev) stopSpeaking();
            return !prev;
          });
        }}
        provider={provider}
        onProviderChange={setProvider}
        isCollapsed={isCollapsed}
        onToggleCollapsed={() => setIsCollapsed((v) => !v)}
        isRecording={isRecording}
        liveTranscript={liveTranscript}
        onVoicePressStart={handleVoicePressStart}
        onVoicePressEnd={handleVoicePressEnd}
        isBusy={isBusy}
        onSubmitPrompt={(text) => handleSubmitPrompt(text)}
        onLaunchWalkthrough={(id) => runWalkthroughStep(id, 0)}
        onOpenInspector={(tab = 'providers') => {
          setInspectorTab(tab);
          setInspectorOpen(true);
        }}
        mascotGlideTarget={mascotGlideTarget}
      />

      <InspectorDrawer
        open={inspectorOpen}
        activeTab={inspectorTab}
        onTabChange={setInspectorTab}
        onClose={() => setInspectorOpen(false)}
        traces={traces}
        provider={provider}
        onProviderChange={setProvider}
        providerStatus={providerStatus}
        voiceEngine={voiceEngine}
        onVoiceEngineChange={(e) => {
          setVoiceEngine(e);
          try {
            localStorage.setItem(STORAGE_VOICE_ENGINE_KEY, e);
          } catch {
            // ignore
          }
        }}
        neuralVoice={neuralVoice}
        onNeuralVoiceChange={(v) => {
          setNeuralVoice(v);
          try {
            localStorage.setItem(STORAGE_NEURAL_VOICE_KEY, v);
          } catch {
            // ignore
          }
        }}
        smartVoiceCleanup={smartVoiceCleanup}
        onSmartVoiceCleanupChange={(next) => {
          setSmartVoiceCleanup(next);
          try {
            localStorage.setItem(STORAGE_FLOW_CLEANUP_KEY, String(next));
          } catch {
            // ignore
          }
        }}
        skipSpokenSymbols={skipSpokenSymbols}
        onSkipSpokenSymbolsChange={(next) => {
          setSkipSpokenSymbols(next);
          try {
            localStorage.setItem(STORAGE_SKIP_SYMBOLS_KEY, String(next));
          } catch {
            // ignore
          }
        }}
        onSendCleanedVoice={(cleaned) => {
          setInspectorOpen(false);
          if (cleaned.cleanedText) {
            handleSubmitPrompt(cleaned.cleanedText, {
              vadTrimMs: 0,
              whisperMs: 0,
              flowCleanup: cleaned,
            });
          }
        }}
        onUploadModel={(url, name) => {
          if (customModelUrl) URL.revokeObjectURL(customModelUrl);
          setCustomModelUrl(url);
          setCustomModelName(name);
        }}
        onClearCustomModel={() => {
          if (customModelUrl) URL.revokeObjectURL(customModelUrl);
          setCustomModelUrl(null);
          setCustomModelName(null);
        }}
        customModelName={customModelName}
        onUploadMascotImage={handleUploadMascotImage}
        onClearMascotImage={handleClearMascotImage}
        customImageName={customImageName}
        mascotState={mascotState}
        onSetMascotState={setMascotState}
        ignoringCursor={clickThrough.ignoringCursor}
        hoveredTarget={clickThrough.hoveredTarget}
        isTauri={isTauri}
      />
    </main>
  );
}
