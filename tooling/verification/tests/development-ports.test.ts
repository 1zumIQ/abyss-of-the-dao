import { describe, expect, it } from 'vitest';

import {
  developmentInspectorPort,
  developmentPort,
  developmentPortOffset,
  shiftDevelopmentOriginPort,
} from '@daoyuan/config/development-ports';

const INVALID_OFFSET_MESSAGE = /DAOYUAN_DEV_PORT_OFFSET must be an integer between 0 and \d+/;

function isAcceptedOffset(offset: number): boolean {
  try {
    developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: String(offset) });
    return true;
  } catch {
    return false;
  }
}

function findMaximumAcceptedOffset(): number {
  let low = 0;
  let high = 65_535;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (isAcceptedOffset(middle)) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

describe('developmentPortOffset', () => {
  it('defaults to zero when unset or empty', () => {
    expect(developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: undefined })).toBe(0);
    expect(developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: '' })).toBe(0);
    expect(developmentPortOffset({})).toBe(0);
  });

  it('parses non-negative integer strings', () => {
    expect(developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: '0' })).toBe(0);
    expect(developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: '1000' })).toBe(1000);
    expect(developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: ' 1000' })).toBe(1000);
  });

  it.each(['abc', '-1', '1.5', 'Infinity'])('rejects %s', (value) => {
    expect(() => developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: value }))
      .toThrow(INVALID_OFFSET_MESSAGE);
  });

  it('rejects offsets above the maximum derived inspector port', () => {
    const maximumOffset = findMaximumAcceptedOffset();
    expect(() =>
      developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: String(maximumOffset + 1) }),
    ).toThrow(INVALID_OFFSET_MESSAGE);
  });
});

describe('maximum development port offset', () => {
  const maximumOffset = findMaximumAcceptedOffset();

  it('keeps every derived inspector port within the TCP port range', () => {
    expect(maximumOffset).toBeGreaterThan(0);
    expect(
      developmentInspectorPort('notifications', {
        DAOYUAN_DEV_PORT_OFFSET: String(maximumOffset),
      }),
    ).toBeLessThanOrEqual(65_535);
    expect(() =>
      developmentInspectorPort('notifications', {
        DAOYUAN_DEV_PORT_OFFSET: String(maximumOffset + 1),
      }),
    ).toThrow(INVALID_OFFSET_MESSAGE);
  });
});

describe('developmentPort', () => {
  it('returns the base port for every zone at offset zero', () => {
    expect(developmentPort('wiki', {})).toBe(3000);
    expect(developmentPort('workshop', {})).toBe(3001);
    expect(developmentPort('scripts', {})).toBe(3002);
    expect(developmentPort('check-ip', {})).toBe(3003);
    expect(developmentPort('notifications', {})).toBe(3004);
  });

  it('shifts every zone by the configured offset', () => {
    const environment = { DAOYUAN_DEV_PORT_OFFSET: '1000' };
    expect(developmentPort('wiki', environment)).toBe(4000);
    expect(developmentPort('workshop', environment)).toBe(4001);
    expect(developmentPort('scripts', environment)).toBe(4002);
    expect(developmentPort('check-ip', environment)).toBe(4003);
    expect(developmentPort('notifications', environment)).toBe(4004);
  });
});

describe('developmentInspectorPort', () => {
  it('returns the base inspector port at offset zero', () => {
    expect(developmentInspectorPort('wiki', {})).toBe(9231);
    expect(developmentInspectorPort('workshop', {})).toBe(9232);
    expect(developmentInspectorPort('check-ip', {})).toBe(9233);
    expect(developmentInspectorPort('notifications', {})).toBe(9234);
  });

  it('shifts inspector ports by the configured offset', () => {
    const environment = { DAOYUAN_DEV_PORT_OFFSET: '1000' };
    expect(developmentInspectorPort('wiki', environment)).toBe(10_231);
    expect(developmentInspectorPort('workshop', environment)).toBe(10_232);
    expect(developmentInspectorPort('check-ip', environment)).toBe(10_233);
    expect(developmentInspectorPort('notifications', environment)).toBe(10_234);
  });
});

describe('shiftDevelopmentOriginPort', () => {
  it('returns the origin unchanged at offset zero', () => {
    expect(shiftDevelopmentOriginPort('http://127.0.0.1:3000', 0))
      .toBe('http://127.0.0.1:3000');
  });

  it('shifts an explicit port by the offset', () => {
    expect(shiftDevelopmentOriginPort('http://127.0.0.1:3000', 1000))
      .toBe('http://127.0.0.1:4000');
  });

  it('rejects an origin without an explicit port', () => {
    expect(() => shiftDevelopmentOriginPort('http://127.0.0.1', 1000))
      .toThrow(/without an explicit port/);
  });

  it('rejects a shifted port above the TCP port range', () => {
    expect(() => shiftDevelopmentOriginPort('http://127.0.0.1:65000', 1000))
      .toThrow(/invalid TCP port/);
  });

  it('shifts an https origin with an explicit port consistently', () => {
    expect(shiftDevelopmentOriginPort('https://localhost:3000', 1000))
      .toBe('https://localhost:4000');
  });
});
