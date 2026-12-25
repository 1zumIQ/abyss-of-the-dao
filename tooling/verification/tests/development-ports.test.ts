import { describe, expect, it } from 'vitest';

import {
  developmentInspectorPort,
  developmentPort,
  developmentPortOffset,
  shiftDevelopmentOriginPort,
} from '@daoyuan/config/development-ports';

const zones = ['wiki', 'workshop', 'scripts', 'check-ip', 'notifications', 'og'] as const;
const inspectedZones = ['wiki', 'workshop', 'check-ip', 'notifications', 'og'] as const;

function portsAt(offset: number) {
  const env = { DAOYUAN_DEV_PORT_OFFSET: String(offset) };
  return [
    ...zones.map((zone) => developmentPort(zone, env)),
    ...inspectedZones.map((zone) => developmentInspectorPort(zone, env)),
  ];
}

describe('developmentPortOffset', () => {
  it('defaults to zero when unset or empty', () => {
    expect(developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: undefined })).toBe(0);
    expect(developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: '' })).toBe(0);
    expect(developmentPortOffset({})).toBe(0);
  });

  it('accepts whitespace around a valid offset', () => {
    expect(developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: ' 1000' })).toBe(1000);
  });

  it.each(['abc', '-1', '1.5', 'Infinity'])('rejects %s', (value) => {
    expect(() => developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: value })).toThrow(Error);
  });

  it('shifts each listener and inspector by the same offset up to the TCP limit', () => {
    const base = portsAt(0);
    expect(base).toEqual([3000, 3001, 3002, 3003, 3004, 3005, 9231, 9232, 9233, 9234, 9235]);
    const maximum = 65_535 - Math.max(...base);
    for (const offset of [1000, maximum]) {
      expect(portsAt(offset)).toEqual(base.map((port) => port + offset));
    }
    expect(() => developmentPortOffset({ DAOYUAN_DEV_PORT_OFFSET: String(maximum + 1) })).toThrow(Error);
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
