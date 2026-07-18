import { describe, expect, it } from '@jest/globals';

import { findPostgresError } from './postgres-errors';

describe('PostgreSQL error inspection', () => {
  it('finds a matching code and constraint through an arbitrary cause chain', () => {
    const postgresError = {
      code: '23505',
      constraint: 'workshop_packages_package_id_unique',
    };
    const wrapped = {
      cause: { cause: { cause: { cause: { cause: postgresError } } } },
    };

    expect(findPostgresError(wrapped, {
      code: '23505',
      constraint: 'workshop_packages_package_id_unique',
    })).toEqual(postgresError);
  });

  it('matches one of several expected constraints', () => {
    expect(findPostgresError({
      code: '23505',
      constraint: 'workshop_packages_dlc_slug_unique',
    }, {
      code: '23505',
      constraint: [
        'workshop_packages_mod_owner_slug_unique',
        'workshop_packages_dlc_slug_unique',
      ],
    })).toEqual({
      code: '23505',
      constraint: 'workshop_packages_dlc_slug_unique',
    });
  });

  it('can inspect an error by code when no constraint is required', () => {
    expect(findPostgresError({ code: '40001', constraint: 42 }, { code: '40001' }))
      .toEqual({ code: '40001' });
  });

  it('rejects mismatched or non-string PostgreSQL fields', () => {
    expect(findPostgresError({
      code: '23505',
      constraint: 'other_constraint',
    }, {
      code: '23505',
      constraint: 'expected_constraint',
    })).toBeNull();
    expect(findPostgresError({
      code: 23505,
      constraint: { toString: () => 'expected_constraint' },
    }, {
      code: '23505',
      constraint: 'expected_constraint',
    })).toBeNull();
  });

  it('stops safely when a cause chain contains a cycle', () => {
    const cyclic: { cause?: unknown } = {};
    cyclic.cause = cyclic;

    expect(findPostgresError(cyclic, { code: '23505' })).toBeNull();
  });
});
