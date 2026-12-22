import { describe, expect, it } from 'vitest';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import {
  appendReadmeImage,
  assetTopFolder,
  filterInsertableImages,
  readmeFacts,
  readmeImageScopes,
} from './readme-model';

const draftId = '018f0000-0000-7000-8000-000000000001';

function asset(
  index: number,
  label: string,
  path: string,
  source: WorkshopAuthoringAssetDescriptorV1['source'] = 'draft_private',
): WorkshopAuthoringAssetDescriptorV1 {
  const assetId = `asset_018f0000-0000-7000-8000-00000000000${index}`;
  return {
    assetId,
    label,
    path,
    source,
    mimeType: 'image/webp',
    width: 512,
    height: 512,
    byteLength: 1_024,
    previewTarget: { kind: 'draft_asset', draftId, assetId, contentVersion: 'c'.repeat(64) },
  };
}

const cover = asset(1, 'Cover', 'assets/cover.webp');
const smile = asset(2, 'Smile', 'assets/characters/lin/smile.webp', 'inherited_release');
const gate = asset(3, 'Gate', 'assets/places/gate.webp', 'published_release');

describe('readmeFacts outline', () => {
  it('lists level 1 to 3 headings with their lines, outside fenced code', () => {
    const readme = '# Title\n\ntext\n## Contents ##\n```\n# not a heading\n```\n### Deep\n#### Too deep\n#no-space';
    expect(readmeFacts(readme).outline).toEqual([
      { text: 'Title', level: 1, line: 1 },
      { text: 'Contents', level: 2, line: 4 },
      { text: 'Deep', level: 3, line: 8 },
    ]);
  });
});

describe('README stats', () => {
  it('counts lines and image references', () => {
    const readme = '# A\n![x](assets/cover.webp)\n![y](assets/missing.webp)\n';
    expect(readmeFacts(readme)).toMatchObject({ lineCount: 4, imageCount: 2 });
    expect(readmeFacts('').imageCount).toBe(0);
  });

  it('skips images in fenced code, as the outline skips headings there', () => {
    const readme = '![a](assets/cover.webp)\n```md\n![b](assets/places/gate.webp)\n```\n';
    const facts = readmeFacts(readme);
    expect(facts.imageCount).toBe(1);
    expect([...facts.imagePaths]).toEqual(['assets/cover.webp']);
  });

  it('resolves referenced image paths', () => {
    expect([...readmeFacts('![a](./assets/cover.webp) ![b](assets/places/gate.webp "Gate")').imagePaths])
      .toEqual(['assets/cover.webp', 'assets/places/gate.webp']);
  });
});

describe('Insert image filters', () => {
  const assets = [cover, smile, gate];
  const inReadme = readmeFacts('![Cover](assets/cover.webp)').imagePaths;

  it('groups images by their top two folders', () => {
    expect(assetTopFolder(cover.path)).toBe('assets');
    expect(assetTopFolder(smile.path)).toBe('assets/characters');
  });

  it('offers scopes with counts', () => {
    expect(readmeImageScopes(assets, inReadme)).toEqual([
      { value: 'all', folder: null, count: 3 },
      { value: 'readme', folder: null, count: 1 },
      { value: 'new', folder: null, count: 1 },
      { value: 'folder:assets', folder: 'assets', count: 1 },
      { value: 'folder:assets/characters', folder: 'assets/characters', count: 1 },
      { value: 'folder:assets/places', folder: 'assets/places', count: 1 },
    ]);
  });

  it('filters by scope and by name or path', () => {
    expect(filterInsertableImages(assets, '', 'readme', inReadme)).toEqual([cover]);
    expect(filterInsertableImages(assets, '', 'folder:assets/places', inReadme)).toEqual([gate]);
    expect(filterInsertableImages(assets, ' SMI ', 'all', inReadme)).toEqual([smile]);
    expect(filterInsertableImages(assets, 'places', 'all', inReadme)).toEqual([gate]);
    expect(filterInsertableImages(assets, 'places', 'new', inReadme)).toEqual([]);
    expect(filterInsertableImages(assets, `${smile.label} assets/char`, 'all', inReadme)).toEqual([smile]);
  });
});

describe('appendReadmeImage', () => {
  it('appends after the last non-blank line', () => {
    expect(appendReadmeImage('# A\n\n\n', cover)).toBe('# A\n\n![Cover](assets/cover.webp)\n');
    expect(appendReadmeImage('', cover)).toBe('![Cover](assets/cover.webp)\n');
  });
});
