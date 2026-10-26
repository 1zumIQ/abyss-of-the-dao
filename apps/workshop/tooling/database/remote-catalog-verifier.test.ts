import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

import {
  normalizeWorkshopCatalogRuntimeOwnership,
  workshopCatalogQueries,
  type WorkshopCatalog,
} from '@daoyuan/database/tooling/workshop/database-catalog';
import { isWorkshopRemoteOwnershipPolicySafe } from './remote-catalog-verifier';

const emptyCatalog = {
  namespace: [],
  enums: [],
  sequences: [],
  tables: [],
  columns: [],
  constraints: [],
  indexes: [],
  functions: [],
  triggers: [],
  defaultPrivileges: [],
} satisfies WorkshopCatalog;

describe('Workshop remote catalog verifier', () => {
  it('reads default privileges only for the current role', async () => {
    const database = new PGlite();
    try {
      await database.exec(`
        CREATE ROLE platform_owner;
        ALTER DEFAULT PRIVILEGES FOR ROLE platform_owner
          GRANT SELECT ON TABLES TO PUBLIC;
        ALTER DEFAULT PRIVILEGES FOR ROLE platform_owner IN SCHEMA public
          GRANT USAGE ON SEQUENCES TO PUBLIC;
        ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO PUBLIC;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
          GRANT USAGE ON SEQUENCES TO PUBLIC;
      `);
      const result = await database.query(workshopCatalogQueries.defaultPrivileges);
      expect(result.rows).toMatchObject([
        { schema_name: '', object_type: 'r' },
        { schema_name: 'public', object_type: 'S' },
      ]);
    } finally {
      await database.close();
    }
  });

  it('accepts PostgreSQL 17 database-owner schema ownership only for the DB owner', () => {
    const policy = {
      databaseOwnedByCurrentRole: true,
      namespaceOwnedByCurrentRole: false,
      namespaceOwnedByDatabaseOwner: true,
      foreignOwnerCount: 0,
      publicWorkshopGrantCount: 0,
      foreignWorkshopGrantCount: 0,
      defaultPrivilegeCount: 0,
      invalidConstraintCount: 0,
      invalidIndexCount: 0,
      disabledTriggerCount: 0,
    };

    expect(isWorkshopRemoteOwnershipPolicySafe(policy)).toBe(true);
    expect(isWorkshopRemoteOwnershipPolicySafe({
      ...policy,
      databaseOwnedByCurrentRole: false,
    })).toBe(false);
    expect(isWorkshopRemoteOwnershipPolicySafe({
      ...policy,
      namespaceOwnedByDatabaseOwner: false,
    })).toBe(false);
    expect(isWorkshopRemoteOwnershipPolicySafe({
      ...policy,
      namespaceOwnedByCurrentRole: true,
      namespaceOwnedByDatabaseOwner: false,
    })).toBe(true);
  });

  it('normalizes only provider-local ownership and ACL fields', () => {
    const catalog: WorkshopCatalog = {
      ...emptyCatalog,
      tables: [
        JSON.stringify({
          table_name: 'workshop_packages',
          owner_name: 'provider_owner',
          acl: '{provider_owner=arwdDxt/provider_owner}',
          relpersistence: 'p',
        }),
      ],
      functions: [
        JSON.stringify({
          function_name: 'workshop_guard',
          identity_arguments: '',
          owner_name: 'provider_owner',
          acl: null,
          definition: 'CREATE FUNCTION workshop_guard() RETURNS trigger',
        }),
      ],
    };

    expect(normalizeWorkshopCatalogRuntimeOwnership(catalog)).toEqual({
      ...emptyCatalog,
      tables: [
        JSON.stringify({
          table_name: 'workshop_packages',
          relpersistence: 'p',
        }),
      ],
      functions: [
        JSON.stringify({
          function_name: 'workshop_guard',
          identity_arguments: '',
          definition: 'CREATE FUNCTION workshop_guard() RETURNS trigger',
        }),
      ],
    });
  });

  it('keeps structural changes visible after ownership normalization', () => {
    const left: WorkshopCatalog = {
      ...emptyCatalog,
      columns: [JSON.stringify({
        table_name: 'workshop_packages',
        column_name: 'package_id',
        owner_name: 'left',
        data_type: 'uuid',
      })],
    };
    const right: WorkshopCatalog = {
      ...emptyCatalog,
      columns: [JSON.stringify({
        table_name: 'workshop_packages',
        column_name: 'package_id',
        owner_name: 'right',
        data_type: 'text',
      })],
    };

    expect(normalizeWorkshopCatalogRuntimeOwnership(left)).not.toEqual(
      normalizeWorkshopCatalogRuntimeOwnership(right),
    );
  });
});
