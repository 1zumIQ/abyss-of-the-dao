import { describe, expect, it } from 'vitest';

import { parseBareHttpOriginConfig } from './config';

describe('Wiki asset origin config', () => {
  it('requires a valid asset origin for deployed environments', () => {
    expect(parseBareHttpOriginConfig({
      DAOYUAN_ENVIRONMENT: 'production',
    }, 'DAOYUAN_ASSET_ORIGIN').invalidVariables).toEqual([
      'DAOYUAN_ASSET_ORIGIN',
    ]);
    expect(parseBareHttpOriginConfig({
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_ASSET_ORIGIN: 'https://assets.example',
    }, 'DAOYUAN_ASSET_ORIGIN').invalidVariables).toEqual([]);
    expect(parseBareHttpOriginConfig({
      DAOYUAN_ENVIRONMENT: 'production',
      DAOYUAN_ASSET_ORIGIN: 'https://assets.example/path',
    }, 'DAOYUAN_ASSET_ORIGIN')).toEqual({ origin: null, invalidVariables: ['DAOYUAN_ASSET_ORIGIN'] });
  });
});
