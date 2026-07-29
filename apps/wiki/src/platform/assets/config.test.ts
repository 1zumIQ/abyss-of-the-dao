import { describe, expect, it } from 'vitest';

import { parseAssetOriginConfig, projectAssetUrl } from './config';

describe('Wiki asset origin config', () => {
  it('projects generated character assets onto the configured origin', () => {
    expect(projectAssetUrl(
      'https://historical.example/characters/images/v1/portrait.webp?rev=1',
      'https://assets.example',
    )).toBe('https://assets.example/characters/images/v1/portrait.webp?rev=1');
    expect(projectAssetUrl(
      'https://third-party.example/avatar.png',
      'https://assets.example',
    )).toBe('https://third-party.example/avatar.png');
  });

  it('requires a valid asset origin for deployed environments', () => {
    expect(parseAssetOriginConfig({
      DAOYUAN_ENVIRONMENT: 'production',
    }).invalidVariables).toEqual(['DAOYUAN_ASSET_ORIGIN']);
    expect(parseAssetOriginConfig({
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_ASSET_ORIGIN: 'https://assets.example',
    }).invalidVariables).toEqual([]);
  });
});
