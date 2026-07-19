import { describe, expect, it } from '@jest/globals';

import { MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES } from '@/platform/browser-json';

import { assertWorkshopConfigurationBrowserResponseSize } from './browser-response';

function textValueAtEnvelopeBytes(byteLength: number) {
  const empty = { text: '' };
  const fixedBytes = Buffer.byteLength(JSON.stringify({
    schemaVersion: 1,
    data: empty,
  }), 'utf8');
  return { text: 'x'.repeat(byteLength - fixedBytes) };
}

describe('Workshop configuration browser response limit', () => {
  it('allows the exact UTF-8 byte ceiling and rejects one byte above it', () => {
    const exact = textValueAtEnvelopeBytes(
      MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
    );
    expect(assertWorkshopConfigurationBrowserResponseSize(exact)).toBe(exact);

    expect(() => assertWorkshopConfigurationBrowserResponseSize({
      text: `${exact.text}x`,
    })).toThrow(expect.objectContaining({
      code: 'CONFIGURATION_RESPONSE_TOO_LARGE',
    }));
  });

  it('counts multibyte text by serialized UTF-8 bytes', () => {
    const value = {
      text: '界'.repeat(Math.ceil(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES / 3)),
    };
    expect(value.text.length).toBeLessThan(
      MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
    );
    expect(() => assertWorkshopConfigurationBrowserResponseSize(value)).toThrow(
      expect.objectContaining({ code: 'CONFIGURATION_RESPONSE_TOO_LARGE' }),
    );
  });
});
