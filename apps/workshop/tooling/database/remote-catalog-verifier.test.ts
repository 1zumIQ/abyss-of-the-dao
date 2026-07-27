import { describe, expect, it } from 'vitest';

import {
  normalizeWorkshopCatalogRuntimeOwnership,
  type WorkshopCatalog,
} from '../testing/database-catalog';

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
