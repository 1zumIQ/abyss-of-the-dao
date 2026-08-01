/**
 * Runs cleanup after the browser has painted one complete frame with the
 * committed UI. This keeps route-transition state alive through the frame in
 * which vinext can still reconcile the background slot.
 */
export function afterNextPaint(callback: () => void): () => void {
  let nextFrameId: number | undefined;
  const currentFrameId = window.requestAnimationFrame(() => {
    nextFrameId = window.requestAnimationFrame(callback);
  });

  return () => {
    window.cancelAnimationFrame(currentFrameId);
    if (nextFrameId !== undefined) {
      window.cancelAnimationFrame(nextFrameId);
    }
  };
}
