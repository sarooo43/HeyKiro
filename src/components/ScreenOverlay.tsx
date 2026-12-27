import { ArrowRight, X } from 'lucide-react';
import type { LogicalBox, LogicalPoint, StepTag } from '../lib/spatialParser';

interface ScreenOverlayProps {
  boxes: LogicalBox[];
  points: LogicalPoint[];
  step: StepTag | null;
  hasNextStep: boolean;
  onNextStep: () => void;
  onDismiss: () => void;
}

/**
 * Full-viewport click-through overlay rendering DPI-accurate bounding boxes,
 * floating action tooltips, and multi-step walkthrough controls.
 */
export function ScreenOverlay({
  boxes,
  points,
  step,
  hasNextStep,
  onNextStep,
  onDismiss,
}: ScreenOverlayProps) {
  if (boxes.length === 0 && points.length === 0) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[45] pointer-events-none"
      data-testid="screen-overlay"
      aria-live="polite"
    >
      {/* Bounding boxes ([BOX:x,y,width,height]) mapped to logical CSS pixels */}
      {boxes.map((box, idx) => (
        <div
          key={`box-${idx}`}
          className="fixed rounded-lg border-2 border-sky-400/95 bg-sky-400/10 kiro-highlight-box transition-all duration-300"
          style={{
            left: `${box.x - 4}px`,
            top: `${box.y - 4}px`,
            width: `${box.width + 8}px`,
            height: `${box.height + 8}px`,
          }}
        >
          {/* Corner anchor ticks */}
          <span className="absolute -top-1 -left-1 w-2.5 h-2.5 border-t-2 border-l-2 border-sky-200 rounded-tl-sm" />
          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 border-t-2 border-r-2 border-sky-200 rounded-tr-sm" />
          <span className="absolute -bottom-1 -left-1 w-2.5 h-2.5 border-b-2 border-l-2 border-sky-200 rounded-bl-sm" />
          <span className="absolute -bottom-1 -right-1 w-2.5 h-2.5 border-b-2 border-r-2 border-sky-200 rounded-br-sm" />
        </div>
      ))}

      {/* Point tooltips ([POINT:x,y:Short Action Label]) */}
      {points.map((pt, idx) => {
        const flipAbove = pt.y > window.innerHeight - 160;
        const leftClamped = Math.min(Math.max(pt.x, 150), window.innerWidth - 200);
        const topPos = flipAbove ? Math.max(16, pt.y - 72) : pt.y + 34;

        return (
          <div
            key={`pt-${idx}`}
            data-interactive="true"
            data-interactive-label="Guidance Tooltip"
            className="fixed pointer-events-auto flex items-center gap-2 rounded-xl bg-[#0d141f]/75 backdrop-blur-xl border border-sky-300/40 px-3.5 py-2 shadow-[0_18px_48px_rgba(0,0,0,0.45)] transition-transform duration-300"
            style={{
              left: `${leftClamped}px`,
              top: `${topPos}px`,
              transform: 'translateX(-50%)',
            }}
          >
            <span className="text-xs font-medium text-slate-100 whitespace-nowrap">
              {step ? `Step ${step.current}/${step.total} · ` : ''}
              {pt.label}
            </span>
            {hasNextStep && (
              <button
                type="button"
                onClick={onNextStep}
                className="inline-flex items-center gap-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-[11px] px-2 py-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Next
                <ArrowRight className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Clear highlight"
              className="rounded p-1 text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
