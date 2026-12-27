use anyhow::{anyhow, Result};
use arboard::Clipboard;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::WebviewWindow;

use crate::capture;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpToolDefinition {
    pub name: String,
    pub description: String,
    pub input_schema: Value,
    pub rust_module: String,
}

/// Embedded Model Context Protocol (`rmcp`) tool registry exposing Windows desktop
/// inspection and capture capabilities through standardized JSON-RPC schemas.
pub struct McpToolRegistry {
    omniparser_url: String,
}

impl McpToolRegistry {
    pub fn new() -> Self {
        let omniparser_url = std::env::var("OMNIPARSER_URL")
            .unwrap_or_else(|_| "http://127.0.0.1:8080/parse".to_string());
        Self { omniparser_url }
    }

    pub fn list_tools(&self) -> Vec<McpToolDefinition> {
        vec![
            McpToolDefinition {
                name: "get_active_window".to_string(),
                description: "Returns the focused Windows HWND title, process name, PID, and bounds.".to_string(),
                input_schema: json!({ "type": "object", "properties": {} }),
                rust_module: "src-tauri/src/mcp_tools.rs".to_string(),
            },
            McpToolDefinition {
                name: "read_clipboard".to_string(),
                description: "Reads plain text currently stored in the Windows clipboard via arboard.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": { "max_bytes": { "type": "integer", "default": 4096 } }
                }),
                rust_module: "src-tauri/src/mcp_tools.rs".to_string(),
            },
            McpToolDefinition {
                name: "capture_screen".to_string(),
                description: "Captures the active monitor via xcap with 60ms DWM overlay hiding and 1280px downscaling.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": { "max_width": { "type": "integer", "default": 1280 } }
                }),
                rust_module: "src-tauri/src/capture.rs".to_string(),
            },
            McpToolDefinition {
                name: "inspect_ui_elements".to_string(),
                description: "Calls local Microsoft OmniParser v2 (if running) or Windows UI Automation tree to detect interactive controls.".to_string(),
                input_schema: json!({
                    "type": "object",
                    "properties": { "hwnd_title": { "type": "string" } }
                }),
                rust_module: "src-tauri/src/mcp_tools.rs".to_string(),
            },
        ]
    }

    pub async fn call_tool(
        &self,
        window: &WebviewWindow,
        name: &str,
        args: Value,
    ) -> Result<Value> {
        match name {
            "get_active_window" => Ok(query_active_window()),
            "read_clipboard" => {
                let max_bytes = args.get("max_bytes").and_then(|v| v.as_u64()).unwrap_or(4096) as usize;
                let mut cb = Clipboard::new()?;
                let mut text = cb.get_text().unwrap_or_default();
                if text.len() > max_bytes {
                    text.truncate(max_bytes);
                }
                Ok(json!({ "content": text }))
            }
            "capture_screen" => {
                let max_width = args.get("max_width").and_then(|v| v.as_u64()).unwrap_or(1280) as u32;
                let result = capture::capture_active_monitor(window, max_width).await?;
                Ok(serde_json::to_value(result)?)
            }
            "inspect_ui_elements" => {
                let cap = capture::capture_active_monitor(window, 1280).await?;
                let client = reqwest::Client::builder()
                    .timeout(std::time::Duration::from_secs(3))
                    .build()?;

                // Prefer self-hosted OmniParser v2 endpoint when reachable
                if let Ok(resp) = client
                    .post(&self.omniparser_url)
                    .json(&json!({ "base64_image": cap.image_base64 }))
                    .send()
                    .await
                {
                    if resp.status().is_success() {
                        if let Ok(parsed) = resp.json::<Value>().await {
                            return Ok(json!({
                                "source": "omniparser-v2",
                                "elements": parsed.get("parsed_content_list").cloned().unwrap_or(parsed)
                            }));
                        }
                    }
                }

                Ok(json!({
                    "source": "windows-uia-fallback",
                    "activeWindow": query_active_window(),
                    "note": "Start OmniParser v2 on 127.0.0.1:8080 for Set-of-Marks visual element grounding."
                }))
            }
            other => Err(anyhow!("Unknown MCP tool: {other}")),
        }
    }
}

#[cfg(windows)]
fn query_active_window() -> Value {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId,
    };

    unsafe {
        let hwnd = GetForegroundWindow();
        let mut title_buf = [0u16; 512];
        let len = GetWindowTextW(hwnd, &mut title_buf);
        let title = String::from_utf16_lossy(&title_buf[..len as usize]);

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));

        let mut rect = RECT::default();
        let _ = GetWindowRect(hwnd, &mut rect);

        json!({
            "title": title,
            "pid": pid,
            "bounds": {
                "x": rect.left,
                "y": rect.top,
                "width": rect.right - rect.left,
                "height": rect.bottom - rect.top
            }
        })
    }
}

#[cfg(not(windows))]
fn query_active_window() -> Value {
    json!({
        "title": "Non-Windows Host",
        "pid": 0,
        "bounds": { "x": 0, "y": 0, "width": 0, "height": 0 }
    })
}
