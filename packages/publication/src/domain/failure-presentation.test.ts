import { describe, expect, it } from 'vitest';
import { presentPublicationFailure } from './failure-presentation';

describe('presentPublicationFailure', () => {
  it.each([
    ['en', 'Publication service is temporarily unavailable. Check its status and use available recovery options.'],
    ['zh', '发布服务暂时不可用。请检查状态并使用可用的恢复方式。'],
  ] as const)('localizes known infrastructure failures in %s', (locale, expected) => {
    expect(presentPublicationFailure({ code: 'PUBLICATION_INFRASTRUCTURE_FAILED' }, locale)).toBe(expected);
  });

  it('uses a localized fallback for unknown codes without exposing diagnostic text', () => {
    const privateMarker = 'PRIVATE_PROVIDER_MARKER';
    const en = presentPublicationFailure({ code: privateMarker }, 'en');
    const zh = presentPublicationFailure({ code: privateMarker }, 'zh');
    expect(en).toMatch(/Publication could not be completed.*recovery options/u);
    expect(zh).toMatch(/发布未能完成.*恢复方式/u);
    expect(en).not.toContain(privateMarker);
    expect(zh).not.toContain(privateMarker);
  });

  it('distinguishes actionable integrity failures from infrastructure failures', () => {
    expect(presentPublicationFailure({ code: 'PUBLICATION_SOURCE_INTEGRITY_FAILED' }, 'en'))
      .toContain('integrity checks');
  });

  it.each([
    ['PUBLICATION_IMAGE_INTEGRITY_FAILED', 'image failed integrity checks'],
    ['PUBLICATION_STORAGE_RATE_LIMITED', 'rate limits were reached'],
    ['PUBLICATION_STORAGE_TIMEOUT', 'did not respond in time'],
    ['PUBLICATION_IMAGE_PROVIDER_USAGE_LIMIT', 'usage limits were reached'],
  ])('presents production failure code %s with a specific safe reason', (code, reason) => {
    expect(presentPublicationFailure({ code }, 'en')).toContain(reason);
  });

  it('does not prescribe retrying for failures that may be non-retryable', () => {
    for (const code of [
      'PUBLICATION_IMAGE_INTEGRITY_FAILED',
      'PUBLICATION_BUILD_HASH_MISMATCH',
      'PUBLICATION_IMAGE_PROVIDER_REJECTED',
      'PUBLICATION_IMAGE_PROVIDER_USAGE_LIMIT',
    ]) {
      expect(presentPublicationFailure({ code }, 'en')).not.toMatch(/\bretry\b/iu);
    }
    expect(presentPublicationFailure({ code: 'FUTURE_UNKNOWN_CODE' }, 'en')).not.toMatch(/\bretry\b/iu);
  });
});
