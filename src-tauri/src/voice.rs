use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use anyhow::{anyhow, Context, Result};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleFormat, Stream};
use serde::Serialize;
use tracing::info;
use voice_activity_detector::VoiceActivityDetector;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

const TARGET_SAMPLE_RATE: u32 = 16_000;
const VAD_CHUNK_SIZE: usize = 512; // 32 ms @ 16 kHz (Silero VAD required frame size)
const VAD_PROB_THRESHOLD: f32 = 0.45;
const VAD_HANGOVER_CHUNKS: usize = 8; // Keep 256 ms trailing context

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTranscriptResult {
    pub transcript: String,
    pub vad_trim_ms: u64,
    pub whisper_ms: u64,
    pub speech_duration_ms: u64,
    pub discarded_silence_ms: u64,
}

struct ActiveCapture {
    stream: Stream,
    sample_rate: u32,
    channels: usize,
}

// `cpal::Stream` on Windows WASAPI is only held inside this Mutex behind start/stop transitions.
unsafe impl Send for ActiveCapture {}

pub struct VoicePipelineState {
    buffer: Arc<Mutex<Vec<f32>>>,
    capture: Mutex<Option<ActiveCapture>>,
    whisper_ctx: Mutex<Option<WhisperContext>>,
    model_path: PathBuf,
}

impl VoicePipelineState {
    pub fn new() -> Self {
        let model_path = std::env::var("HEYKIRO_WHISPER_MODEL")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("models/ggml-base.en.bin"));

        Self {
            buffer: Arc::new(Mutex::new(Vec::with_capacity(TARGET_SAMPLE_RATE as usize * 15))),
            capture: Mutex::new(None),
            whisper_ctx: Mutex::new(None),
            model_path,
        }
    }

    pub fn start_recording(&self) -> Result<()> {
        let mut active = self.capture.lock().map_err(|_| anyhow!("capture lock poisoned"))?;
        if active.is_some() {
            return Ok(());
        }

        let host = cpal::default_host();
        let device = host
            .default_input_device()
            .context("No default Windows microphone input device detected")?;
        let config = device
            .default_input_config()
            .context("Unable to read default microphone stream config")?;

        let sample_rate = config.sample_rate().0;
        let channels = config.channels() as usize;

        {
            let mut buf = self.buffer.lock().map_err(|_| anyhow!("audio buffer poisoned"))?;
            buf.clear();
        }

        let shared_buf = Arc::clone(&self.buffer);
        let stream_config: cpal::StreamConfig = config.clone().into();
        let err_fn = |err| tracing::error!("WASAPI input stream error: {err}");

        let stream = match config.sample_format() {
            SampleFormat::F32 => device.build_input_stream(
                &stream_config,
                move |data: &[f32], _| append_mono_f32(&shared_buf, data, channels),
                err_fn,
                None,
            )?,
            SampleFormat::I16 => device.build_input_stream(
                &stream_config,
                move |data: &[i16], _| {
                    let converted: Vec<f32> = data.iter().map(|s| *s as f32 / i16::MAX as f32).collect();
                    append_mono_f32(&shared_buf, &converted, channels);
                },
                err_fn,
                None,
            )?,
            SampleFormat::U16 => device.build_input_stream(
                &stream_config,
                move |data: &[u16], _| {
                    let converted: Vec<f32> = data
                        .iter()
                        .map(|s| (*s as f32 - 32768.0) / 32768.0)
                        .collect();
                    append_mono_f32(&shared_buf, &converted, channels);
                },
                err_fn,
                None,
            )?,
            fmt => return Err(anyhow!("Unsupported audio sample format: {fmt:?}")),
        };

        stream.play().context("Failed to start microphone input stream")?;
        *active = Some(ActiveCapture {
            stream,
            sample_rate,
            channels,
        });

        info!("Started WASAPI push-to-talk capture ({sample_rate} Hz, {channels} ch)");
        Ok(())
    }

    pub fn stop_and_transcribe(&self) -> Result<VoiceTranscriptResult> {
        let cap = self
            .capture
            .lock()
            .map_err(|_| anyhow!("capture lock poisoned"))?
            .take()
            .context("No active recording session")?;

        drop(cap.stream);

        let raw_mono = {
            let mut buf = self.buffer.lock().map_err(|_| anyhow!("audio buffer poisoned"))?;
            std::mem::take(&mut *buf)
        };

        if raw_mono.is_empty() {
            return Err(anyhow!("No audio frames captured during push-to-talk hold"));
        }

        // 1. Linear resample from Windows hardware sample rate (44.1 / 48 kHz) to 16 kHz mono f32
        let pcm_16k = resample_linear(&raw_mono, cap.sample_rate, TARGET_SAMPLE_RATE);
        let original_ms = (pcm_16k.len() as u64 * 1000) / TARGET_SAMPLE_RATE as u64;

        // 2. Trim silence using Rust Silero VAD (`voice_activity_detector`)
        let vad_start = Instant::now();
        let trimmed = trim_silence_silero(&pcm_16k).unwrap_or_else(|err| {
            tracing::warn!("Silero VAD fallback to energy gate: {err}");
            trim_silence_energy(&pcm_16k)
        });
        let vad_trim_ms = vad_start.elapsed().as_millis() as u64;
        let speech_duration_ms = (trimmed.len() as u64 * 1000) / TARGET_SAMPLE_RATE as u64;
        let discarded_silence_ms = original_ms.saturating_sub(speech_duration_ms);

        if trimmed.len() < TARGET_SAMPLE_RATE as usize / 5 {
            return Err(anyhow!("Captured clip contained only silence (<200 ms speech)"));
        }

        // 3. Ensure whisper.cpp context is lazily initialized with Vulkan GPU acceleration
        let mut ctx_guard = self.whisper_ctx.lock().map_err(|_| anyhow!("whisper lock poisoned"))?;
        if ctx_guard.is_none() {
            let mut ctx_params = WhisperContextParameters::default();
            ctx_params.use_gpu(cfg!(feature = "vulkan"));
            let model_str = self
                .model_path
                .to_str()
                .ok_or_else(|| anyhow!("Invalid whisper model path"))?;
            let ctx = WhisperContext::new_with_params(model_str, ctx_params).with_context(|| {
                format!(
                    "Missing Whisper model at {}. Download ggml-base.en.bin from Hugging Face (see README).",
                    self.model_path.display()
                )
            })?;
            *ctx_guard = Some(ctx);
        }

        let ctx = ctx_guard.as_ref().unwrap();
        let mut state = ctx.create_state().context("Failed to allocate whisper state")?;

        let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        params.set_language(Some("en"));
        params.set_print_special(false);
        params.set_print_progress(false);
        params.set_print_realtime(false);
        params.set_single_segment(true);
        params.set_no_context(true);

        let stt_start = Instant::now();
        state
            .full(params, &trimmed)
            .context("whisper-rs transcription failed")?;
        let whisper_ms = stt_start.elapsed().as_millis() as u64;

        let num_segments = state.full_n_segments()?;
        let mut transcript = String::new();
        for i in 0..num_segments {
            if let Ok(seg) = state.full_get_segment_text(i) {
                transcript.push_str(seg.trim());
                transcript.push(' ');
            }
        }

        Ok(VoiceTranscriptResult {
            transcript: transcript.trim().to_string(),
            vad_trim_ms,
            whisper_ms,
            speech_duration_ms,
            discarded_silence_ms,
        })
    }
}

