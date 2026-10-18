import { describe, expect, it } from 'vitest';
import {
  APPLAUSE_QUOTA_READ_FAILURE,
  APPLAUSE_QUOTA_READ_OK,
  APPLAUSE_QUOTA_SCRIPT,
} from './quota';

describe('applause quota Lua contract', () => {
  it('reads legacy and envelope account-day state without writes', () => {
    expect(APPLAUSE_QUOTA_SCRIPT).toMatch(/^#!lua flags=allow-key-locking/u);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain(`local OK = ${APPLAUSE_QUOTA_READ_OK}`);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain(`local FAILURE = ${APPLAUSE_QUOTA_READ_FAILURE}`);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('if #KEYS ~= 1 or #ARGV ~= 1');
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('local requested_character_id = command.data.characterId');
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('schemaVersion = SCRIPT_SCHEMA_VERSION');
    expect(APPLAUSE_QUOTA_SCRIPT).toContain(
      'character_applied_delta(account, requested_character_id)',
    );
    expect(APPLAUSE_QUOTA_SCRIPT.match(/redis\.call\("TIME"\)/gu)).toHaveLength(1);
    expect(APPLAUSE_QUOTA_SCRIPT.match(/redis\.pcall\("GET"/gu)).toHaveLength(1);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('local ACCOUNT_MAX_APPLIED = 399');
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('local ACCOUNT_DAY_SCHEMA_VERSION = 2');
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('Legacy v1: [1, dayBucket, accountAppliedDelta]');
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('decoded.schemaVersion ~= ACCOUNT_DAY_SCHEMA_VERSION');
    expect(APPLAUSE_QUOTA_SCRIPT).not.toMatch(/redis\.(?:call|pcall)\("(?:SET|HSET|DEL|EXPIRE|PEXPIRE)"/u);
  });
});
