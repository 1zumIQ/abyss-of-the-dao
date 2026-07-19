import { describe, expect, it } from '@jest/globals';

import { MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES } from '@/platform/browser-json';

import { WORKSHOP_AUTHORING_READ_RESPONSE_MAX_BYTES } from './read-model';

describe('Workshop authoring read-model response budget', () => {
  it('uses the shared browser and RSC byte ceiling', () => {
    expect(WORKSHOP_AUTHORING_READ_RESPONSE_MAX_BYTES)
      .toBe(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES);
  });
});
