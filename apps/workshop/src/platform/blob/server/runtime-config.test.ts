import { describe, expect, it } from '@jest/globals';

import {
  resolveWorkshopRuntimeBlobConfig,
  WorkshopBlobConfigurationError,
} from './runtime-config';

const previewPublicToken = 'vercel_blob_rw_preview_public_secret';
const previewPrivateToken = 'vercel_blob_rw_preview_private_secret';
const productionPublicToken = 'vercel_blob_rw_production_public_secret';
const productionPrivateToken = 'vercel_blob_rw_production_private_secret';

const allTokens = {
  BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPublicToken,
  BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPrivateToken,
  BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN: productionPublicToken,
  BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN: productionPrivateToken,
};

describe('Workshop runtime Blob config', () => {
  it.each([undefined, 'development', 'preview'] as const)(
    'selects only Preview stores for VERCEL_ENV=%s',
    (vercelEnvironment) => {
      expect(resolveWorkshopRuntimeBlobConfig({
        ...allTokens,
        VERCEL_ENV: vercelEnvironment,
      })).toEqual({
        environment: 'preview',
        publicToken: previewPublicToken,
        privateToken: previewPrivateToken,
      });
    },
  );

  it('selects only Production stores when VERCEL_ENV is exactly production', () => {
    expect(resolveWorkshopRuntimeBlobConfig({
      ...allTokens,
      VERCEL_ENV: 'production',
    })).toEqual({
      environment: 'production',
      publicToken: productionPublicToken,
      privateToken: productionPrivateToken,
    });
  });

  it('fails closed instead of using the other environment token', () => {
    expect(() => resolveWorkshopRuntimeBlobConfig({
      VERCEL_ENV: 'production',
      BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPublicToken,
      BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPrivateToken,
    })).toThrow(WorkshopBlobConfigurationError);
  });

  it('rejects unknown Vercel environment values', () => {
    expect(() => resolveWorkshopRuntimeBlobConfig({
      ...allTokens,
      VERCEL_ENV: 'staging',
    })).toThrow(expect.objectContaining({ variableName: 'VERCEL_ENV' }));
  });

  it('rejects a shared public/private credential', () => {
    expect(() => resolveWorkshopRuntimeBlobConfig({
      VERCEL_ENV: 'preview',
      BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPublicToken,
      BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPublicToken,
    })).toThrow(WorkshopBlobConfigurationError);
  });

  it('does not leak malformed token values', () => {
    const secret = 'must-not leak';
    try {
      resolveWorkshopRuntimeBlobConfig({
        VERCEL_ENV: 'preview',
        BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: secret,
        BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPrivateToken,
      });
      throw new Error('Expected configuration failure');
    } catch (error) {
      expect(error).toBeInstanceOf(WorkshopBlobConfigurationError);
      expect(String(error)).not.toContain(secret);
    }
  });
});
