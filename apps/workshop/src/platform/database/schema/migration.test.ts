import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from '@jest/globals';

const workshopRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const migrationDirectory = resolve(workshopRoot, 'drizzle');
const migrations = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith('.sql'))
  .sort();
const migrationSql = migrations
  .map((name) => readFileSync(resolve(migrationDirectory, name), 'utf8'))
  .join('\n');

describe('Workshop database migration', () => {
  it('keeps a timestamped forward-only migration history', () => {
    expect(migrations.length).toBeGreaterThanOrEqual(2);
    expect(migrations[0]).toMatch(/^\d{14}_workshop_database_foundation\.sql$/);
    expect(migrations).toEqual([...new Set(migrations)].sort());
    for (const migration of migrations) expect(migration).toMatch(/^\d{14}_.+\.sql$/);
  });

  it('contains executable literals instead of generated bind placeholders', () => {
    expect(migrationSql).not.toMatch(/\$\d+/);
    expect(migrationSql).toContain('workshop_package_version_workflows_active_package_unique');
    expect(migrationSql).toContain('workshop_packages_mod_owner_publisher_fk');
    expect(migrationSql).toContain('workshop_packages_slug_length');
    expect(migrationSql).toContain('workshop_authoring_drafts_guard_update');
    expect(migrationSql).toContain('workshop_role_grants_guard_update');
    expect(migrationSql).toContain('workshop_publisher_profiles_identity_immutable');
  });

  it('keeps mutable draft quota and identity invariants in PostgreSQL', () => {
    expect(migrationSql).toContain('"mutable_draft_bytes" between 0 and 8388608');
    expect(migrationSql).toContain('"private_blob_bytes" between 0 and 134217728');
    expect(migrationSql).toContain('Draft content updates must increment revision exactly once');
    expect(migrationSql).toContain('Workshop package identity is immutable');
    expect(migrationSql).toContain('workshop_role_grants_bootstrap_once_unique');
    expect(migrationSql).toContain('workshop_role_grants_revoked_after_granted');
    expect(migrationSql).toContain('BEFORE UPDATE OR DELETE ON "workshop_role_grants"');
    expect(migrationSql).toContain('BEFORE UPDATE OR DELETE ON "workshop_publisher_profiles"');
    expect(migrationSql).toContain('workshop_reject_security_audit_event_mutation');
    expect(migrationSql).toContain('BEFORE UPDATE OR DELETE ON "workshop_security_audit_events"');
  });
});
