'use client';

/**
 * Runs work after the browser has painted one complete frame with the
 * committed UI. Two nested animation frames establish the paint boundary;
 * the returned cleanup cancels either pending frame.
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
