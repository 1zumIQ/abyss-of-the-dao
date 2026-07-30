'use client';

import { upload } from '@vercel/blob/client';

export function uploadWorkshopImage(
  pathname: string,
  file: File,
  options: Readonly<{
    handleUploadUrl: string;
    clientPayload: string;
    onProgress?: (percentage: number) => void;
  }>,
) {
  return upload(pathname, file, {
    access: 'private',
    contentType: file.type,
    handleUploadUrl: options.handleUploadUrl,
    clientPayload: options.clientPayload,
    multipart: false,
    onUploadProgress: ({ percentage }) => options.onProgress?.(percentage),
  });
}
