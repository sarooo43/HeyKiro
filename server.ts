import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { cleanTranscriptLocally, sanitizeTextForSpeech } from './src/lib/voiceFlow.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Shared Gemini client for text/vision interactions
const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

// Dedicated v1beta client for gemini-3.8-flash-lite-tts (SDK 3.0+ defaults to v1)
const audioAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const VISION_SYSTEM_PROMPT = `You are HeyKiro, a friendly, concise Windows 10/11 desktop AI companion.
When the user has See Screen enabled and screen context or a screenshot is provided, directly inspect their task, open page, and UI controls.
When you want to point to an exact UI element from the provided element map (in 1280px capture space), emit these exact tags:
- [STEP:current/total] for numbered walkthrough steps (e.g. [STEP:1/2])
- [BOX:x,y,width,height] to highlight the target button, dropdown, or toggle on screen
- [POINT:x,y:Short Action Label] to glide the mascot next to the element with a floating tooltip
Write naturally for speech like Wispr Flow: do not include unnecessary markdown symbols (like **, *, #, _, backticks, bullets, slashes, or pipes) or extra spaces unless the user explicitly asks for exact formatting, code syntax, or symbols.
Keep replies natural, warm, direct, and concise (1–3 sentences).`;

const PRIVATE_SYSTEM_PROMPT = `You are HeyKiro, a friendly, concise Windows 10/11 desktop AI companion.
The user currently has See Screen turned OFF for privacy. You cannot see their screen, active window, page, or task right now.
Answer their question directly from text alone. Write naturally for speech: avoid markdown symbols, asterisks, slashes, or bullets unless the user explicitly asks for them. If they ask what is on their screen or what task they are doing, politely tell them See Screen is OFF and remind them to toggle See Screen ON.`;

const VOICE_CLEANUP_SYSTEM_PROMPT = `You are a Wispr Flow-style speech-to-text editor. Your ONLY job is to rewrite a raw spoken transcript into the exact clean final message the speaker intended to send to an AI assistant.
Rules:
1. Remove filler words (um, uh, erm, hmm, like, you know) and stutters/repeated words (e.g. "the the").
2. Apply immediate self-corrections and COMPLETELY DELETE the mistaken part. Examples:
   - "um open chrome no actually open display settings" -> "Open display settings"
   - "change the scale to 150 percent wait sorry make it 125 percent" -> "Change the scale to 125 percent"
   - "turn on HDR I mean turn on night light" -> "Turn on night light"
   - "how do I fix uh the audio scratch that the screen scaling" -> "How do I fix the screen scaling?"
   - "point to save wait no cancel" -> "Point to cancel"
3. Do NOT output symbols, markdown, extra spaces, or spoken filler names unless the user explicitly asked to dictate them.
4. NEVER answer the user's question or add commentary. Output ONLY the cleaned final user message.
5. Set hadCorrection to true only when you removed a mistake, correction, stutter, or filler words.`;

interface OpenAiCompatConfig {
  envVar: string;
  url: string;
  model: string;
  supportsVision: boolean;
  extraHeaders?: Record<string, string>;
}

const OPENAI_COMPAT_PROVIDERS: Record<string, OpenAiCompatConfig> = {
  'groq-llama-vision': {
    envVar: 'GROQ_API_KEY',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'meta-llama/llama-4-scout-17b-16e-instruct',
    supportsVision: true,
  },
  'openrouter-free': {
    envVar: 'OPENROUTER_API_KEY',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'google/gemma-3-27b-it:free',
    supportsVision: true,
    extraHeaders: { 'X-Title': 'HeyKiro Desktop Companion' },
  },
  'mistral-free': {
    envVar: 'MISTRAL_API_KEY',
    url: 'https://api.mistral.ai/v1/chat/completions',
    model: 'pixtral-12b-2409',
    supportsVision: true,
  },
  'sambanova-free': {
    envVar: 'SAMBANOVA_API_KEY',
    url: 'https://api.sambanova.ai/v1/chat/completions',
    model: 'Llama-3.2-11B-Vision-Instruct',
    supportsVision: true,
  },
  'cerebras-free': {
    envVar: 'CEREBRAS_API_KEY',
    url: 'https://api.cerebras.ai/v1/chat/completions',
    model: 'llama-3.3-70b',
    supportsVision: false,
  },
  'huggingface-free': {
    envVar: 'HF_TOKEN',
    url: 'https://router.huggingface.co/v1/chat/completions',
    model: 'Qwen/Qwen2.5-VL-7B-Instruct',
    supportsVision: true,
  },
  'github-models': {
    envVar: 'GITHUB_TOKEN',
    url: 'https://models.inference.ai.azure.com/chat/completions',
    model: 'gpt-4o-mini',
    supportsVision: true,
  },
};

