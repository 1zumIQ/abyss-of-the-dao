import path from 'node:path';
import { describe, expect, it } from '@jest/globals';
import { CONCRETE_VERSION_KEYS } from '../src/config/versions';
import {
  getDatasetCharacterOutputPathForVersion,
  getDatasetIndexOutputPathForVersion,
  getDatasetManifestOutputPath,
  getOutputPathForVersion,
  getSourcePathForVersion,
  imageMapsForVersion,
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

  it('maps concrete versions to public output paths', () => {
    expect(getOutputPathForVersion('v49').replaceAll(path.sep, '/')).toMatch(/public\/data\/v49\.json$/);
    expect(getOutputPathForVersion('v50').replaceAll(path.sep, '/')).toMatch(/public\/data\/v50\.json$/);
    expect(getOutputPathForVersion('v51').replaceAll(path.sep, '/')).toMatch(/public\/data\/v51\.json$/);
  });

  it('maps dataset module paths for concrete versions', () => {
    expect(getDatasetManifestOutputPath().replaceAll(path.sep, '/')).toMatch(/src\/gen\/datasets\/manifest\.ts$/);
    expect(getDatasetIndexOutputPathForVersion('v51').replaceAll(path.sep, '/')).toMatch(
      /src\/gen\/datasets\/v51\/index\.json$/,
    );
    expect(getDatasetCharacterOutputPathForVersion('v51', 12).replaceAll(path.sep, '/')).toMatch(
      /src\/gen\/datasets\/v51\/characters\/12\.json$/,
    );
  });

  it('selects only the requested version image map from source json', () => {
    const mvuImages = {
      v49: { 林若悠: 'json.png' },
      v50: { 林若悠: 'v50.png' },
      v51: { 林若悠: 'v51.png' },
    };

    expect(imageMapsForVersion('v49', mvuImages)).toEqual({
      v49: {
        林若悠: 'json.png',
      },
      v50: {},
      v51: {},
    });
    expect(imageMapsForVersion('v50', mvuImages)).toEqual({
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
