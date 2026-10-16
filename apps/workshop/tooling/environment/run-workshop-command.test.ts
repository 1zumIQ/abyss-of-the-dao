import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  createWorkshopCommandEnvironment,
  parseWorkshopEnvironmentCommand,
  readWorkshopCommandEnvironment,
} from './run-workshop-command';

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

describe('Workshop database command environment', () => {
  it('parses one explicit target and preserves administrator arguments', () => {
    expect(parseWorkshopEnvironmentCommand(['preview', 'db:grant-admin', '--environment', 'preview', '--apply']))
      .toEqual({ target: 'preview', command: ['db:grant-admin', '--environment', 'preview', '--apply'] });
  });

  it.each([
    { args: [] }, { args: ['development', 'db:preflight:preview'] },
    { args: ['production'] }, { args: ['production', '--shell-command'] },
  ])(
    'rejects an invalid command shape %#', ({ args }) => {
      expect(() => parseWorkshopEnvironmentCommand(args)).toThrow('WORKSHOP_DATABASE_COMMAND_ARGUMENTS_INVALID');
    },
  );

  it('loads selected database files and isolates their credentials', () => {
    const directory = mkdtempSync(join(tmpdir(), 'workshop-database-environment-'));
    const command = { target: 'production', command: ['db:preflight:production'] } as const;
    try {
      expect(() => readWorkshopCommandEnvironment(command, { VERCEL_TOKEN: 'unused' }, directory))
        .toThrow('WORKSHOP_DATABASE_ENV_FILE_UNREADABLE');
      writeFileSync(join(directory, '.env.database.production'), Object.entries(production)
        .map(([key, value]) => `${key}=${value}`).join('\n'));
      writeFileSync(join(directory, '.env.database.preview'), Object.entries(preview)
        .map(([key, value]) => `${key}=${value}`).join('\n'));
      const candidateFile = join(directory, '.env.database.production.candidate');
      writeFileSync(candidateFile, Object.entries(input).map(([key, value]) => `${key}='${value}'`).join('\n'));

      expect(readWorkshopCommandEnvironment(command, {}, directory).STORAGE_PROD_DATABASE_URL_UNPOOLED)
        .toBe(production.STORAGE_PROD_DATABASE_URL_UNPOOLED);
      const previewEnvironment = readWorkshopCommandEnvironment({
        target: 'preview', command: ['db:grant-admin', '--environment', 'preview'],
      }, {
        STORAGE_PROD_DATABASE_URL: connection,
        STORAGE_PROD_DATABASE_TARGET: input.STORAGE_PROD_DATABASE_TARGET,
        STORAGE_PREVIEW_DATABASE_URL: 'wrong-inherited-preview',
        PGHOST: 'wrong-inherited-host', VERCEL_TOKEN: 'provider-secret',
      }, directory);
      expect(previewEnvironment).toMatchObject({
        ...preview, DAOYUAN_ENVIRONMENT: 'preview', VERCEL_ENV: 'preview',
        STORAGE_PREVIEW_DATABASE_URL:
          'postgresql://neondb_owner:preview-secret@ep-preview-pooler.neon.tech/neondb?sslmode=verify-full&channel_binding=require',
      });
      expect(previewEnvironment).not.toHaveProperty('STORAGE_PROD_DATABASE_URL');
      expect(previewEnvironment).not.toHaveProperty('STORAGE_PROD_DATABASE_TARGET');
      expect(previewEnvironment).not.toHaveProperty('PGHOST');
      expect(previewEnvironment).not.toHaveProperty('VERCEL_TOKEN');
      expect(readWorkshopCommandEnvironment(command, { DAOYUAN_WORKSHOP_DATABASE_ENV_FILE: candidateFile }, directory)
        .STORAGE_PROD_DATABASE_URL_UNPOOLED).toContain('database.example.com');
      expect(() => readWorkshopCommandEnvironment(command, {
        DAOYUAN_WORKSHOP_DATABASE_ENV_FILE: join(directory, 'missing.env'),
      }, directory)).toThrow('WORKSHOP_DATABASE_ENV_FILE_UNREADABLE');
    } finally {
      rmSync(directory, { recursive: true });
    }
  });

  it('does not apply a production candidate to Preview or unrelated operations', () => {
    expect(() => createWorkshopCommandEnvironment({ target: 'preview', command: ['db:preflight:preview'] }, input, {}))
      .toThrow('WORKSHOP_COMMAND_TARGET_MISMATCH');
    expect(() => createWorkshopCommandEnvironment({
      target: 'production', command: ['db:grant-admin', '--environment', 'preview', '--apply'],
    }, input, {})).toThrow('WORKSHOP_COMMAND_TARGET_MISMATCH');
    for (const script of ['db:migrate:preview', 'registry:adopt-current:production', 'build']) {
      expect(() => createWorkshopCommandEnvironment({ target: 'production', command: [script] }, input, {}))
        .toThrow('WORKSHOP_DATABASE_COMMAND_UNSUPPORTED');
    }
  });

  it('uses the selected file target without inheriting Preview or provider credentials', () => {
    const environment = createWorkshopCommandEnvironment({
      target: 'production', command: ['db:grant-admin', '--environment', 'production'],
    }, input, {
      PATH: '/usr/bin', HOME: '/home/operator', HTTPS_PROXY: 'http://127.0.0.1:8080',
      STORAGE_PREVIEW_DATABASE_URL: 'existing-preview',
      PGHOST: 'wrong-host', PGUSER: 'wrong-role', VERCEL_TOKEN: 'provider-secret',
      CLOUDFLARE_API_TOKEN: 'provider-secret', DAOYUAN_AUTH_SESSION_SECRET: 'application-secret',
    });
    expect(environment).toMatchObject({ PATH: '/usr/bin', HOME: '/home/operator', HTTPS_PROXY: 'http://127.0.0.1:8080' });
    expect(environment.VERCEL_ENV).toBe('production');
    expect(environment.STORAGE_PROD_DATABASE_URL).toContain('database.example.com');
    expect(new URL(environment.STORAGE_PROD_DATABASE_URL!).searchParams.get('sslmode')).toBe('verify-full');
    expect(environment.STORAGE_PREVIEW_DATABASE_URL).toBeUndefined();
    expect(environment.PGHOST).toBeUndefined();
    expect(environment.PGUSER).toBeUndefined();
    expect(environment.VERCEL_TOKEN).toBeUndefined();
    expect(environment.CLOUDFLARE_API_TOKEN).toBeUndefined();
    expect(environment.DAOYUAN_AUTH_SESSION_SECRET).toBeUndefined();
  });

  it('preserves Neon recovery metadata without accepting a production candidate for rebaseline', () => {
    const environment = createWorkshopCommandEnvironment({ target: 'preview', command: ['db:rebaseline:preview'] }, {
      ...preview, STORAGE_PROD_NEON_PROJECT_ID: production.STORAGE_PROD_NEON_PROJECT_ID,
    }, {});
    expect(environment.STORAGE_PREVIEW_NEON_PROJECT_ID).toBe(preview.STORAGE_PREVIEW_NEON_PROJECT_ID);
    expect(environment.STORAGE_PROD_NEON_PROJECT_ID).toBe(production.STORAGE_PROD_NEON_PROJECT_ID);
    expect(environment.STORAGE_PROD_DATABASE_URL_UNPOOLED).toBeUndefined();
    expect(() => createWorkshopCommandEnvironment({ target: 'production', command: ['db:rebaseline:production'] }, input, {}))
      .toThrow('WORKSHOP_DATABASE_COMMAND_UNSUPPORTED');
  });

  it('passes only explicitly configured legacy Registry inputs and rejects missing ones', () => {
    const command = { target: 'production', command: ['registry:adopt-current:production'] } as const;
    const registry = {
      BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN: 'public-token',
      BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN: 'private-token',
      DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://legacy-blob.example.com',
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: 'configured-public-key-registry',
    };
    const environment = createWorkshopCommandEnvironment(command, { ...production, ...registry }, {
      BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: 'wrong-preview-token',
      VERCEL_TOKEN: 'unused-provider-token',
    });
    expect(environment).toMatchObject({ ...registry, ...production });
    expect(environment.BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN).toBeUndefined();
    expect(environment.VERCEL_TOKEN).toBeUndefined();
    expect(() => createWorkshopCommandEnvironment(command, production, registry))
      .toThrow('WORKSHOP_REGISTRY_ENVIRONMENT_CONFIGURATION_REQUIRED');
  });

  it('rejects a production command or explicit environment under Preview', () => {
    expect(() => createWorkshopCommandEnvironment({ target: 'preview', command: ['db:migrate:production'] }, preview, {}))
      .toThrow('WORKSHOP_DATABASE_COMMAND_UNSUPPORTED');
    expect(() => createWorkshopCommandEnvironment({
      target: 'preview', command: ['db:grant-admin', '--environment', 'production'],
    }, preview, {})).toThrow('WORKSHOP_COMMAND_TARGET_MISMATCH');
  });
});
