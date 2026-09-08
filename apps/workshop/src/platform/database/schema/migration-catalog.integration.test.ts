import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  readWorkshopMigrationPlan,
} from '../../../../tooling/database/migration-contract';

const sourceMigrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../drizzle',
);
const drizzleSnapshotSchema = z.object({
  id: z.uuid(),
  prevId: z.uuid(),
  tables: z.record(z.string(), z.object({
    columns: z.record(z.string(), z.unknown()),
  }).passthrough()),
  enums: z.record(z.string(), z.object({
    values: z.array(z.string()),
  }).passthrough()),
}).passthrough();

describe('Workshop migration catalog', () => {
  it('keeps the baseline and integrity entries at the start of the lineage', () => {
    const plan = readWorkshopMigrationPlan();

    expect(plan.slice(0, 2).map(({ tag, phase }) => ({ tag, phase }))).toEqual([
      {
        tag: '20260813170247_workshop_database_baseline',
        phase: 'baseline',
      },
      {
        tag: '20260813170249_workshop_database_integrity',
        phase: 'integrity',
      },
    ]);
  });

  it('chains the integrity snapshot to the complete structural baseline', async () => {
    const [baselineSnapshot, integritySnapshot] = await Promise.all([
      '20260813170247_snapshot.json',
      '20260813170249_snapshot.json',
    ].map(async (snapshotName) => drizzleSnapshotSchema.parse(JSON.parse(
      await readFile(resolve(sourceMigrationsFolder, 'meta', snapshotName), 'utf8'),
    ) as unknown)));

    expect(baselineSnapshot.prevId)
      .toBe('00000000-0000-0000-0000-000000000000');
    expect(integritySnapshot.prevId).toBe(baselineSnapshot.id);
    expect(integritySnapshot.tables).toEqual(baselineSnapshot.tables);
    expect(integritySnapshot.enums).toEqual(baselineSnapshot.enums);
    expect(integritySnapshot.tables['public.workshop_package_creation_intents'])
      .toBeDefined();
  });

  it('records the final event-driven asset structure directly in the baseline', async () => {
    const snapshot = drizzleSnapshotSchema.parse(JSON.parse(await readFile(
      resolve(
        sourceMigrationsFolder,
        'meta/20260813170247_snapshot.json',
      ),
      'utf8',
    )) as unknown);
    const uploadColumns = snapshot.tables[
      'public.workshop_image_upload_intents'
    ]?.columns;
    const privateObjectColumns = snapshot.tables[
      'public.workshop_private_image_objects'
    ]?.columns;
    const normalizationPermitColumns = snapshot.tables[
      'public.workshop_image_normalization_permits'
    ]?.columns;

    expect(uploadColumns).toBeDefined();
    expect(privateObjectColumns).toBeDefined();
    expect(normalizationPermitColumns).toBeDefined();
    expect(Object.keys(uploadColumns ?? {})).toEqual(expect.arrayContaining([
      'declared_media_type',
      'upload_deadline_at',
    ]));
    expect(Object.keys(uploadColumns ?? {})).not.toEqual(expect.arrayContaining([
      'quarantine_pathname',
      'uploaded_etag',
      'raw_reconcile_until_at',
      'raw_reconciled_at',
      'lease_expires_at',
      'ready_expires_at',
    ]));
    expect(Object.keys(normalizationPermitColumns ?? {})).not.toContain('expires_at');
    expect(Object.keys(privateObjectColumns ?? {})).not.toContain(
      'provider_write_authorized_at',
    );
    expect(Object.keys(privateObjectColumns ?? {})).not.toEqual(
      expect.arrayContaining(['reconcile_until_at', 'reconciled_at']),
    );
    expect(snapshot.enums['public.workshop_image_upload_intent_state']?.values)
      .toEqual(['reserved', 'processing', 'ready', 'attached', 'failed', 'expired']);
    expect(snapshot.enums['public.workshop_private_image_object_state']?.values)
      .toEqual(['planned', 'active', 'pending_delete', 'deleted']);
  });
});
