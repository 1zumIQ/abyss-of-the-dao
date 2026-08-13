import { describe, expect, it } from 'vitest';

import {
  workshopClientUploadCallbackUrlSchema,
  workshopR2ClientUploadGrantSchemaV1,
} from './upload-protocol';

describe('Workshop client upload callback URL', () => {
  it.each([
    'https://preview.daoyuan.example/workshop/api/internal/blob/upload-completed',
    'http://127.0.0.1:3000/workshop/api/internal/blob/upload-completed',
    'http://localhost:3000/workshop/api/internal/blob/upload-completed',
    'http://[::1]:3000/workshop/api/internal/blob/upload-completed',
  ])('accepts the trusted callback boundary: %s', (value) => {
    expect(workshopClientUploadCallbackUrlSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    'http://preview.daoyuan.example/workshop/api/internal/blob/upload-completed',
    'http://127.0.0.1:3000/workshop/api/assets/uploads',
    'http://127.0.0.1:3000/workshop/api/internal/blob/upload-completed?token=private',
    'http://127.0.0.1:3000/workshop/api/internal/blob/upload-completed?',
    'http://127.0.0.1:3000/workshop/api/internal/blob/upload-completed#',
    'http://127.0.0.1:3000/workshop/api/internal/blob/upload-completed?#',
  ])('rejects callbacks outside the trusted boundary: %s', (value) => {
    expect(workshopClientUploadCallbackUrlSchema.safeParse(value).success).toBe(false);
  });

  it('keeps malformed callback and grant parsing total', () => {
    expect(() => workshopClientUploadCallbackUrlSchema.safeParse('invalid'))
      .not.toThrow();
    expect(workshopClientUploadCallbackUrlSchema.safeParse('invalid').success)
      .toBe(false);
    expect(() => workshopR2ClientUploadGrantSchemaV1.safeParse({
      schemaVersion: 1,
      pathname: 'quarantine/example',
      uploadUrl: 'https://upload.example/object',
      contentType: 'image/png',
      headers: { 'Content-Type': 'image/png', 'If-None-Match': '*' },
      callback: { url: 'invalid', authorization: 'signature' },
      tokenPayload: 'payload',
      stableObjectUrl: 'https://objects.example/object',
      stableDownloadUrl: 'https://objects.example/object',
      validUntil: 1,
    })).not.toThrow();
  });
});
