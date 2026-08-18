'use client';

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
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  return (
    <ImageQuickUpload
      ariaLabel="上传条目图片"
      pickerAriaLabel="选择条目图片"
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
