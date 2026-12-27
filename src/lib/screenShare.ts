/**
 * Browser live screen/tab/window capture manager (`getDisplayMedia`).
 * Lets HeyKiro truly watch the user's active task, page, or desktop window when
 * See Screen is ON, and guarantees every video track stops immediately when OFF.
 */
let activeStream: MediaStream | null = null;
let hiddenVideo: HTMLVideoElement | null = null;

export function isLiveScreenSharing(): boolean {
  return Boolean(activeStream && activeStream.getVideoTracks().some((t) => t.readyState === 'live'));
}

export async function startLiveScreenShare(onEnded?: () => void): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
    return false;
  }
  stopLiveScreenShare();
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 5, max: 15 },
      },
      audio: false,
    });
    activeStream = stream;

    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    hiddenVideo = video;

    const track = stream.getVideoTracks()[0];
    if (track) {
      track.addEventListener('ended', () => {
        stopLiveScreenShare();
        onEnded?.();
      });
    }
    return true;
  } catch {
    stopLiveScreenShare();
    return false;
  }
}

export function stopLiveScreenShare(): void {
  if (activeStream) {
    for (const track of activeStream.getTracks()) {
      track.stop();
    }
    activeStream = null;
  }
  if (hiddenVideo) {
    hiddenVideo.srcObject = null;
    hiddenVideo = null;
  }
}

/**
 * Grabs a downscaled 1280px PNG/JPEG frame from the active `getDisplayMedia` stream.
 * Returns null if no live share stream is active.
 */
export function captureLiveShareFrame(maxWidth = 1280): {
  imageBase64: string;
  mimeType: string;
  width: number;
  height: number;
} | null {
  if (!hiddenVideo || !isLiveScreenSharing() || hiddenVideo.videoWidth === 0) {
    return null;
  }

  const origW = hiddenVideo.videoWidth;
  const origH = hiddenVideo.videoHeight;
  const scale = origW > maxWidth ? maxWidth / origW : 1;
  const width = Math.round(origW * scale);
  const height = Math.round(origH * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(hiddenVideo, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  const base64 = dataUrl.split(',')[1] ?? '';
  if (!base64) return null;

  return {
    imageBase64: base64,
    mimeType: 'image/jpeg',
    width,
    height,
  };
}
