/**
 * @jest-environment node
 */

import {
  APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL,
  type ApplauseLegacyGlobalLimiterRetirementRepository,
  ApplauseLegacyGlobalLimiterRetirementError,
  getApplauseLegacyGlobalLimiterKey,
  retireApplauseLegacyGlobalLimiter,
} from './legacy-global-limiter';

function retirementRedis({
  value = APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL,
  pttl = -1,
}: {
  value?: unknown;
  pttl?: number;
} = {}): {
  repository: ApplauseLegacyGlobalLimiterRetirementRepository;
  set: jest.Mock;
  get: jest.Mock;
  readPttl: jest.Mock;
} {
  const set = jest.fn().mockResolvedValue('OK');
  const get = jest.fn().mockResolvedValue(value);
  const readPttl = jest.fn().mockResolvedValue(pttl);
  return {
    repository: {
      set,
      get,
      pttl: readPttl,
    } as ApplauseLegacyGlobalLimiterRetirementRepository,
    set,
    get,
    readPttl,
  };
}

describe('legacy applause global limiter retirement', () => {
  it.each(['production', 'preview', 'development'] as const)(
    'derives the canonical %s v2 key',
    (environment) => {
      expect(getApplauseLegacyGlobalLimiterKey(environment))
        .toBe(`applause:v2:${environment}:rl:global`);
      expect(getApplauseLegacyGlobalLimiterKey(environment, 'test-root'))
        .toBe(`test-root:${environment}:rl:global`);
    },
  );

  it('sets the exact sentinel without expiry options and verifies persistence', async () => {
    const { repository, set, get, readPttl } = retirementRedis();

    await expect(retireApplauseLegacyGlobalLimiter(repository, 'preview')).resolves.toEqual({
      key: 'applause:v2:preview:rl:global',
      value: APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL,
      pttl: -1,
    });
    expect(set).toHaveBeenCalledWith(
      'applause:v2:preview:rl:global',
      APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL,
    );
    expect(get).toHaveBeenCalledWith('applause:v2:preview:rl:global');
    expect(readPttl).toHaveBeenCalledWith('applause:v2:preview:rl:global');
  });

  it.each([
    { value: 'unexpected', pttl: -1 },
    { value: APPLAUSE_LEGACY_GLOBAL_LIMITER_RETIREMENT_SENTINEL, pttl: 1_000 },
  ])('throws a stable error when verification fails for $value/$pttl', async (state) => {
    const { repository } = retirementRedis(state);
    const retirement = retireApplauseLegacyGlobalLimiter(repository, 'production');

    await expect(retirement)
      .rejects.toEqual(expect.objectContaining({
        name: 'ApplauseLegacyGlobalLimiterRetirementError',
        message: 'Legacy applause global limiter retirement could not be verified',
      }));
    await expect(retirement)
      .rejects.toBeInstanceOf(ApplauseLegacyGlobalLimiterRetirementError);
  });
});
