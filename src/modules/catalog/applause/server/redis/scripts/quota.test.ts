import {
  APPLAUSE_QUOTA_READ_FAILURE,
  APPLAUSE_QUOTA_READ_OK,
  APPLAUSE_QUOTA_SCRIPT,
} from './quota';

describe('applause quota Lua contract', () => {
  it('reads rollback-compatible account and character day state without writes', () => {
    expect(APPLAUSE_QUOTA_SCRIPT).toMatch(/^#!lua flags=allow-key-locking/u);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain(`local OK = ${APPLAUSE_QUOTA_READ_OK}`);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain(`local FAILURE = ${APPLAUSE_QUOTA_READ_FAILURE}`);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('if #KEYS ~= 2 or #ARGV > 1');
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('local requested_character_id = nil');
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('character_applied(characters, requested_character_id)');
    expect(APPLAUSE_QUOTA_SCRIPT.match(/redis\.call\("TIME"\)/gu)).toHaveLength(1);
    expect(APPLAUSE_QUOTA_SCRIPT.match(/redis\.pcall\("GET"/gu)).toHaveLength(2);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('local MAX_APPLIED = 399');
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('valid_stored_integer(decoded[1], 1, 1)');
    expect(APPLAUSE_QUOTA_SCRIPT).not.toMatch(/redis\.(?:call|pcall)\("(?:SET|HSET|DEL|EXPIRE|PEXPIRE)"/u);
  });
});
