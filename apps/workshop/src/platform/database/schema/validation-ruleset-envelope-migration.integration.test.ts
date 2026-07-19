import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from '@jest/globals';

import { createValidationRulesetDescriptor } from '@/modules/validation/server';
import { createWorkshopPGliteTestDatabase } from '#test/pglite-database';

const migrationDirectory = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../drizzle',
);
const compatibilityMigrationName =
  '20260719105800_workshop_ruleset_envelope_compatibility.sql';
const preCompatibilityMigrationNames = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith('.sql') && name < compatibilityMigrationName)
  .sort();
const ruleId = 'compatibility.rule';
const ruleVersion = 'v1';
const ruleDefinitionHash = 'd'.repeat(64);

function createRulesetDescriptor(rulesetVersion: string) {
  return createValidationRulesetDescriptor({
    rulesetVersion,
    rules: [{
      ordinal: 0,
      ruleId,
      ruleVersion,
      definitionHash: ruleDefinitionHash,
      severity: 'error',
      target: 'snapshot',
    }],
  });
}

function createExtendedEnvelope(rulesetVersion: string) {
  const descriptor = createRulesetDescriptor(rulesetVersion);
  return {
    descriptor,
    envelope: {
      schemaVersion: 1,
      transportExtension: 'same-version-root-extension',
      data: {
        ...descriptor,
        displayExtension: 'same-version-data-extension',
      },
    },
  };
}

async function registerRule(database: PGlite): Promise<void> {
  await database.query(`
    insert into workshop_validation_rules (rule_id, rule_version, definition_hash)
    values ($1, $2, $3)
  `, [ruleId, ruleVersion, ruleDefinitionHash]);
}

async function insertRuleset(
  database: PGlite,
  rulesetVersion: string,
  manifestHash: string,
  descriptorEnvelope: unknown,
): Promise<void> {
  await database.query(`
    insert into workshop_validation_rulesets (
      ruleset_version, manifest_hash, descriptor_envelope
    ) values ($1, $2, $3::jsonb)
  `, [rulesetVersion, manifestHash, JSON.stringify(descriptorEnvelope)]);
}

async function sealRuleset(database: PGlite, rulesetVersion: string): Promise<void> {
  await database.query(`
    insert into workshop_validation_ruleset_rules (
      ruleset_version, ordinal, rule_id, rule_version, severity, target
    ) values ($1, 0, $2, $3, 'error', 'snapshot')
  `, [rulesetVersion, ruleId, ruleVersion]);
  await database.query(`
    update workshop_validation_rulesets
    set sealed_at = statement_timestamp()
    where ruleset_version = $1
  `, [rulesetVersion]);
}

async function readStoredIdentity(database: PGlite, rulesetVersion: string) {
  const stored = await database.query<{
    data_extension: string;
    embedded_manifest_hash: string;
    manifest_hash: string;
    root_extension: string;
    sealed: boolean;
  }>(`
    select manifest_hash,
      descriptor_envelope #>> '{data,manifestHash}' as embedded_manifest_hash,
      descriptor_envelope ->> 'transportExtension' as root_extension,
      descriptor_envelope #>> '{data,displayExtension}' as data_extension,
      sealed_at is not null as sealed
    from workshop_validation_rulesets
    where ruleset_version = $1
  `, [rulesetVersion]);
  return stored.rows;
}

async function applyMigration(database: PGlite, migrationName: string): Promise<void> {
  const migration = readFileSync(resolve(migrationDirectory, migrationName), 'utf8');
  for (const statement of migration.split('--> statement-breakpoint')) {
    if (statement.trim().length > 0) await database.exec(statement);
  }
}

