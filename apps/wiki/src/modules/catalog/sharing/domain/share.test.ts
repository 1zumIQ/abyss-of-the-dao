import { describe, expect, it } from '@jest/globals';
import { normalizeShareLandingPayload } from './share';

describe('share payload helpers', () => {
  it('preserves canonical portrait hints for share landings', () => {
    expect(
      normalizeShareLandingPayload({
        name: '韩立',
        version: 'V52',
        portrait: ' FEMALE ',
      }),
    ).toEqual({
      name: '韩立',
      version: 'v52',
      rev: 1,
      portrait: 'female',
    });
  });

  it('drops unsupported portrait hints without rejecting the payload', () => {
    expect(
      normalizeShareLandingPayload({
        name: '韩立',
        version: 'v52',
        portrait: 'dragon',
      }),
    ).toEqual({
      name: '韩立',
      version: 'v52',
      rev: 1,
    });
  });
});
