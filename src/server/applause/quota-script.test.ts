import {
  APPLAUSE_QUOTA_READ_FAILURE,
  APPLAUSE_QUOTA_READ_OK,
  APPLAUSE_QUOTA_SCRIPT,
} from './quota-script';

describe('applause quota Lua contract', () => {
  it('is a single-key read-only snapshot script with strict day-state validation', () => {
    expect(APPLAUSE_QUOTA_SCRIPT).toMatch(/^#!lua flags=allow-key-locking/u);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain(`local OK = ${APPLAUSE_QUOTA_READ_OK}`);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain(`local FAILURE = ${APPLAUSE_QUOTA_READ_FAILURE}`);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('if #KEYS ~= 1 or #ARGV ~= 0');
    expect(APPLAUSE_QUOTA_SCRIPT.match(/redis\.call\("TIME"\)/gu)).toHaveLength(1);
    expect(APPLAUSE_QUOTA_SCRIPT.match(/redis\.pcall\("GET"/gu)).toHaveLength(1);
    expect(APPLAUSE_QUOTA_SCRIPT).toContain('local MAX_APPLIED = 399');
    expect(APPLAUSE_QUOTA_SCRIPT).not.toMatch(/redis\.(?:call|pcall)\("(?:SET|HSET|DEL|EXPIRE|PEXPIRE)"/u);
  });
});
