import { describe, expect, it } from 'vitest';

import {
  resolveWorkshopImageUploadCallbackUrl,
  WorkshopImageUploadConfigurationError,
} from '@/modules/assets/server/upload-configuration';

describe('Workshop image asset runtime callback URL', () => {
  it.each([
    [
      'https://daoyuan.example',
      'https://daoyuan.example/workshop/api/internal/blob/upload-completed',
    ],
    [
      'https://preview.daoyuan.example/',
      'https://preview.daoyuan.example/workshop/api/internal/blob/upload-completed',
    ],
    [
      'http://127.0.0.1:3000',
      'http://127.0.0.1:3000/workshop/api/internal/blob/upload-completed',
    ],
    [
      'http://localhost:3000',
      'http://localhost:3000/workshop/api/internal/blob/upload-completed',
    ],
  ])('derives the exact callback from the configured public origin', (origin, expected) => {
    expect(resolveWorkshopImageUploadCallbackUrl({ PUBLIC_SITE_ORIGIN: origin })).toBe(expected);
  });

  it.each([
    undefined,
    '',
    'https://user:secret@daoyuan.example',
    'https://daoyuan.example/workshop',
    'https://daoyuan.example?redirect=https://attacker.example',
    'https://daoyuan.example/#fragment',
    'http://daoyuan.example',
    'http://0.0.0.0:3000',
  ])('rejects an origin that could redirect callbacks or weaken transport', (origin) => {
    let error: unknown;
    try {
      resolveWorkshopImageUploadCallbackUrl({ PUBLIC_SITE_ORIGIN: origin });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(WorkshopImageUploadConfigurationError);
    expect(error).toMatchObject({ variableName: 'PUBLIC_SITE_ORIGIN' });
    if (origin) expect((error as Error).message).not.toContain(origin);
  });
});
