import { z } from 'zod';

const canonicalHttpsUrlSchema = z.url().max(4_096).superRefine((value, context) => {
  const url = new URL(value);
  if (
    url.protocol !== 'https:'
    || url.username !== ''
    || url.password !== ''
    || url.hash !== ''
    || url.toString() !== value
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Expected one canonical HTTPS URL',
    });
  }
});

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
    url: canonicalHttpsUrlSchema,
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
