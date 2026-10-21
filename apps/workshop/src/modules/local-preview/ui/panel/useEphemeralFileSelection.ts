'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';

export type EphemeralFileSelection = Readonly<{
  importing: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  selectedFileName: string | null;
  importFile(file: File): Promise<void>;
}>;

export function useEphemeralFileSelection(
  actions: WorkshopPreviewContextValue['actions'],
): EphemeralFileSelection {
  const [importing, setImporting] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const actionRevision = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const clearVisibleFileState = useCallback(() => {
    actionRevision.current += 1;
    if (inputRef.current) inputRef.current.value = '';
    setImporting(false);
    setSelectedFileName(null);
  }, []);

  useEffect(() => {
    window.addEventListener('pagehide', clearVisibleFileState);
    return () => {
      window.removeEventListener('pagehide', clearVisibleFileState);
      actionRevision.current += 1;
    };
  }, [clearVisibleFileState]);

  const importFile = useCallback(async (file: File) => {
    const revision = ++actionRevision.current;
    setImporting(true);
    const imported = await actions.importCardFile(file);
    if (revision !== actionRevision.current) return;
    if (imported) setSelectedFileName(file.name);
    setImporting(false);
    if (inputRef.current) inputRef.current.value = '';
  }, [actions]);

  return {
    importing,
    inputRef,
    selectedFileName,
    importFile,
  };
}
