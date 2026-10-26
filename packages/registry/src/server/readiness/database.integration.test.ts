import { afterEach, describe, expect, it } from 'vitest';

import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';

import { createDrizzleRegistryReadinessDatabasePort } from './database';

let testDatabase: WorkshopPGliteTestDatabase | undefined;

afterEach(async () => {
  await testDatabase?.close();
  testDatabase = undefined;
});

describe('Workshop Registry readiness database', () => {
  it('reads the consolidated Registry schema without a current head', async () => {
    testDatabase = await createWorkshopPGliteTestDatabase();
    const port = createDrizzleRegistryReadinessDatabasePort(
      'preview',
      testDatabase.execute,
    );

    await expect(port.readCurrentState({
      signal: new AbortController().signal,
    })).resolves.toBeNull();
  });
});
