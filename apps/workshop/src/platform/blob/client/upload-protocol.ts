import { z } from 'zod';

function canonicalUrlSchema(
  maximumLength: number,
  message: string,
  accepts: (url: URL, source: string) => boolean,
) {
  return z.string().max(maximumLength).refine((value) => {
    try {
      const url = new URL(value);
      return url.username === ''
        && url.password === ''
        && url.hash === ''
        && url.toString() === value
        && accepts(url, value);
    } catch {
      return false;
    }
  }, message);
}

const canonicalHttpsUrlSchema = canonicalUrlSchema(
  4_096,
  'Expected one canonical HTTPS URL',
  url => url.protocol === 'https:',
);

export const WORKSHOP_CLIENT_UPLOAD_CALLBACK_PATH =
  '/workshop/api/internal/blob/upload-completed' as const;

export const workshopClientUploadCallbackUrlSchema = canonicalUrlSchema(
  2_048,
  'Expected one trusted Workshop upload callback URL',
  (url, source) => {
    const isLoopback = url.hostname === '127.0.0.1'
      || url.hostname === 'localhost'
      || url.hostname === '[::1]';
    return (url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback))
      && url.pathname === WORKSHOP_CLIENT_UPLOAD_CALLBACK_PATH
      && url.search === ''
      && !source.includes('?')
      && !source.includes('#');
  },
);

export const workshopR2ClientUploadGrantSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  pathname: z.string().min(1).max(1_024),
  uploadUrl: canonicalHttpsUrlSchema,
  contentType: z.string().min(1).max(255),
  headers: z.strictObject({
    'Content-Type': z.string().min(1).max(255),
    'If-None-Match': z.literal('*'),
  }),
  callback: z.strictObject({
    url: workshopClientUploadCallbackUrlSchema,
    authorization: z.string().min(1).max(8_192),
  }),
  tokenPayload: z.string().min(1).max(4_096),
  stableObjectUrl: canonicalHttpsUrlSchema,
  stableDownloadUrl: canonicalHttpsUrlSchema,
  validUntil: z.number().int().positive().safe(),
});

export type WorkshopR2ClientUploadGrantV1 = z.infer<
  typeof workshopR2ClientUploadGrantSchemaV1
>;
