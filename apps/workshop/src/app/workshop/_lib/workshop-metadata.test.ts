import { describe, expect, it } from '@jest/globals';

import {
  createWorkshopRootMetadata,
  isWorkshopIndexable,
  resolveWorkshopPublicOrigin,
} from './workshop-metadata';

describe('Workshop public metadata policy', () => {
  it('indexes only a production deployment with a canonical HTTPS Wiki origin', () => {
    expect(isWorkshopIndexable({
      publicSiteOrigin: 'https://daoyuan.example',
      vercelEnvironment: 'production',
    })).toBe(true);
    expect(isWorkshopIndexable({
      publicSiteOrigin: 'https://daoyuan.example',
      vercelEnvironment: 'preview',
    })).toBe(false);
    expect(isWorkshopIndexable({ vercelEnvironment: 'production' })).toBe(false);
  });

  it('rejects non-canonical and unsafe metadata origins', () => {
    expect(resolveWorkshopPublicOrigin('http://daoyuan.example')).toBeUndefined();
    expect(resolveWorkshopPublicOrigin('https://daoyuan.example/')).toBeUndefined();
    expect(resolveWorkshopPublicOrigin(' https://daoyuan.example')).toBeUndefined();
    expect(resolveWorkshopPublicOrigin('https://daoyuan.example/workshop')).toBeUndefined();
    expect(resolveWorkshopPublicOrigin('https://user@daoyuan.example')).toBeUndefined();
    expect(resolveWorkshopPublicOrigin('not a URL')).toBeUndefined();
  });

  it('keeps Preview metadata noindex even when it has a canonical user origin', () => {
    expect(createWorkshopRootMetadata({
      publicSiteOrigin: 'https://preview.daoyuan.example',
      vercelEnvironment: 'preview',
    }).robots).toEqual({ index: false, follow: false, noarchive: true });
  });
});