describe('Workshop ruleset Envelope compatibility migration', () => {
  it('persists additive root and data fields without changing canonical identity', async () => {
    const testDatabase = await createWorkshopPGliteTestDatabase();
    const { database } = testDatabase;
    const rulesetVersion = 'compatibility-current-v1';
    const { descriptor, envelope } = createExtendedEnvelope(rulesetVersion);

    try {
      await registerRule(database);
      await insertRuleset(
        database,
        rulesetVersion,
        descriptor.manifestHash,
        envelope,
      );
      await sealRuleset(database, rulesetVersion);

      expect(await readStoredIdentity(database, rulesetVersion)).toEqual([{
        data_extension: 'same-version-data-extension',
        embedded_manifest_hash: descriptor.manifestHash,
        manifest_hash: descriptor.manifestHash,
        root_extension: 'same-version-root-extension',
        sealed: true,
      }]);
      await expect(database.query(`
        update workshop_validation_rulesets
        set descriptor_envelope = descriptor_envelope || '{"late":true}'::jsonb
        where ruleset_version = $1
      `, [rulesetVersion])).rejects.toThrow('ruleset identity is immutable');
    } finally {
      await testDatabase.close();
    }
  });

  it('still rejects missing, mistyped, future, and invalid member data', async () => {
    const testDatabase = await createWorkshopPGliteTestDatabase();
    const { database } = testDatabase;

    try {
      await registerRule(database);

      await expect(insertRuleset(
        database,
        'compatibility-missing-v1',
        'a'.repeat(64),
        { schemaVersion: 1, transportExtension: true },
      )).rejects.toThrow();

      const wrongRules = createExtendedEnvelope('compatibility-wrong-v1');
      await expect(insertRuleset(
        database,
        wrongRules.descriptor.rulesetVersion,
        wrongRules.descriptor.manifestHash,
        {
          ...wrongRules.envelope,
          data: { ...wrongRules.envelope.data, rules: 'not-an-array' },
        },
      )).rejects.toThrow();

      const future = createExtendedEnvelope('compatibility-future-v1');
      await expect(insertRuleset(
        database,
        future.descriptor.rulesetVersion,
        future.descriptor.manifestHash,
        { ...future.envelope, schemaVersion: 2 },
      )).rejects.toThrow();

      const invalidMember = createExtendedEnvelope('compatibility-member-v1');
      await expect(insertRuleset(
        database,
        invalidMember.descriptor.rulesetVersion,
        invalidMember.descriptor.manifestHash,
        {
          ...invalidMember.envelope,
          data: {
            ...invalidMember.envelope.data,
            rules: [{
              ...invalidMember.envelope.data.rules[0],
              memberExtension: 'members-remain-strict',
            }],
          },
        },
      )).rejects.toThrow('descriptor contains an invalid rule identity');

      const mismatchedHash = createExtendedEnvelope('compatibility-hash-v1');
      await expect(insertRuleset(
        database,
        mismatchedHash.descriptor.rulesetVersion,
        mismatchedHash.descriptor.manifestHash,
        {
          ...mismatchedHash.envelope,
          data: {
            ...mismatchedHash.envelope.data,
            manifestHash: 'f'.repeat(64),
          },
        },
      )).rejects.toThrow();
    } finally {
      await testDatabase.close();
    }
  });

  it('replaces the strict trigger for an existing database', async () => {
    const database = new PGlite();
    const rulesetVersion = 'compatibility-upgrade-v1';
    const { descriptor, envelope } = createExtendedEnvelope(rulesetVersion);

    try {
      for (const migrationName of preCompatibilityMigrationNames) {
        await applyMigration(database, migrationName);
      }
      await registerRule(database);

      await expect(insertRuleset(
        database,
        rulesetVersion,
        descriptor.manifestHash,
        envelope,
      )).rejects.toThrow('descriptor does not match its identity');

      await applyMigration(database, compatibilityMigrationName);
      await insertRuleset(
        database,
        rulesetVersion,
        descriptor.manifestHash,
        envelope,
      );
      await sealRuleset(database, rulesetVersion);
      expect(await readStoredIdentity(database, rulesetVersion)).toEqual([{
        data_extension: 'same-version-data-extension',
        embedded_manifest_hash: descriptor.manifestHash,
        manifest_hash: descriptor.manifestHash,
        root_extension: 'same-version-root-extension',
        sealed: true,
      }]);

      const future = createExtendedEnvelope('compatibility-upgrade-future-v1');
      await expect(insertRuleset(
        database,
        future.descriptor.rulesetVersion,
        future.descriptor.manifestHash,
        { ...future.envelope, schemaVersion: 2 },
      )).rejects.toThrow();
    } finally {
      await database.close();
    }
  }, 30_000);
});
