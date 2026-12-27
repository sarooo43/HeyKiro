/**
 * Natural voice synthesis engine supporting:
 * 1. `neural` — Expressive server-side neural TTS (/api/tts via gemini-3.8-flash-lite-tts WAV)
 * 2. `kokoro` — Free open-source local Kokoro-82M TTS server (http://127.0.0.1:8880)
 * 3. `browser` — Ranked natural OS/browser Web Speech fallback (prefers Neural/Natural voices)
 *
 * Drives real-time amplitude (`onViseme`) using Web Audio AnalyserNode when playing neural audio.
 */
import { sanitizeTextForSpeech } from './voiceFlow';

export type VoiceEngine = 'neural' | 'kokoro' | 'browser';
export type NeuralVoiceName = 'Kore' | 'Puck' | 'Zephyr' | 'Charon' | 'Fenrir';

export interface SpeechOptions {
  engine?: VoiceEngine;
  voice?: NeuralVoiceName;
  allowSymbols?: boolean;
  onStart?: () => void;
  onViseme?: (amplitude: number) => void;
  onEnd?: () => void;
}

let activeAudio: HTMLAudioElement | null = null;
let activeTimer: number | null = null;
let activeRaf: number | null = null;
let activeAudioCtx: AudioContext | null = null;
let activeBlobUrl: string | null = null;
let activeToken = 0;

export function stopSpeaking() {
  activeToken += 1;
  if (activeTimer !== null) {
    window.clearInterval(activeTimer);
    activeTimer = null;
  }
  if (activeRaf !== null) {
    cancelAnimationFrame(activeRaf);
    activeRaf = null;
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.src = '';
    activeAudio = null;
  }
  if (activeBlobUrl) {
    URL.revokeObjectURL(activeBlobUrl);
    activeBlobUrl = null;
  }
  if (activeAudioCtx) {
    activeAudioCtx.close().catch(() => undefined);
    activeAudioCtx = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

function pickBestBrowserVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const preferredPatterns = [
    /Natural/i,
    /Neural/i,
    /Aria/i,
    /Jenny/i,
    /Guy/i,
    /Samantha/i,
    /Google US English/i,
    /en-US/i,
  ];
  for (const rx of preferredPatterns) {
    const match = voices.find((v) => rx.test(v.name) || (rx.source === 'en-US' && v.lang === 'en-US'));
    if (match) return match;
  }
  return voices[0];
}

function playBlobWithAnalyser(blob: Blob, options: SpeechOptions): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    activeBlobUrl = url;
    const audio = new Audio(url);
    activeAudio = audio;

    const cleanup = () => {
      if (activeRaf !== null) {
        cancelAnimationFrame(activeRaf);
        activeRaf = null;
      }
      if (activeAudioCtx) {
        activeAudioCtx.close().catch(() => undefined);
        activeAudioCtx = null;
      }
      if (activeBlobUrl) {
        URL.revokeObjectURL(activeBlobUrl);
        activeBlobUrl = null;
      }
      activeAudio = null;
      options.onViseme?.(0);
      options.onEnd?.();
      resolve();
    };

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      activeAudioCtx = ctx;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => undefined);
      }
      const src = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      src.connect(analyser);
      analyser.connect(ctx.destination);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!activeAudio) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / Math.max(1, data.length);
        options.onViseme?.(Math.min(1, avg / 95));
        activeRaf = requestAnimationFrame(tick);
      };
      activeRaf = requestAnimationFrame(tick);
    } catch {
      let phase = 0;
      activeTimer = window.setInterval(() => {
        phase += 0.65;
        options.onViseme?.(0.25 + 0.65 * Math.abs(Math.sin(phase)));
      }, 65);
    }

    audio.onended = cleanup;
    audio.onerror = cleanup;
    audio.play().catch(cleanup);
  });
}

function speakWithBrowserFallback(clean: string, options: SpeechOptions) {
  let phase = 0;
  const startPulse = () => {
    activeTimer = window.setInterval(() => {
      phase += 0.62;
      const amp = 0.22 + 0.68 * Math.abs(Math.sin(phase) * Math.cos(phase * 0.45));
      options.onViseme?.(amp);
    }, 68);
  };

  const finish = () => {
    if (activeTimer !== null) {
      window.clearInterval(activeTimer);
      activeTimer = null;
    }
    options.onViseme?.(0);
    options.onEnd?.();
  };

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      const utterance = new SpeechSynthesisUtterance(clean);
      const best = pickBestBrowserVoice();
      if (best) utterance.voice = best;
      utterance.rate = 1.02;
      utterance.pitch = 1.02;
      utterance.onend = finish;
      utterance.onerror = finish;
      startPulse();
      window.speechSynthesis.speak(utterance);

      const maxMs = Math.min(9000, Math.max(1600, clean.length * 64));
      window.setTimeout(() => {
        if (activeTimer !== null) finish();
      }, maxMs);
      return;
    } catch {
      // Fall through to silent viseme pulse
    }
  }

  startPulse();
  window.setTimeout(finish, Math.min(4200, Math.max(1400, clean.length * 46)));
}

export async function speakWithVisemes(text: string, options: SpeechOptions = {}) {
  stopSpeaking();
  const token = activeToken;
  const allowSymbols = Boolean(options.allowSymbols);
  const clean = sanitizeTextForSpeech(text, allowSymbols);
  if (!clean) {
    options.onEnd?.();
    return;
  }

  const engine = options.engine ?? 'neural';
  const voice = options.voice ?? 'Zephyr';
  options.onStart?.();

  // 1. Free open-source local Kokoro-82M FastAPI endpoint (Windows/Docker self-hosted)
  if (engine === 'kokoro') {
    try {
      const resp = await fetch('http://127.0.0.1:8880/v1/audio/speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'kokoro',
          input: clean,
          voice: 'af_bella',
          response_format: 'mp3',
        }),
      });
      if (token !== activeToken) return;
      if (resp.ok) {
        const blob = await resp.blob();
        if (token !== activeToken) return;
        await playBlobWithAnalyser(blob, options);
        return;
      }
    } catch {
      if (token !== activeToken) return;
      // Fall through cleanly to browser voice if local Kokoro server isn't running
    }
  }

  // 2. Expressive server-side neural TTS (gemini-3.8-flash-lite-tts WAV)
  if (engine === 'neural') {
    try {
      const resp = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean, voice, allowSymbols }),
      });
      if (token !== activeToken) return;
      if (resp.ok) {
        const data = (await resp.json()) as { audioBase64?: string; mimeType?: string };
        if (token !== activeToken) return;
        if (data.audioBase64) {
          const binary = atob(data.audioBase64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
          await playBlobWithAnalyser(blob, options);
          return;
        }
      }
    } catch {
      if (token !== activeToken) return;
      // Fall through cleanly to best available OS voice
    }
  }

  if (token !== activeToken) return;
  // 3. Ranked natural browser voice fallback
  speakWithBrowserFallback(clean, options);
}