interface UiElementHint {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function extractInteractionText(interaction: {
  output_text?: string;
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
}): string {
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const collected: string[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block.type === 'text' && block.text) {
          collected.push(block.text);
        }
      }
    }
  }
  return collected.join('\n').trim();
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  // Live boolean configuration flags for every free-tier provider (zero secrets exposed)
  app.get('/api/providers', (_req: Request, res: Response) => {
    const status: Record<string, boolean> = {
      'gemini-helium': Boolean(process.env.GEMINI_API_KEY),
      'omniparser-v2': true,
      'ui-tars-local': true,
    };
    for (const [id, cfg] of Object.entries(OPENAI_COMPAT_PROVIDERS)) {
      status[id] = Boolean(process.env[cfg.envVar]);
    }
    res.json({ providers: status, ttsConfigured: Boolean(audioAi) });
  });

  // Live vision / chat endpoint with hard See Screen ON/OFF privacy enforcement
  app.post('/api/vision', async (req: Request, res: Response) => {
    const started = Date.now();
    try {
      const {
        prompt,
        provider = 'gemini-helium',
        screenVisionEnabled = false,
        imageBase64 = '',
        mimeType = 'image/png',
        activeWindowTitle = '',
        pageContext = '',
        uiElements = [],
      } = req.body ?? {};

      if (typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }

      // Hard server-side privacy gate: drop all screen data when See Screen is OFF
      const canSeeScreen = Boolean(screenVisionEnabled);
      const safeImage = canSeeScreen && typeof imageBase64 === 'string' ? imageBase64 : '';
      const safeWindowTitle = canSeeScreen && typeof activeWindowTitle === 'string' ? activeWindowTitle : '';
      const safePageContext = canSeeScreen && typeof pageContext === 'string' ? pageContext : '';
      const safeElements = canSeeScreen && Array.isArray(uiElements) ? (uiElements as UiElementHint[]) : [];

      const elementsSummary = safeElements
        .slice(0, 14)
        .map(
          (el) =>
            `- ${el.label} (id: ${el.id}) at x=${Math.round(el.x)}, y=${Math.round(
              el.y
            )}, w=${Math.round(el.width)}, h=${Math.round(el.height)}`
        )
        .join('\n');

      const systemPrompt = canSeeScreen ? VISION_SYSTEM_PROMPT : PRIVATE_SYSTEM_PROMPT;
      const contextText = canSeeScreen
        ? [
            safeWindowTitle ? `Active window: ${safeWindowTitle}` : '',
            safePageContext ? `Current page & task state:\n${safePageContext}` : '',
            elementsSummary ? `Visible UI elements (1280px capture space):\n${elementsSummary}` : '',
            `User question: ${prompt.trim()}`,
          ]
            .filter(Boolean)
            .join('\n\n')
        : prompt.trim();

      const mcpToolsCalled = canSeeScreen
        ? safeImage
          ? ['get_active_window', 'capture_screen', 'inspect_ui_elements']
          : ['get_active_window', 'inspect_ui_elements']
        : [];

      // 1. OpenAI-compatible free-tier providers (Groq, OpenRouter, Mistral, SambaNova, Cerebras, HF, GitHub Models)
      const compat = OPENAI_COMPAT_PROVIDERS[String(provider)];
      if (compat) {
        const apiKey = process.env[compat.envVar];
        if (!apiKey) {
          res.status(503).json({
            error: `${compat.envVar} is not configured yet. Add it in Settings > Secrets (or local .env on Windows) to use ${provider}, or switch back to Gemini Helium.`,
          });
          return;
        }

        const userContent =
          compat.supportsVision && safeImage
            ? [
                {
                  type: 'image_url',
                  image_url: { url: `data:${mimeType};base64,${safeImage}` },
                },
                { type: 'text', text: contextText },
              ]
            : contextText;

        const upstream = await fetch(compat.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            ...(compat.extraHeaders ?? {}),
          },
          body: JSON.stringify({
            model: compat.model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userContent },
            ],
            max_tokens: 450,
          }),
        });

        const data = (await upstream.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          error?: { message?: string } | string;
        };

        if (!upstream.ok) {
          const errMsg =
            typeof data.error === 'string'
              ? data.error
              : data.error?.message || `HTTP ${upstream.status}`;
          res.status(502).json({ error: `${provider} error: ${errMsg}` });
          return;
        }

        const text = data.choices?.[0]?.message?.content?.trim() || 'No response text returned.';
        res.json({
          rawText: text,
          provider,
          visionMs: Date.now() - started,
          mcpToolsCalled,
          sawScreen: canSeeScreen,
        });
        return;
      }

      // 2. Default: Google Gemini Helium via @google/genai Interactions API
      if (!ai) {
        res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured in Settings > Secrets. Add your key to enable live AI replies.',
        });
        return;
      }

      const inputContent = safeImage
        ? [
            {
              type: 'image' as const,
              mime_type: mimeType,
              data: safeImage,
            },
            {
              type: 'text' as const,
              text: contextText,
            },
          ]
        : contextText;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: inputContent,
        system_instruction: systemPrompt,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const rawText =
        extractInteractionText(interaction) ||
        'I received your message, but could not generate a reply. Please try phrasing it another way.';

      res.json({
        rawText,
        provider: 'gemini-helium',
        visionMs: Date.now() - started,
        mcpToolsCalled,
        sawScreen: canSeeScreen,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unexpected server error';
      console.error('/api/vision error:', message);
      res.status(502).json({
        error: `AI request failed: ${message}`,
      });
    }
  });

  // Wispr Flow-style STT cleanup & self-correction endpoint
  app.post('/api/voice/cleanup', async (req: Request, res: Response) => {
    try {
      const transcript =
        typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';
      if (!transcript) {
        res.status(400).json({ error: 'Transcript is required.' });
        return;
      }

      if (!ai) {
        const local = cleanTranscriptLocally(transcript);
        res.json(local);
        return;
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: transcript.slice(0, 1200),
        system_instruction: VOICE_CLEANUP_SYSTEM_PROMPT,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              cleanedText: {
                type: 'string',
                description: 'Final clean message with mistakes, corrections, and fillers removed.',
              },
              hadCorrection: {
                type: 'boolean',
                description: 'True if any mistake, self-correction, stutter, or filler was removed.',
              },
              removedSummary: {
                type: 'string',
                description: 'Short 2-5 word summary of what was removed, or empty string.',
              },
            },
            required: ['cleanedText', 'hadCorrection', 'removedSummary'],
          },
        },
      });

      const rawJson = extractInteractionText(interaction)
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '')
        .trim();
      const parsed = JSON.parse(rawJson) as {
        cleanedText?: string;
        hadCorrection?: boolean;
        removedSummary?: string;
      };
      const cleanedText = (parsed.cleanedText ?? '').trim();
      if (!cleanedText) {
        res.json(cleanTranscriptLocally(transcript));
        return;
      }

      res.json({
        rawText: transcript,
        cleanedText,
        hadCorrection: Boolean(parsed.hadCorrection),
        removedSummary: (parsed.removedSummary ?? '').trim(),
        engine: 'ai',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Voice cleanup failed';
      console.error('/api/voice/cleanup fallback to local cleaner:', message);
      const transcript =
        typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';
      res.json(cleanTranscriptLocally(transcript));
    }
  });

  // Expressive neural TTS via gemini-3.8-flash-lite-tts (returns complete WAV file)
  app.post('/api/tts', async (req: Request, res: Response) => {
    try {
      if (!audioAi) {
        res.status(503).json({ error: 'Neural TTS unavailable (GEMINI_API_KEY not set).' });
        return;
      }

      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const allowSymbols = Boolean(req.body?.allowSymbols);
      const text = sanitizeTextForSpeech(rawText, allowSymbols);
      const allowedVoices = ['Kore', 'Puck', 'Zephyr', 'Charon', 'Fenrir'];
      const requestedVoice = typeof req.body?.voice === 'string' ? req.body.voice : 'Zephyr';
      const voice = allowedVoices.includes(requestedVoice) ? requestedVoice : 'Zephyr';

      if (!text) {
        res.status(400).json({ error: 'Text is required for TTS.' });
        return;
      }

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: text.slice(0, 600),
            annotations: [
              {
                type: 'speech_metadata',
                style: allowSymbols
                  ? 'Warm, natural, clear desktop companion reading exact characters requested'
                  : 'Warm, natural, friendly conversational desktop companion. Never pronounce symbols, markdown, or extra spaces literally.',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'en-US',
              voice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'No audio returned from neural TTS.' });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
        voice,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'TTS synthesis failed';
      console.error('/api/tts error:', message);
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(ai),
      ttsConfigured: Boolean(audioAi),
      model: 'gemini-helium',
    });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HeyKiro server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start HeyKiro server:', err);
  process.exit(1);
});
