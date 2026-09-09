import { describe, expect, it } from 'vitest';

import {
  createWorkshopRootMetadata,
  isWorkshopIndexable,
  resolveWorkshopPublicOrigin,
} from './workshop-metadata';

describe('Workshop public metadata policy', () => {
  it('gives embedded and independent documents a same-origin policy for native login forms', () => {
    expect(createWorkshopRootMetadata({ runtimeEnvironment: 'preview' }).referrer)
      .toBe('same-origin');
  });

  it('indexes only a production deployment with a canonical HTTPS Wiki origin', () => {
    expect(isWorkshopIndexable({
      publicSiteOrigin: 'https://daoyuan.example',
      runtimeEnvironment: 'production',
    })).toBe(true);
    expect(isWorkshopIndexable({
      publicSiteOrigin: 'https://daoyuan.example',
      runtimeEnvironment: 'preview',
    })).toBe(false);
    expect(isWorkshopIndexable({ runtimeEnvironment: 'production' })).toBe(false);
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
      runtimeEnvironment: 'preview',
    }).robots).toEqual({ index: false, follow: false, noarchive: true });
  });
});
