import { spawnSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { resolveWorkshopMigrationConnection } from './drizzle-config';

const variableName = 'STORAGE_PREVIEW_DATABASE_URL_UNPOOLED' as const;

describe('Workshop migration connection configuration', () => {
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
    expect((failure as Error).message).toBe(
      `Workshop migration configuration is invalid: ${variableName}`,
    );
    expect((failure as Error).message).not.toContain(value);
    expect((failure as Error).message).not.toContain('secret');
  });
});
