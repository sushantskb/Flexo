import { useCallback, useRef } from "react";

// Count time while the player actually advances. Seeking changes the media
// position without adding watch time; pausing or hiding the tab also stops it.
export default function usePlaybackWatchTime() {
  const previous = useRef<{ position: number; at: number } | null>(null);
  const pending = useRef(0);

  const onTimeUpdate = useCallback((position: number, playing: boolean) => {
    const now = performance.now();
    const last = previous.current;
    previous.current = { position, at: now };
    if (!last || !playing || document.visibilityState !== "visible") return;
    const elapsed = (now - last.at) / 1000;
    const advanced = position - last.position;
    if (elapsed > 0 && elapsed < 10 && advanced > 0 && advanced <= elapsed * 2 + 1) {
      pending.current += Math.min(advanced, elapsed * 2);
    }
  }, []);

  const takePending = useCallback(() => {
    const seconds = pending.current;
    pending.current = 0;
    return seconds;
  }, []);

  const restorePending = useCallback((seconds: number) => {
    pending.current += seconds;
  }, []);

  const resetPosition = useCallback(() => {
    previous.current = null;
  }, []);

  return { onTimeUpdate, takePending, restorePending, resetPosition };
}
