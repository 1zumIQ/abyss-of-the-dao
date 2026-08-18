'use client';

import { ImageQuickUpload } from '../../components/image-quick-upload';

interface EntryImageQuickUploadProps {
  disabled: boolean;
  onUpload: (
    file: File,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
  onUploaded: (assetId: string) => void;
}

export function EntryImageQuickUpload({
  disabled,
  onUpload,
  onUploaded,
}: EntryImageQuickUploadProps) {
  return (
    <ImageQuickUpload
      ariaLabel="上传条目图片"
      pickerAriaLabel="选择条目图片"
      disabled={disabled}
      onUpload={async (file, onProgress) => {
        onUploaded(await onUpload(file, onProgress));
      }}
    />
  );
}