fn append_mono_f32(buffer: &Arc<Mutex<Vec<f32>>>, interleaved: &[f32], channels: usize) {
    if let Ok(mut guard) = buffer.lock() {
        for frame in interleaved.chunks(channels.max(1)) {
            let sum: f32 = frame.iter().copied().sum();
            guard.push(sum / frame.len() as f32);
        }
    }
}

fn resample_linear(input: &[f32], src_rate: u32, dst_rate: u32) -> Vec<f32> {
    if src_rate == dst_rate || input.is_empty() {
        return input.to_vec();
    }
    let ratio = src_rate as f64 / dst_rate as f64;
    let out_len = ((input.len() as f64) / ratio).floor() as usize;
    let mut output = Vec::with_capacity(out_len);

    for i in 0..out_len {
        let src_pos = i as f64 * ratio;
        let idx = src_pos.floor() as usize;
        let frac = (src_pos - idx as f64) as f32;
        let s0 = input[idx];
        let s1 = *input.get(idx + 1).unwrap_or(&s0);
        output.push(s0 + (s1 - s0) * frac);
    }
    output
}

fn trim_silence_silero(pcm_16k: &[f32]) -> Result<Vec<f32>> {
    let mut vad = VoiceActivityDetector::builder()
        .sample_rate(TARGET_SAMPLE_RATE as i64)
        .chunk_size(VAD_CHUNK_SIZE)
        .build()
        .context("Failed to initialize Silero VAD")?;

    let mut kept = Vec::with_capacity(pcm_16k.len());
    let mut hangover = 0usize;

    for chunk in pcm_16k.chunks_exact(VAD_CHUNK_SIZE) {
        let i16_chunk: Vec<i16> = chunk
            .iter()
            .map(|s| (s.clamp(-1.0, 1.0) * i16::MAX as f32) as i16)
            .collect();
        let prob = vad.predict(i16_chunk);
        if prob >= VAD_PROB_THRESHOLD {
            kept.extend_from_slice(chunk);
            hangover = VAD_HANGOVER_CHUNKS;
        } else if hangover > 0 {
            kept.extend_from_slice(chunk);
            hangover -= 1;
        }
    }

    Ok(kept)
}

fn trim_silence_energy(pcm_16k: &[f32]) -> Vec<f32> {
    let threshold = 0.012f32;
    let mut kept = Vec::with_capacity(pcm_16k.len());
    for chunk in pcm_16k.chunks(VAD_CHUNK_SIZE) {
        let rms = (chunk.iter().map(|s| s * s).sum::<f32>() / chunk.len().max(1) as f32).sqrt();
        if rms >= threshold {
            kept.extend_from_slice(chunk);
        }
    }
    kept
}
