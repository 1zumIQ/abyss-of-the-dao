'use client';

import { useEffect } from 'react';

import type { DraftSectionController } from './draft-editor-provider';

export function useAutosave<Value>(
  controller: DraftSectionController<Value>,
  delayMilliseconds = 900,
): void {
  const { flush, snapshot } = controller;
  useEffect(() => {
    if (snapshot.state !== 'dirty') return undefined;
    const timeout = window.setTimeout(() => {
      void flush().catch(() => undefined);
    }, delayMilliseconds);
    return () => window.clearTimeout(timeout);
  }, [delayMilliseconds, flush, snapshot.generation, snapshot.state]);
}
