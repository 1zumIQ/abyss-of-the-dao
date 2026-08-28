'use client';

import { useEffect } from 'react';

import type { DraftSectionController } from './draft-editor-provider';

export const WORKSHOP_AUTOSAVE_DEBOUNCE_MS = 10_000;

export function useAutosave<Value>(
  controller: DraftSectionController<Value>,
): void {
  const { flush, snapshot } = controller;
  useEffect(() => {
    if (snapshot.state !== 'dirty' || snapshot.dirtyOrigin !== 'human') return undefined;
    const timeout = window.setTimeout(() => {
      void flush().catch(() => undefined);
    }, WORKSHOP_AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timeout);
  }, [flush, snapshot.dirtyOrigin, snapshot.generation, snapshot.state]);
}
