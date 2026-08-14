'use client';

import { put, upload } from '@vercel/blob/client';

export function uploadWorkshopImage(
  pathname: string,
  file: File,
  options: Readonly<{
    handleUploadUrl: string;
    clientPayload: string;
    uploadGrant?: string;
    onProgress?: (percentage: number) => void;
  }>,
) {
  if (options.uploadGrant !== undefined) {
    return put(pathname, file, {
      access: 'private',
      contentType: file.type,
      token: options.uploadGrant,
      multipart: false,
      onUploadProgress: ({ percentage }) => options.onProgress?.(percentage),
    });
  }
  return upload(pathname, file, {
    access: 'private',
    contentType: file.type,
    handleUploadUrl: options.handleUploadUrl,
    clientPayload: options.clientPayload,
    multipart: false,
    onUploadProgress: ({ percentage }) => options.onProgress?.(percentage),
  });
}
