import { describe, expect, it } from '@jest/globals';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  decodeWorkshopConfigurationListCursor,
  encodeWorkshopConfigurationListCursor,
} from './list-cursor';

const position = {
  updatedAt: '2026-07-19T08:00:00.123456Z',
  configurationId: '01890d57-02d8-7cc1-98a1-123456789abc',
};

function base64Url(value: string): string {
  return btoa(value)
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/gu, '');
}

describe('Workshop configuration list cursor', () => {
  it('round-trips a deterministic canonical keyset position', () => {
    const first = encodeWorkshopConfigurationListCursor(position);
    const second = encodeWorkshopConfigurationListCursor({ ...position });

    expect(first).toBe(second);
    expect(decodeWorkshopConfigurationListCursor(first)).toEqual(position);
  });

  it('normalizes canonical additive cursor fields and rejects future versions', () => {
    const valid = encodeWorkshopConfigurationListCursor(position);
    expect(() => decodeWorkshopConfigurationListCursor(`${valid}=`)).toThrow();

    const future = base64Url(requireCanonicalJson({
      schemaVersion: 2,
      data: position,
    }));
    expect(() => decodeWorkshopConfigurationListCursor(future)).toThrow(
      expect.objectContaining({ code: 'CONFIGURATION_LIST_CURSOR_INVALID' }),
    );

    const extra = base64Url(requireCanonicalJson({
      schemaVersion: 1,
      extension: true,
      data: { ...position, extra: true },
    }));
    expect(decodeWorkshopConfigurationListCursor(extra)).toEqual(position);
  });

  it.each([null, true, [], ['cursor']])(
    'rejects a canonical non-object JSON root: %j',
    (root) => {
      expect(() => decodeWorkshopConfigurationListCursor(
        base64Url(requireCanonicalJson(root)),
      )).toThrow(expect.objectContaining({
        code: 'CONFIGURATION_LIST_CURSOR_INVALID',
      }));
    },
  );

  it('accepts only the database canonical UTC microsecond timestamp', () => {
    for (const updatedAt of [
      '2026-07-19T08:00:00Z',
      '2026-07-19T08:00:00.123Z',
      '2026-07-19T16:00:00.123456+08:00',
      '2026-07-19T08:00:00.1234567Z',
    ]) {
      const cursor = base64Url(requireCanonicalJson({
        schemaVersion: 1,
        data: { ...position, updatedAt },
      }));
      expect(() => decodeWorkshopConfigurationListCursor(cursor)).toThrow(
        expect.objectContaining({ code: 'CONFIGURATION_LIST_CURSOR_INVALID' }),
      );
    }
  });
});
