'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { useEffect, useRef } from 'react';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { ImageQuickUpload } from '../../components/image-quick-upload';

interface EntryImageQuickUploadProps {
  disabled: boolean;
  onUpload: (
    file: File,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
  onUploadingChange: (uploading: boolean) => void;
  onUploaded: (assetId: string) => void;
}

export function EntryImageQuickUpload({
  disabled,
  onUpload,
  onUploadingChange,
  onUploaded,
}: EntryImageQuickUploadProps) {
  const translateCopy = useTranslations(messages);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  return (
    <ImageQuickUpload
      ariaLabel={translateCopy("entryimagequickupload.uploadEntryImage")}
      pickerAriaLabel={translateCopy("entryimagequickupload.selectEntryImage")}
      disabled={disabled}
      onUpload={(file, onProgress) => runPromise(Effect.gen(function* () {
        onUploadingChange(true);
        const assetId = yield* portStep(() => onUpload(file, onProgress)).pipe(
          Effect.tapError(() => Effect.sync(() => {
            if (mountedRef.current) onUploadingChange(false);
          })),
        );
        if (!mountedRef.current) return;
        onUploadingChange(false);
        onUploaded(assetId);
      }))}
    />
  );
}
