import { useEffect, useRef, useState } from 'react';
import { isTauriRuntime, setIgnoreCursorEventsSafe } from './tauriBridge';

export interface ClickThroughState {
  isTauri: boolean;
  ignoringCursor: boolean;
  hoveredTarget: string | null;
}

/**
 * Dynamic Windows overlay click-through controller for Tauri v2.
 *
 * Sets `setIgnoreCursorEvents(true)` by default so clicks pass straight through
 * to underlying Windows 10/11 apps. Listens to global pointer movement and sets
 * `setIgnoreCursorEvents(false)` strictly while hovering elements marked with
 * `data-interactive="true"`, immediately restoring pass-through on exit.
 */
export function useClickThrough(): ClickThroughState {
  const [ignoringCursor, setIgnoringCursor] = useState(true);
  const [hoveredTarget, setHoveredTarget] = useState<string | null>(null);
  const ignoringRef = useRef(true);
  const isTauri = isTauriRuntime();

  useEffect(() => {
    // Enable pass-through immediately on mount inside Tauri desktop shell
    setIgnoreCursorEventsSafe(true);
    ignoringRef.current = true;

    const handlePointerMove = (event: PointerEvent) => {
      const target = document.elementFromPoint(event.clientX, event.clientY);
      const interactiveEl = target?.closest('[data-interactive="true"]') as HTMLElement | null;
      const shouldIgnore = !interactiveEl;
      const label = interactiveEl?.getAttribute('data-interactive-label') ?? (interactiveEl ? 'UI Surface' : null);

      if (shouldIgnore !== ignoringRef.current) {
        ignoringRef.current = shouldIgnore;
        setIgnoringCursor(shouldIgnore);
        setIgnoreCursorEventsSafe(shouldIgnore);
      }

      setHoveredTarget((prev) => (prev === label ? prev : label));
    };

    const handleWindowLeave = () => {
      if (!ignoringRef.current) {
        ignoringRef.current = true;
        setIgnoringCursor(true);
        setIgnoreCursorEventsSafe(true);
      }
      setHoveredTarget(null);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('mouseleave', handleWindowLeave);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handleWindowLeave);
    };
  }, []);

  return { isTauri, ignoringCursor, hoveredTarget };
}
