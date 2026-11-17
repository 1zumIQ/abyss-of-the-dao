import { spawnSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { resolveWorkshopMigrationConnection, resolveWorkshopPostgresConfiguration } from './drizzle-config';

const variableName = 'STORAGE_PREVIEW_DATABASE_URL_UNPOOLED' as const;
const candidateUrl = 'postgresql://workshop_owner:private-password@database.example.com/postgres';
const candidate = {
  STORAGE_PROD_DATABASE_URL_UNPOOLED: candidateUrl,
  STORAGE_PROD_DATABASE_TARGET: JSON.stringify({ host: 'database.example.com', database: 'postgres', role: 'workshop_owner' }),
};

describe('Workshop migration connection configuration', () => {
  it('pins only the production candidate and verifies its TLS identity', () => {
    const configuration = resolveWorkshopPostgresConfiguration('production', candidate);
    expect(configuration.candidate).toBe(true);
    expect(new URL(configuration.connectionString).searchParams.get('sslmode')).toBe('verify-full');
    expect(configuration.providerProjectId).toBeNull();
  });

  it('preserves client certificate paths with full server certificate verification', () => {
    const certificatePaths = {
      sslrootcert: '../../.certs/workshop/production/server-ca.pem',
      sslcert: '../../.certs/workshop/production/ops-client.crt',
      sslkey: '../../.certs/workshop/production/ops-client.key',
    };
    const url = new URL(candidateUrl);
    url.search = new URLSearchParams({ sslmode: 'require', ...certificatePaths }).toString();

    const configuration = resolveWorkshopPostgresConfiguration('production', {
      ...candidate, STORAGE_PROD_DATABASE_URL_UNPOOLED: url.toString(),
    });

    expect(Object.fromEntries(new URL(configuration.connectionString).searchParams)).toEqual({
      sslmode: 'verify-full',
      ...certificatePaths,
    });
  });

  it.each([
    `${candidateUrl}?sslmode=disable`, `${candidateUrl}?sslmode=verify-ca`,
    `${candidateUrl}?host=other.example.com`, `${candidateUrl}?options=-crole=postgres`,
    `${candidateUrl}?channel_binding=require`,
    `${candidateUrl}?sslmode=verify-full&sslmode=disable`,
    candidateUrl.replace('workshop_owner:', 'postgres:'),
    candidateUrl.replace('database.example.com', 'other.example.com'),
    candidateUrl.replace('/postgres', '/wrong_database'),
  ])('rejects a mismatched or overridden production candidate %#', connectionString => {
    // Configuration errors carry their stable code as the message; there is no separate field.
    expect(() => resolveWorkshopPostgresConfiguration('production', {
      ...candidate, STORAGE_PROD_DATABASE_URL_UNPOOLED: connectionString,
    })).toThrow('WORKSHOP_DATABASE_CANDIDATE_CONFIGURATION_INVALID');
  });

  it('requires explicit configuration before accepting a non-Neon production database', () => {
    expect(() => resolveWorkshopPostgresConfiguration('production', {
      STORAGE_PROD_DATABASE_URL_UNPOOLED: candidateUrl,
    })).toThrow('WORKSHOP_DATABASE_CANDIDATE_CONFIGURATION_REQUIRED');
  });

  it('keeps the existing Neon Preview migration URL without a new manifest', () => {
    const environment = {
      STORAGE_PREVIEW_DATABASE_URL: 'postgresql://neondb_owner:secret@ep-preview-pooler.neon.tech/neondb?sslmode=require',
      STORAGE_PREVIEW_DATABASE_URL_UNPOOLED: 'postgresql://neondb_owner:secret@ep-preview.neon.tech/neondb?sslmode=require&channel_binding=require',
    };
    const configuration = resolveWorkshopPostgresConfiguration('preview', environment);
    expect(configuration.identity).toMatchObject({ host: 'ep-preview.neon.tech', database: 'neondb', role: 'neondb_owner' });
    expect(configuration.connectionString).toBe(environment.STORAGE_PREVIEW_DATABASE_URL_UNPOOLED);
    expect(configuration.candidate).toBe(false);
  });

  it('rejects connection options that override a Neon target', () => {
    expect(() => resolveWorkshopPostgresConfiguration('preview', {
      STORAGE_PREVIEW_DATABASE_URL_UNPOOLED: 'postgresql://operator:secret@ep-preview.neon.tech/neondb?sslmode=verify-full&host=other.example.com',
    })).toThrow('WORKSHOP_DATABASE_CONNECTION_OPTIONS_INVALID');
  });

  it('loads through the production Node ESM entrypoint', () => {
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--eval',
        "await import('./tooling/database/drizzle-config.ts')",
      ],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        env: {
          ...process.env,
          NODE_ENV: 'production',
        },
      },
    );

    expect({
      status: result.status,
      signal: result.signal,
      stderr: result.stderr,
    }).toEqual({
      status: 0,
      signal: null,
      stderr: '',
    });
  });

  it('accepts an unpooled PostgreSQL URL and derives its expected database identity', () => {
    expect(resolveWorkshopMigrationConnection(variableName, {
      [variableName]: 'postgresql://operator:secret@ep-example.test/workshop_preview?sslmode=require',
    })).toEqual({
      connectionString:
        'postgresql://operator:secret@ep-example.test/workshop_preview?sslmode=require',
      databaseName: 'workshop_preview',
    });
  });

  it.each([
    'not-a-url',
    'https://operator:secret@ep-example.test/workshop_preview',
    'postgresql://operator:secret@ep-example-pooler.test/workshop_preview',
    'postgresql://operator@ep-example.test/workshop_preview',
    'postgresql://operator:secret@ep-example.test/',
    'postgresql://operator:secret@ep-example.test/database%2Fchild',
  ])('rejects invalid or pooled URLs without exposing the value', (value) => {
    let failure: unknown;
    try {
      resolveWorkshopMigrationConnection(variableName, { [variableName]: value });
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(Error);
    // The message names the variable for the operator and never echoes its value.
    expect((failure as Error).message).toContain(variableName);
    expect((failure as Error).message).not.toContain(value);
  });
});
