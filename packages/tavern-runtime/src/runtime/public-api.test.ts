// @vitest-environment node

import { describe, expect, it } from 'vitest';

import {
  DAOYUAN_WORKSHOP_API_ERROR_CODES,
  DaoyuanWorkshopApiError,
} from './public-api';

describe('Daoyuan Workshop public API', () => {
  it('exposes six actionable codes without internal diagnostics', () => {
    expect(DAOYUAN_WORKSHOP_API_ERROR_CODES).toEqual([
      'WORKSHOP_ENTRIES_INVALID',
      'WORKSHOP_ENTRIES_READ_FAILED',
      'WORKSHOP_IMAGES_EMPTY',
      'WORKSHOP_IMAGES_INVALID',
      'WORKSHOP_IMAGES_READ_FAILED',
      'WORKSHOP_API_STALE',
    ]);

    for (const code of DAOYUAN_WORKSHOP_API_ERROR_CODES) {
      const error = new DaoyuanWorkshopApiError(code);

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe(code);
      expect(error).not.toHaveProperty('cause');
      expect(error).not.toHaveProperty('diagnostic');
      expect(error).not.toHaveProperty('reason');
    }
  });
});
