import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from '@jest/globals';

const workshopRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const migrationDirectory = resolve(workshopRoot, 'drizzle');
const migrations = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith('.sql'))
  .sort();

describe('Workshop database migration', () => {
  it('keeps one forward-only foundation history', () => {
    expect(migrations).toHaveLength(1);
    expect(migrations[0]).toMatch(/^\d{14}_workshop_database_foundation\.sql$/);
  });

  it('contains executable literals instead of generated bind placeholders', () => {
    const sql = readFileSync(resolve(migrationDirectory, migrations[0]!), 'utf8');
    expect(sql).not.toMatch(/\$\d+/);
    expect(sql).toContain('workshop_package_version_workflows_active_package_unique');
    expect(sql).toContain('workshop_packages_mod_owner_publisher_fk');
    expect(sql).toContain('workshop_authoring_drafts_guard_update');
    expect(sql).toContain('workshop_role_grants_guard_update');
    expect(sql).toContain('workshop_publisher_profiles_identity_immutable');
  });

  it('keeps mutable draft quota and identity invariants in PostgreSQL', () => {
    const sql = readFileSync(resolve(migrationDirectory, migrations[0]!), 'utf8');
    expect(sql).toContain('"mutable_draft_bytes" between 0 and 8388608');
    expect(sql).toContain('"private_blob_bytes" between 0 and 134217728');
    expect(sql).toContain('Draft content updates must increment revision exactly once');
    expect(sql).toContain('Workshop package identity is immutable');
  });
});
