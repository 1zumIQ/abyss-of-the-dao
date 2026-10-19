import { describe, expect, it } from 'vitest';

import {
  resolveWorkshopRuntimeDatabaseConfig,
  WorkshopDatabaseConfigurationError,
} from './runtime-config';

const previewUrl = 'postgresql://preview:secret@ep-preview-pooler.us-east-1.aws.neon.tech/workshop';
const productionUrl = 'postgresql://production:secret@ep-prod-pooler.us-east-1.aws.neon.tech/workshop';

describe('Workshop runtime database config', () => {
  it.each([undefined, 'development', 'preview'] as const)(
    'uses only Preview for VERCEL_ENV=%s',
    (vercelEnvironment) => {
      expect(resolveWorkshopRuntimeDatabaseConfig({
        VERCEL_ENV: vercelEnvironment,
        STORAGE_PREVIEW_DATABASE_URL: previewUrl,
        STORAGE_PROD_DATABASE_URL: productionUrl,
      })).toEqual({ environment: 'preview' });
    },
  );

  it('uses Production only when VERCEL_ENV is exactly production', () => {
    expect(resolveWorkshopRuntimeDatabaseConfig({
      VERCEL_ENV: 'production',
      STORAGE_PREVIEW_DATABASE_URL: previewUrl,
      STORAGE_PROD_DATABASE_URL: productionUrl,
    })).toEqual({ environment: 'production' });
  });

  it('fails closed without falling back to the other environment', () => {
    expect(() => resolveWorkshopRuntimeDatabaseConfig({
      VERCEL_ENV: 'production',
      STORAGE_PREVIEW_DATABASE_URL: previewUrl,
    })).toThrow(WorkshopDatabaseConfigurationError);
  });

  it('accepts a standard PostgreSQL production endpoint', () => {
    expect(resolveWorkshopRuntimeDatabaseConfig({
      VERCEL_ENV: 'production',
      STORAGE_PROD_DATABASE_URL: 'postgresql://runtime:secret@database.example.com/postgres?sslmode=verify-full',
    })).toEqual({ environment: 'production' });
  });

  it('rejects malformed URLs without leaking their values', () => {
    const secret = 'must-not-leak';
    for (const connectionString of [
      `postgresql://preview:${secret}@ep-preview.us-east-1.aws.neon.tech/workshop`,
      `https://preview:${secret}@database.example.com/workshop`,
      `postgresql://preview:${secret}@database.example.com/database%2Fchild`,
      secret,
    ]) {
      try {
        resolveWorkshopRuntimeDatabaseConfig({
          VERCEL_ENV: 'preview',
          STORAGE_PREVIEW_DATABASE_URL: connectionString,
        });
        throw new Error('Expected configuration failure');
      } catch (error) {
        expect(error).toBeInstanceOf(WorkshopDatabaseConfigurationError);
        expect(String(error)).not.toContain(secret);
      }
    }
  });
});
