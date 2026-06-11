import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONCRETE_VERSION_KEYS } from '../shared/version';
import {
  getOutputPathForVersion,
  getSourcePathForVersion,
  imageMapsForVersion,
  mergeImageMapsWithPriority,
  scopeOverlayImagesToVersion,
  selectLatestIsoTimestamp,
} from './build-data';

describe('selectLatestIsoTimestamp', () => {
  it('uses the newest provided timestamp', () => {
    const generatedAt = selectLatestIsoTimestamp([
      '2026-06-01T00:00:00.000Z',
      '2026-06-08T00:00:00.000Z',
      '2026-06-07T12:00:00.000Z',
    ]);

    expect(generatedAt.toISOString()).toBe('2026-06-08T00:00:00.000Z');
  });
});

describe('versioned build paths', () => {
  it('maps concrete versions to source json paths', () => {
    expect(CONCRETE_VERSION_KEYS.map(getSourcePathForVersion).map((item) => path.basename(item))).toEqual([
      '《道渊》4.9版本.json',
      '《道渊》5.0版本.json',
      '《道渊》5.1版本.json',
    ]);
  });

  it('maps latest and concrete versions to public output paths', () => {
    expect(getOutputPathForVersion('latest').replaceAll(path.sep, '/')).toMatch(/public\/data\.json$/);
    expect(getOutputPathForVersion('v49').replaceAll(path.sep, '/')).toMatch(/public\/data\/v49\.json$/);
    expect(getOutputPathForVersion('v50').replaceAll(path.sep, '/')).toMatch(/public\/data\/v50\.json$/);
    expect(getOutputPathForVersion('v51').replaceAll(path.sep, '/')).toMatch(/public\/data\/v51\.json$/);
  });

  it('merges image maps with later maps taking priority', () => {
    expect(mergeImageMapsWithPriority({ 林若悠: 'html.png', 乔梦玉: 'html-qiao.png' }, { 林若悠: 'json.png' })).toEqual({
      林若悠: 'json.png',
      乔梦玉: 'html-qiao.png',
    });
  });

  it('selects only the requested version image map with 4.9 html fallback', () => {
    const htmlImages49 = { 林若悠: 'html.png', 乔梦玉: 'html-qiao.png' };
    const mvuImages = {
      v49: { 林若悠: 'json.png' },
      v50: { 林若悠: 'v50.png' },
      v51: { 林若悠: 'v51.png' },
    };

    expect(imageMapsForVersion('v49', htmlImages49, mvuImages)).toEqual({
      v49: {
        林若悠: 'json.png',
        乔梦玉: 'html-qiao.png',
      },
      v50: {},
      v51: {},
    });
    expect(imageMapsForVersion('v50', htmlImages49, mvuImages)).toEqual({
      v49: {},
      v50: {
        林若悠: 'v50.png',
      },
      v51: {},
    });
  });

  it('keeps empty-string image overrides for the selected version', () => {
    expect(
      scopeOverlayImagesToVersion(
        {
          林若悠: {
            images: {
              v49: 'old.png',
              v50: '',
            },
          },
        },
        'v50',
      ),
    ).toEqual({
      林若悠: {
        images: {
          v50: '',
        },
      },
    });
  });
});
