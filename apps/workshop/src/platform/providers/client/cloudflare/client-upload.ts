'use client';

import { z } from 'zod';

import {
  workshopR2ClientUploadGrantSchemaV1,
} from '@/platform/blob/client';

const tokenResponseSchema = z.strictObject({
  type: z.literal('blob.generate-client-token'),
  clientToken: z.string().min(1).max(16_384),
});
const completionResponseSchema = z.strictObject({
  type: z.literal('blob.upload-completed'),
  response: z.literal('ok'),
});

function uploadFile(
  file: File,
  grant: z.infer<typeof workshopR2ClientUploadGrantSchemaV1>,
  onProgress: ((percentage: number) => void) | undefined,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', grant.uploadUrl);
    request.withCredentials = false;
    request.setRequestHeader('Content-Type', grant.headers['Content-Type']);
    request.setRequestHeader('If-None-Match', grant.headers['If-None-Match']);
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.min(100, (event.loaded / event.total) * 100));
      }
    });
    request.addEventListener('error', () => reject(new TypeError('R2 upload failed')));
    request.addEventListener('abort', () => reject(new DOMException(
      'R2 upload aborted',
      'AbortError',
    )));
    request.addEventListener('load', () => {
      if (request.status < 200 || request.status >= 300) {
        reject(new TypeError('R2 upload was rejected'));
        return;
      }
      const etag = request.getResponseHeader('etag')?.replace(/^"|"$/gu, '');
      if (!etag) {
        reject(new TypeError('R2 upload response omitted its ETag'));
        return;
      }
      onProgress?.(100);
      resolve(etag);
    });
    request.send(file);
  });
}

export async function uploadWorkshopImage(
  pathname: string,
  file: File,
  options: Readonly<{
    handleUploadUrl: string;
    clientPayload: string;
    uploadGrant?: string;
    onProgress?: (percentage: number) => void;
  }>,
): Promise<void> {
  let clientToken = options.uploadGrant;
  if (clientToken === undefined) {
    const tokenResponse = await fetch(options.handleUploadUrl, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        type: 'blob.generate-client-token',
        payload: {
          pathname,
          clientPayload: options.clientPayload,
          multipart: false,
          contentType: file.type,
        },
      }),
    });
    if (!tokenResponse.ok) throw new TypeError('R2 upload grant was rejected');
    clientToken = tokenResponseSchema.parse(await tokenResponse.json()).clientToken;
  }
  const grant = workshopR2ClientUploadGrantSchemaV1.parse(
    JSON.parse(clientToken),
  );
  if (
    grant.pathname !== pathname
    || grant.contentType !== file.type
    || grant.tokenPayload !== options.clientPayload
    || grant.validUntil <= Date.now()
  ) {
    throw new TypeError('R2 upload grant does not match the selected file');
  }
  const etag = await uploadFile(file, grant, options.onProgress);
  try {
    const completion = await fetch(grant.callback.url, {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        Authorization: grant.callback.authorization,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        type: 'blob.upload-completed',
        payload: {
          blob: {
            pathname: grant.pathname,
            url: grant.stableObjectUrl,
            downloadUrl: grant.stableDownloadUrl,
            contentType: grant.contentType,
            contentDisposition: 'inline',
            etag,
          },
          tokenPayload: grant.tokenPayload,
        },
      }),
    });
    if (!completion.ok) throw new TypeError('R2 upload completion was rejected');
    completionResponseSchema.parse(await completion.json());
  } catch {
    // The PUT is already committed. Normalization HEADs the quarantine object
    // and records the same metadata, so callback uncertainty must not cancel it.
  }
}
