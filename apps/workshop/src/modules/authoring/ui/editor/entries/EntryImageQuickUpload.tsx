'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/entries/messages';


import { useEffect, useRef } from 'react';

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
      onUpload={async (file, onProgress) => {
        onUploadingChange(true);
        let assetId: string;
        try {
          assetId = await onUpload(file, onProgress);
        } catch (error) {
          if (mountedRef.current) onUploadingChange(false);
          throw error;
        }
        if (!mountedRef.current) return;
        onUploadingChange(false);
        onUploaded(assetId);
      }}
    />
  );
}
