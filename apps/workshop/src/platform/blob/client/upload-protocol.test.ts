import { describe, expect, it } from 'vitest';

import {
  workshopClientUploadCallbackUrlSchema,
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
  ])('rejects callbacks outside the trusted boundary: %s', (value) => {
    expect(workshopClientUploadCallbackUrlSchema.safeParse(value).success).toBe(false);
  });
});
