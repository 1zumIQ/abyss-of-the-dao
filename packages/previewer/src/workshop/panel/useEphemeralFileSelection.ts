'use client';

import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

export type EphemeralFileSelection = Readonly<{
  importing: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  selectedFileName: string | null;
  importFile(file: File): Promise<void>;
  /** Forgets a file that was chosen but not read, so choosing it again counts as a change. */
  clearChoice(): void;
}>;

export function useEphemeralFileSelection(
  actions: WorkshopPreviewContextValue['actions'],
): EphemeralFileSelection {
  const [importing, setImporting] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const actionRevision = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const clearChoice = useCallback(() => {
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  const clearVisibleFileState = useCallback(() => {
    actionRevision.current += 1;
    clearChoice();
    setImporting(false);
    setSelectedFileName(null);
  }, [clearChoice]);

  useEffect(() => {
    window.addEventListener('pagehide', clearVisibleFileState);
    return () => {
      window.removeEventListener('pagehide', clearVisibleFileState);
      actionRevision.current += 1;
    };
  }, [clearVisibleFileState]);

  const importFile = useCallback((file: File) => {
    const revision = ++actionRevision.current;
    setImporting(true);
    return runPromise(Effect.map(awaitPort(actions.importCardFile(file)), (imported) => {
      if (revision !== actionRevision.current) return;
      if (imported) setSelectedFileName(file.name);
      setImporting(false);
      clearChoice();
    }));
  }, [actions, clearChoice]);

  return {
    importing,
    inputRef,
    selectedFileName,
    importFile,
    clearChoice,
  };
}
