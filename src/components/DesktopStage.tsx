import { useEffect, useState } from 'react';
import { Monitor, Play, Terminal, Sliders, Sun, Layers, Check } from 'lucide-react';

export interface TargetRect {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface DesktopStageProps {
  onTargetsMeasured: (targets: TargetRect[]) => void;
  onActiveWindowChange: (title: string) => void;
  onLaunchWalkthrough: (scenarioId: string) => void;
}

const WALLPAPER_URL = '/src/assets/images/desktop_wallpaper_1798233684433.jpg';

const TARGET_IDS: { id: string; label: string }[] = [
  { id: 'dpi-select', label: 'Scale (125% Recommended)' },
  { id: 'res-select', label: 'Display Resolution' },
  { id: 'night-toggle', label: 'Night Light Toggle' },
  { id: 'hdr-toggle', label: 'HDR Calibration' },
  { id: 'hdr-apply', label: 'Save Profile' },
  { id: 'terminal-run', label: 'Run Build' },
];

/**
 * Photorealistic Windows 11 studio desktop preview rendered strictly when running
 * outside the native Tauri v2 transparent window (e.g., browser preview on port 3000).
 * Provides real interactive UI targets so spatial grounding boxes align pixel-for-pixel.
 */
export function DesktopStage({
  onTargetsMeasured,
  onActiveWindowChange,
  onLaunchWalkthrough,
}: DesktopStageProps) {
  const [scale, setScale] = useState('125% (Recommended)');
  const [resolution, setResolution] = useState('2560 × 1440');
  const [nightLight, setNightLight] = useState(false);
  const [hdrEnabled, setHdrEnabled] = useState(true);
  const [savedNotice, setSavedNotice] = useState(false);
  const [buildRan, setBuildRan] = useState(false);
  const [activeApp, setActiveApp] = useState<'settings' | 'terminal'>('settings');
  const [bgFailed, setBgFailed] = useState(false);

  useEffect(() => {
    const measure = () => {
      const rects: TargetRect[] = [];
      for (const item of TARGET_IDS) {
        const el = document.querySelector(`[data-target-id="${item.id}"]`);
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            rects.push({
              id: item.id,
              label: item.label,
              x: r.left,
              y: r.top,
              width: r.width,
              height: r.height,
            });
          }
        }
      }
      onTargetsMeasured(rects);
    };

    const timer = window.setTimeout(measure, 120);
    window.addEventListener('resize', measure);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
    };
  }, [onTargetsMeasured, scale, resolution, nightLight, hdrEnabled]);

  const handleSave = () => {
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-0 overflow-hidden bg-[#0c1118] select-none">
      {/* Studio Wallpaper */}
      {!bgFailed && (
        <img
          src={WALLPAPER_URL}
          alt="Windows 11 architectural slate studio desktop wallpaper"
          referrerPolicy="no-referrer"
          onError={() => setBgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover opacity-90"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-br from-[#0c1118]/55 via-transparent to-[#090d14]/70 pointer-events-none" />

      {/* Warm subtle overlay when Night Light toggle is enabled */}
      {nightLight && (
        <div className="absolute inset-0 bg-amber-500/[0.08] pointer-events-none transition-opacity duration-300" />
      )}

      {/* Subtle brand wordmark top-left (mimics desktop corner workspace header) */}
      <div className="absolute top-5 left-6 flex items-center gap-3 text-slate-200/90 pointer-events-none">
        <span className="text-base font-semibold tracking-tight whitespace-nowrap">HeyKiro</span>
        <span className="text-xs text-slate-400 whitespace-nowrap">Windows 11 Overlay Preview</span>
      </div>

      {/* Main simulated Windows workspace (positioned left of companion dock on desktop) */}
      <div className="relative z-10 h-full w-full flex flex-col lg:flex-row items-start gap-5 px-5 sm:px-8 pt-16 pb-20 lg:pr-[430px] overflow-hidden">
        {/* Simulated Windows 11 Settings Window */}
        <section
          aria-label="Windows Display Settings preview"
          onPointerDown={() => {
            setActiveApp('settings');
            onActiveWindowChange('Windows Settings — Display & Scale');
          }}
          className={`w-full max-w-[600px] rounded-2xl kiro-glass transition-colors overflow-hidden ${
            activeApp === 'settings' ? 'ring-1 ring-white/15' : ''
          }`}
        >
          {/* Window chrome */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.07] bg-white/[0.02]">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Sliders className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span className="font-medium">Settings</span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-400">System / Display</span>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span>SystemSettings.exe</span>
            </div>
          </div>

          {/* Window body */}
          <div className="p-5 space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-white tracking-tight">Display & Scale</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Adjust monitor scaling, resolution, and color calibration. Try asking HeyKiro to point at any setting.
              </p>
            </div>

            <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
              {/* Scale row */}
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <label htmlFor="win-scale-select" className="text-sm font-medium text-slate-100 block">
                    Scale
                  </label>
                  <span className="text-xs text-slate-400">
                    Change size of text, apps, and overlay coordinates
                  </span>
                </div>
                <select
                  id="win-scale-select"
                  data-target-id="dpi-select"
                  value={scale}
                  onChange={(e) => setScale(e.target.value)}
                  className="rounded-md bg-[#1d2635] border border-white/15 px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-400 cursor-pointer"
                >
                  <option>100%</option>
                  <option>125% (Recommended)</option>
                  <option>150%</option>
                </select>
              </div>

              {/* Resolution row */}
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <label htmlFor="win-res-select" className="text-sm font-medium text-slate-100 block">
                    Display resolution
                  </label>
                  <span className="text-xs text-slate-400">
                    Native resolution captured by xcap before 1280px resize
                  </span>
                </div>
                <select
                  id="win-res-select"
                  data-target-id="res-select"
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                  className="rounded-md bg-[#1d2635] border border-white/15 px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-400 cursor-pointer"
                >
                  <option>1920 × 1080</option>
                  <option>2560 × 1440</option>
                  <option>3840 × 2160</option>
                </select>
              </div>

              {/* Night Light toggle */}
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <Sun className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  <div>
                    <span className="text-sm font-medium text-slate-100 block">Night light</span>
                    <span className="text-xs text-slate-400">Use warmer colors at night</span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={nightLight}
                  aria-label="Toggle Night light"
                  data-target-id="night-toggle"
                  onClick={() => setNightLight((v) => !v)}
                  className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer ${
                    nightLight ? 'bg-sky-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${
                      nightLight ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* HDR toggle */}
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <Layers className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  <div>
                    <span className="text-sm font-medium text-slate-100 block">HDR color profile</span>
                    <span className="text-xs text-slate-400">Maintain DWM transparency accuracy</span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hdrEnabled}
                  aria-label="Toggle HDR color profile"
                  data-target-id="hdr-toggle"
                  onClick={() => setHdrEnabled((v) => !v)}
                  className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer ${
                    hdrEnabled ? 'bg-sky-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${
                      hdrEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <button
                  type="button"
                  onClick={() => onLaunchWalkthrough('dpi-scale')}
                  className="text-sky-400 hover:text-sky-300 underline underline-offset-4 cursor-pointer whitespace-nowrap"
                >
                  Guide me through scaling
                </button>
              </div>
              <button
                type="button"
                data-target-id="hdr-apply"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-md bg-white/10 hover:bg-white/15 border border-white/10 px-3.5 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                {savedNotice ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    Saved
                  </>
                ) : (
                  'Save Profile'
                )}
              </button>
            </div>
          </div>
        </section>

        {/* Secondary compact Terminal Window */}
        <section
          aria-label="Windows Terminal preview"
          onPointerDown={() => {
            setActiveApp('terminal');
            onActiveWindowChange('Windows Terminal — cargo tauri dev');
          }}
          className={`hidden xl:flex flex-col w-[300px] rounded-2xl kiro-glass transition-colors overflow-hidden ${
            activeApp === 'terminal' ? 'ring-1 ring-white/15' : ''
          }`}
        >
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/[0.07] bg-white/[0.02]">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Terminal className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <span className="font-medium">PowerShell</span>
            </div>
            <span className="text-[11px] font-mono text-slate-500">pwsh</span>
          </div>
          <div className="p-4 space-y-3 font-mono text-[11px] leading-relaxed text-slate-300">
            <p className="text-slate-500">PS C:\dev\heykiro&gt;</p>
            <p className="text-sky-300">cargo tauri dev --features vulkan</p>
            <p className="text-slate-400">
              {buildRan
                ? 'Compiled whisper-rs (vulkan) · Silero VAD ready · Registered Alt+Space'
                : 'Ready to launch transparent overlay window.'}
            </p>
            <button
              type="button"
              data-target-id="terminal-run"
              onClick={() => setBuildRan(true)}
              className="mt-1 inline-flex items-center gap-1.5 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 px-3 py-1.5 font-sans text-xs font-medium text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3 h-3" aria-hidden="true" />
              {buildRan ? 'Build Active' : 'Run Build'}
            </button>
          </div>
        </section>
      </div>

      {/* Windows 11 frosted glass taskbar */}
      <footer className="fixed bottom-0 inset-x-0 h-12 z-20 flex items-center justify-between px-5 bg-[#0b111a]/60 backdrop-blur-xl border-t border-white/[0.12] text-xs text-slate-300">
        <div className="flex items-center gap-3 whitespace-nowrap">
          <Monitor className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          <span>Desktop Preview</span>
          <span className="text-slate-600">·</span>
          <span className="font-mono tabular-nums text-slate-400">
            {resolution.replace(/\s+/g, '')} @ {Math.round(window.devicePixelRatio * 100)}% DPR
          </span>
        </div>
        <div className="hidden sm:flex items-center gap-4 text-[11px] text-slate-400 whitespace-nowrap">
          <span>Hold Alt+Space to talk</span>
          <span className="text-slate-600">·</span>
          <span className="font-mono tabular-nums">
            {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      </footer>
    </div>
  );
}
