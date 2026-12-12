import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readWorkshopMigrationPlan } from './migration-contract';

/**
 * The SHA-256 of every merged migration, in journal order. A merged migration
 * may already have run against Preview or Production, so its bytes never
 * change: fix a mistake with a forward migration. A new migration appends its
 * own line; the failure below prints it.
 */
const ledger = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'migration-ledger.json'), 'utf8'),
) as Record<string, string>;

describe('Workshop migration ledger', () => {
  it('holds every migration, in journal order, with the bytes it was merged with', () => {
    const current = readWorkshopMigrationPlan().map(({ tag, hash }) => [tag, hash]);

    expect(current).toEqual(Object.entries(ledger));
  });
});
