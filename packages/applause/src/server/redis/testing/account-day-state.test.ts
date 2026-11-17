import { describe, expect, it } from 'vitest';
import { APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION } from '@daoyuan/applause/domain';
import {
  accountDayStateSchema,
  createAccountDayState,
  legacyAccountDayStateSchema,
  migrateAccountDayState,
} from './account-day-state';

describe('account-day persistence schema', () => {
  const dayBucket = 20_280;

  it('uses a named envelope instead of a positional array', () => {
    expect(createAccountDayState(dayBucket)).toEqual({
      schemaVersion: APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
      data: {
        dayBucket,
        accountAppliedDelta: 0,
        characterAppliedDeltas: {},
      },
    });
  });

  it('lazily migrates the legacy v1 tuple into the current envelope', () => {
    expect(migrateAccountDayState([1, dayBucket, 50], dayBucket)).toEqual({
      schemaVersion: APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
      data: {
        dayBucket,
        accountAppliedDelta: 50,
        characterAppliedDeltas: {},
      },
    });
  });

  it('documents the pre-upgrade reader boundary for the current envelope', () => {
    expect(legacyAccountDayStateSchema.safeParse(createAccountDayState(dayBucket)).success)
      .toBe(false);
  });

  it('keeps a valid current envelope unchanged', () => {
    const state = {
      schemaVersion: APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
      data: {
        dayBucket,
        accountAppliedDelta: 70,
        characterAppliedDeltas: { '7': 40, '9': 30 },
      },
    } as const;
    expect(migrateAccountDayState(state, dayBucket)).toEqual(state);
  });

  it('strips additive current fields and rejects future versions', () => {
    expect(migrateAccountDayState({
      schemaVersion: APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
      futureRoot: true,
      data: {
        dayBucket,
        accountAppliedDelta: 1,
        characterAppliedDeltas: { '7': 1 },
        futureData: true,
      },
    }, dayBucket)).toEqual(createAccountDayState(dayBucket, 1, { '7': 1 }));
    expect(() => migrateAccountDayState({
      schemaVersion: APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION + 1,
      data: { dayBucket, accountAppliedDelta: 0, characterAppliedDeltas: {} },
    }, dayBucket)).toThrow();
  });

  it('resets an expired representation before validating obsolete quota payloads', () => {
    expect(migrateAccountDayState([1, dayBucket - 1, 'obsolete'], dayBucket))
      .toEqual(createAccountDayState(dayBucket));
    expect(migrateAccountDayState({
      schemaVersion: APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
      data: {
        dayBucket: dayBucket - 1,
        accountAppliedDelta: 'obsolete',
        characterAppliedDeltas: 'obsolete',
      },
    }, dayBucket)).toEqual(createAccountDayState(dayBucket));
  });

  it('decodes the shipped legacy tuple and v2 envelope bytes as frozen literals', () => {
    // Frozen bytes of the pre-envelope Redis writer and the v2 envelope writer.
    const frozenAccountDayTupleV1Bytes = '[1,20280,50]';
    const frozenAccountDayEnvelopeV2Json =
      '{"schemaVersion":2,"data":{"dayBucket":20280,"accountAppliedDelta":50,"characterAppliedDeltas":{"2":50}}}';

    expect(migrateAccountDayState(JSON.parse(frozenAccountDayTupleV1Bytes), 20280)).toEqual({
      schemaVersion: APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
      data: {
        dayBucket: 20280,
        accountAppliedDelta: 50,
        characterAppliedDeltas: {},
      },
    });
    expect(migrateAccountDayState(JSON.parse(frozenAccountDayEnvelopeV2Json), 20280)).toEqual({
      schemaVersion: APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
      data: {
        dayBucket: 20280,
        accountAppliedDelta: 50,
        characterAppliedDeltas: { '2': 50 },
      },
    });
  });

  it('rejects future buckets, non-canonical ids, and inconsistent totals', () => {
    expect(() => migrateAccountDayState([1, dayBucket + 1, 1], dayBucket)).toThrow();
    expect(accountDayStateSchema.safeParse({
      schemaVersion: APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
      data: {
        dayBucket,
        accountAppliedDelta: 1,
        characterAppliedDeltas: { '01': 1 },
      },
    }).success).toBe(false);
    expect(accountDayStateSchema.safeParse({
      schemaVersion: APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
      data: {
        dayBucket,
        accountAppliedDelta: 1,
        characterAppliedDeltas: { '1': 2 },
      },
    }).success).toBe(false);
  });
});
