import { describe, expect, it } from 'vitest';
import { buildGalleryModalBackgroundSearch } from './gallery-modal-routes';

describe('Gallery modal routes', () => {
  it('keeps Gallery filters in background state instead of the modal route', () => {
    expect(buildGalleryModalBackgroundSearch(
      '?q=%E6%9E%97&gender=%E5%A5%B3&sort=ranked&share=x&fragment=y',
    )).toBe('?q=%E6%9E%97&gender=%E5%A5%B3&sort=ranked');
    expect(buildGalleryModalBackgroundSearch(
      '?sort=legacy&share=x',
    )).toBe('?sort=legacy');
  });
});
