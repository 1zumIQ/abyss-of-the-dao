import {
  buildCleanGalleryPath,
  buildDirectShareModalPath,
  buildShortShareModalPath,
  hasShareLandingParams,
  parseShareLandingSearchParams,
} from './shareLandingRoute';

describe('share landing route helpers', () => {
  it('detects share landing params', () => {
    expect(hasShareLandingParams(new URLSearchParams('share=abc123xyz'))).toBe(true);
    expect(hasShareLandingParams(new URLSearchParams('name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49'))).toBe(true);
    expect(hasShareLandingParams(new URLSearchParams('q=林若悠'))).toBe(false);
  });

  it('builds a clean gallery path without share landing params', () => {
    expect(buildCleanGalleryPath('/v51', new URLSearchParams('share=abc123xyz'))).toBe('/v51');
    expect(buildCleanGalleryPath('/v51', new URLSearchParams('q=%E6%9E%97%E8%8B%A5%E6%82%A0&share=abc123xyz'))).toBe(
      '/v51?q=%E6%9E%97%E8%8B%A5%E6%82%A0',
    );
    expect(buildCleanGalleryPath('/v51', new URLSearchParams('name=%E6%9E%97&version=v49&fragment=A%2BB'))).toBe(
      '/v51',
    );
  });

  it('builds short share modal paths without exposing payload content', () => {
    expect(
      buildShortShareModalPath({
        shareId: 'frag123xyz',
        version: 'v49',
        name: '林若悠',
      }),
    ).toBe('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=frag123xyz');
  });

  it('builds direct share modal paths while preserving literal plus signs', () => {
    const payload = parseShareLandingSearchParams(
      new URLSearchParams({
        name: '林若悠',
        version: 'v49',
        rev: '2',
        message: 'A+B',
        fragment: '功法/能力：C++ A+B',
      }),
    );

    expect(payload).toEqual({
      kind: 'direct',
      name: '林若悠',
      version: 'v49',
      rev: 2,
      message: 'A+B',
      fragment: '功法/能力：C++ A+B',
      expired: false,
    });
    if (payload.kind !== 'direct') {
      throw new Error('Expected direct share landing payload');
    }
    expect(buildDirectShareModalPath(payload)).toBe(
      '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?rev=2&message=A%2BB&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB',
    );
  });

  it('returns expired and invalid direct payloads explicitly', () => {
    expect(parseShareLandingSearchParams(new URLSearchParams('shareExpired=1'))).toEqual({
      kind: 'expired',
      expired: true,
    });
    expect(parseShareLandingSearchParams(new URLSearchParams('name=%E6%9E%97&version=latest'))).toEqual({
      kind: 'invalid',
      expired: false,
    });
  });
});
