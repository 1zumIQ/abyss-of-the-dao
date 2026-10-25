import { afterEach, describe, expect, it } from 'vitest';

import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';

import { createDrizzleRegistryReadinessDatabasePort } from './registry-readiness-database';

let testDatabase: WorkshopPGliteTestDatabase | undefined;

afterEach(async () => {
  await testDatabase?.close();
  testDatabase = undefined;
});

describe('Workshop Registry readiness database', () => {
  it('reads the consolidated Registry schema without a current head', async () => {
    testDatabase = await createWorkshopPGliteTestDatabase();
    const port = createDrizzleRegistryReadinessDatabasePort(
      {
        DAOYUAN_ENVIRONMENT: 'preview',
        STORAGE_PREVIEW_DATABASE_URL: (
          'postgresql://test:test@workshop-pooler.example/neondb?sslmode=require'
        ),
      },
      testDatabase.execute,
    );

    await expect(port.readCurrentState({
      signal: new AbortController().signal,
    })).resolves.toBeNull();
  });
});
