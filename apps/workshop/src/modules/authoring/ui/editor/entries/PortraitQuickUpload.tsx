'use client';

import { ImageQuickUpload } from '../../components/image-quick-upload';

export const DEFAULT_PORTRAIT_ASSET_PATH = 'assets/portrait.webp';

interface PortraitQuickUploadProps {
  disabled: boolean;
  onUpload: (
    file: File,
    path: string,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
  onUploaded: (assetId: string) => void;
}

export function PortraitQuickUpload({
  disabled,
  onUpload,
  onUploaded,
}: PortraitQuickUploadProps) {
  return (
    <ImageQuickUpload
      ariaLabel="上传主肖像"
      pickerAriaLabel="选择主肖像图片"
      disabled={disabled}
      onUpload={async (file, onProgress) => {
        const assetId = await onUpload(file, DEFAULT_PORTRAIT_ASSET_PATH, onProgress);
        onUploaded(assetId);
      }}
    />
  );
}
