import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  createWorkshopCommandEnvironment,
  readWorkshopCommandEnvironment,
} from './workshop-command-environment';

const connection = 'postgresql://workshop_owner:local-secret@database.example.com/postgres?sslmode=require';
const input = {
  STORAGE_PROD_DATABASE_URL_UNPOOLED: connection,
  STORAGE_PROD_DATABASE_TARGET: JSON.stringify({
    host: 'database.example.com', database: 'postgres', role: 'workshop_owner',
  }),
};
const preview = {
  STORAGE_PREVIEW_DATABASE_URL_UNPOOLED: 'postgresql://neondb_owner:preview-secret@ep-preview.neon.tech/neondb?sslmode=verify-full&channel_binding=require',
  STORAGE_PREVIEW_NEON_PROJECT_ID: 'preview-project',
};
const production = {
  STORAGE_PROD_DATABASE_URL_UNPOOLED: 'postgresql://neondb_owner:production-secret@ep-production.neon.tech/neondb?sslmode=verify-full',
  STORAGE_PROD_NEON_PROJECT_ID: 'production-project',
};

// These errors carry their stable code as the message; there is no separate field.
describe('Workshop database command environment', () => {
  it('loads selected database files and isolates their credentials', () => {
    const directory = mkdtempSync(join(tmpdir(), 'workshop-database-environment-'));
    try {
      expect(() => readWorkshopCommandEnvironment('production', { VERCEL_TOKEN: 'unused' }, directory))
        .toThrow('WORKSHOP_DATABASE_ENV_FILE_UNREADABLE');
      writeFileSync(join(directory, '.env.database.production'), Object.entries(production)
        .map(([key, value]) => `${key}=${value}`).join('\n'));
      writeFileSync(join(directory, '.env.database.preview'), Object.entries(preview)
        .map(([key, value]) => `${key}=${value}`).join('\n'));
      const candidateFile = join(directory, '.env.database.production.candidate');
      writeFileSync(candidateFile, Object.entries(input).map(([key, value]) => `${key}='${value}'`).join('\n'));

      expect(readWorkshopCommandEnvironment('production', {}, directory).STORAGE_PROD_DATABASE_URL_UNPOOLED)
        .toBe(production.STORAGE_PROD_DATABASE_URL_UNPOOLED);
      const previewEnvironment = readWorkshopCommandEnvironment('preview', {
        STORAGE_PROD_DATABASE_URL: connection,
        STORAGE_PROD_DATABASE_TARGET: input.STORAGE_PROD_DATABASE_TARGET,
        STORAGE_PREVIEW_DATABASE_URL: 'wrong-inherited-preview',
        PGHOST: 'wrong-inherited-host', VERCEL_TOKEN: 'provider-secret',
      }, directory);
      expect(previewEnvironment).toMatchObject({
        ...preview, DAOYUAN_ENVIRONMENT: 'preview',
        STORAGE_PREVIEW_DATABASE_URL:
          'postgresql://neondb_owner:preview-secret@ep-preview-pooler.neon.tech/neondb?sslmode=verify-full&channel_binding=require',
      });
      expect(previewEnvironment).not.toHaveProperty('STORAGE_PROD_DATABASE_URL');
      expect(previewEnvironment).not.toHaveProperty('STORAGE_PROD_DATABASE_TARGET');
      expect(previewEnvironment).not.toHaveProperty('PGHOST');
      expect(previewEnvironment).not.toHaveProperty('VERCEL_TOKEN');
      expect(readWorkshopCommandEnvironment('production', { DAOYUAN_WORKSHOP_DATABASE_ENV_FILE: candidateFile }, directory)
        .STORAGE_PROD_DATABASE_URL_UNPOOLED).toContain('database.example.com');
      expect(() => readWorkshopCommandEnvironment('production', {
        DAOYUAN_WORKSHOP_DATABASE_ENV_FILE: join(directory, 'missing.env'),
      }, directory)).toThrow('WORKSHOP_DATABASE_ENV_FILE_UNREADABLE');
    } finally {
      rmSync(directory, { recursive: true });
    }
  });

  it('does not apply a production candidate to Preview', () => {
    expect(() => createWorkshopCommandEnvironment('preview', input, {}))
      .toThrow('WORKSHOP_COMMAND_TARGET_MISMATCH');
  });

  it('uses the selected file target without inheriting Preview or provider credentials', () => {
    const environment = createWorkshopCommandEnvironment('production', input, {
      PATH: '/usr/bin', HOME: '/home/operator', HTTPS_PROXY: 'http://127.0.0.1:8080',
      STORAGE_PREVIEW_DATABASE_URL: 'existing-preview',
      PGHOST: 'wrong-host', PGUSER: 'wrong-role', VERCEL_TOKEN: 'provider-secret',
      CLOUDFLARE_API_TOKEN: 'provider-secret', DAOYUAN_AUTH_SESSION_SECRET: 'application-secret',
    });
    expect(environment).toMatchObject({ PATH: '/usr/bin', HOME: '/home/operator', HTTPS_PROXY: 'http://127.0.0.1:8080' });
    expect(environment.DAOYUAN_ENVIRONMENT).toBe('production');
    expect(environment.STORAGE_PROD_DATABASE_URL).toContain('database.example.com');
    expect(new URL(environment.STORAGE_PROD_DATABASE_URL!).searchParams.get('sslmode')).toBe('verify-full');
    expect(environment.STORAGE_PREVIEW_DATABASE_URL).toBeUndefined();
    expect(environment.PGHOST).toBeUndefined();
    expect(environment.PGUSER).toBeUndefined();
    expect(environment.VERCEL_TOKEN).toBeUndefined();
    expect(environment.CLOUDFLARE_API_TOKEN).toBeUndefined();
    expect(environment.DAOYUAN_AUTH_SESSION_SECRET).toBeUndefined();
  });
});
