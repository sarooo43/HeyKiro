pub mod capture;
pub mod mcp_tools;
pub mod voice;

use std::sync::Arc;
use tauri::{Emitter, Manager, WebviewWindow};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tracing::{error, info};

use capture::CaptureResult;
use mcp_tools::{McpToolDefinition, McpToolRegistry};
use voice::{VoicePipelineState, VoiceTranscriptResult};

pub struct AppState {
    pub voice: Arc<VoicePipelineState>,
    pub mcp: Arc<McpToolRegistry>,
}

#[tauri::command]
async fn capture_screen(window: WebviewWindow, max_width: Option<u32>) -> Result<CaptureResult, String> {
    capture::capture_active_monitor(&window, max_width.unwrap_or(1280))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn start_voice_capture(state: tauri::State<'_, AppState>) -> Result<(), String> {
    state.voice.start_recording().map_err(|e| e.to_string())
}

#[tauri::command]
async fn stop_voice_capture(state: tauri::State<'_, AppState>) -> Result<VoiceTranscriptResult, String> {
    let voice = Arc::clone(&state.voice);
    tokio::task::spawn_blocking(move || voice.stop_and_transcribe())
        .await
        .map_err(|e| format!("Whisper worker panicked: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_ignore_cursor_events(window: WebviewWindow, ignore: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(ignore)
        .map_err(|e| format!("Failed to update click-through mode: {e}"))
}

#[tauri::command]
async fn mcp_list_tools(state: tauri::State<'_, AppState>) -> Result<Vec<McpToolDefinition>, String> {
    Ok(state.mcp.list_tools())
}

#[tauri::command]
async fn mcp_call_tool(
    window: WebviewWindow,
    state: tauri::State<'_, AppState>,
    name: String,
    args: serde_json::Value,
) -> Result<serde_json::Value, String> {
    state
        .mcp
        .call_tool(&window, &name, args)
        .await
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter("heykiro_lib=info,warn")
        .try_init();

    let voice = Arc::new(VoicePipelineState::new());
    let mcp = Arc::new(McpToolRegistry::new());
    let hotkey_voice = Arc::clone(&voice);

    tauri::Builder::default()
        .manage(AppState { voice, mcp })
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    let alt_space = Shortcut::new(Some(Modifiers::ALT), Code::Space);
                    if shortcut != &alt_space {
                        return;
                    }
                    match event.state() {
                        ShortcutState::Pressed => {
                            info!("Alt+Space pressed — starting offline cpal capture");
                            if let Err(err) = hotkey_voice.start_recording() {
                                error!("Voice start error: {err}");
                                let _ = app.emit("voice://error", err.to_string());
                                return;
                            }
                            let _ = app.emit("voice://recording", true);
                        }
                        ShortcutState::Released => {
                            info!("Alt+Space released — trimming via Silero VAD + whisper-rs");
                            let _ = app.emit("voice://recording", false);
                            let _ = app.emit("voice://transcribing", true);

                            let voice_ref = Arc::clone(&hotkey_voice);
                            let app_handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let result = tokio::task::spawn_blocking(move || {
                                    voice_ref.stop_and_transcribe()
                                })
                                .await;

                                match result {
                                    Ok(Ok(payload)) => {
                                        let _ = app_handle.emit("voice://transcript", payload);
                                    }
                                    Ok(Err(err)) => {
                                        error!("Whisper transcription error: {err}");
                                        let _ = app_handle.emit("voice://error", err.to_string());
                                    }
                                    Err(join_err) => {
                                        let _ = app_handle
                                            .emit("voice://error", format!("Join error: {join_err}"));
                                    }
                                }
                                let _ = app_handle.emit("voice://transcribing", false);
                            });
                        }
                    }
                })
                .build(),
        )
        .setup(|app| {
            let main_window = app.get_webview_window("main").expect("main window missing");
            // Enable click-through immediately so underlying Windows desktop apps remain usable.
            if let Err(e) = main_window.set_ignore_cursor_events(true) {
                error!("Could not enable initial ignore-cursor-events: {e}");
            }

            let alt_space = Shortcut::new(Some(Modifiers::ALT), Code::Space);
            if let Err(e) = app.global_shortcut().register(alt_space) {
                error!("Failed to register global Alt+Space shortcut: {e}");
            } else {
                info!("Registered global push-to-talk shortcut: Alt+Space");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            capture_screen,
            start_voice_capture,
            stop_voice_capture,
            set_ignore_cursor_events,
            mcp_list_tools,
            mcp_call_tool,
        ])
        .run(tauri::generate_context!())
        .expect("error while running HeyKiro desktop companion");
}
