use std::io::Cursor;
use std::time::{Duration, Instant};

use anyhow::{Context, Result};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use image::imageops::FilterType;
use image::ImageFormat;
use serde::Serialize;
use tauri::WebviewWindow;
use xcap::Monitor;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureResult {
    pub image_base64: String,
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
    pub original_width: u32,
    pub original_height: u32,
    pub scale_factor: f64,
    pub capture_ms: u64,
}

/// Captures the active monitor without including HeyKiro's own glass overlay.
/// Steps:
/// 1. Hide overlay window (`win.hide()`).
/// 2. Sleep 60 ms so Windows DWM composites the clean desktop frame.
/// 3. Capture the monitor under the overlay via `xcap`.
/// 4. Immediately restore the overlay (`win.show()`).
/// 5. Downscale to `max_width` (default 1280px) preserving aspect ratio and compute `scale_factor`.
pub async fn capture_active_monitor(window: &WebviewWindow, max_width: u32) -> Result<CaptureResult> {
    let started = Instant::now();

    window.hide().context("Failed to hide overlay before capture")?;
    tokio::time::sleep(Duration::from_millis(60)).await;

    let capture_res = tokio::task::spawn_blocking(move || -> Result<(image::RgbaImage, u32, u32)> {
        let monitors = Monitor::all().context("Unable to enumerate display monitors")?;
        let target = monitors
            .iter()
            .find(|m| m.is_primary().unwrap_or(false))
            .or_else(|| monitors.first())
            .context("No active monitor found")?;

        let raw = target
            .capture_image()
            .context("xcap failed to capture active monitor")?;
        let orig_w = raw.width();
        let orig_h = raw.height();
        Ok((raw, orig_w, orig_h))
    })
    .await
    .context("Screen capture task failed to join")?;

    // Always restore overlay even if capture failed.
    let _ = window.show();

    let (rgba, orig_w, orig_h) = capture_res?;
    let dyn_img = image::DynamicImage::ImageRgba8(rgba);

    let (resized, scale_factor) = if orig_w > max_width {
        let scale = orig_w as f64 / max_width as f64;
        let target_h = ((orig_h as f64) / scale).round() as u32;
        (dyn_img.resize_exact(max_width, target_h, FilterType::Lanczos3), scale)
    } else {
        (dyn_img, 1.0)
    };

    let width = resized.width();
    let height = resized.height();

    let mut png_bytes = Vec::with_capacity(256 * 1024);
    resized
        .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
        .context("Failed to encode downscaled PNG")?;

    Ok(CaptureResult {
        image_base64: BASE64.encode(&png_bytes),
        mime_type: "image/png".to_string(),
        width,
        height,
        original_width: orig_w,
        original_height: orig_h,
        scale_factor,
        capture_ms: started.elapsed().as_millis() as u64,
    })
}
