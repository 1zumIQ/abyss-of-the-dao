import { describe, expect, it } from 'vitest';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import {
  groupImages,
  imageFolderTree,
  imageGroupKey,
  imagePickerFolders,
  imageRailRows,
  imageTheme,
  inImageScope,
  uploadTarget,
} from './image-library';

const draftId = '019f7920-0000-7000-8000-000000000001';

function asset(path: string, source: WorkshopAuthoringAssetDescriptorV1['source'] = 'draft_private'): WorkshopAuthoringAssetDescriptorV1 {
  const assetId = `asset_${path}`;
  return {
    assetId,
    label: path,
    path,
    source,
    mimeType: 'image/webp',
    width: 8,
    height: 8,
    byteLength: 8,
    previewTarget: { kind: 'draft_asset', draftId, assetId, contentVersion: 'a'.repeat(64) },
  };
}

describe('image groups', () => {
  it('keeps a character\'s theme folders in the character\'s group and tags them by theme', () => {
    expect(imageGroupKey('assets/characters/su/battle/smile.webp')).toBe('assets/characters/su');
    expect(imageTheme('assets/characters/su/battle/smile.webp')).toBe('battle');
    expect(imageTheme('assets/characters/su/default/smile.webp')).toBe('');
    expect(imageGroupKey('assets/cover.webp')).toBe('assets');
  });

  it('groups in first-seen order', () => {
    const groups = groupImages([asset('assets/b/x.webp'), asset('assets/a/y.webp'), asset('assets/b/z.webp')]);
    expect(groups.map((group) => [group.key, group.images.length])).toEqual([['assets/b', 2], ['assets/a', 1]]);
  });

  it('scopes to new images, top-level images or a folder and its subfolders', () => {
    const top = asset('assets/cover.webp', 'published_release');
    const nested = asset('assets/characters/su/smile.webp');
    expect(inImageScope(top, 'new')).toBe(false);
    expect(inImageScope(nested, 'new')).toBe(true);
    expect(inImageScope(top, 'top')).toBe(true);
    expect(inImageScope(nested, 'assets/characters')).toBe(true);
    expect(inImageScope(nested, 'assets/char')).toBe(false);
  });
});

describe('image folder rail', () => {
  const assets = [
    ...['a', 'b', 'c', 'd', 'e'].map((name) => asset(`assets/characters/${name}/x.webp`)),
    asset('assets/characters/e/battle/y.webp'),
    asset('assets/ui/z.webp'),
  ];

  it('counts every image in a folder and below it', () => {
    const [characters, ui] = imageFolderTree(assets);
    expect([characters?.path, characters?.count, ui?.path, ui?.count]).toEqual(['assets/characters', 6, 'assets/ui', 1]);
  });

  it('opens the folders on the current path and folds long sibling lists after three and the current one', () => {
    const rows = imageRailRows(imageFolderTree(assets), 'assets/characters/e', new Set());
    expect(rows.map((row) => (row.kind === 'folder' ? row.node.name : `more ${row.folders}/${row.images}`)))
      .toEqual(['characters', 'a', 'b', 'c', 'e', 'battle', 'more 1/1', 'ui']);
  });

  it('shows every sibling once the list is expanded', () => {
    const rows = imageRailRows(imageFolderTree(assets), 'assets/characters', new Set(['assets/characters']));
    expect(rows.filter((row) => row.kind === 'folder').map((row) => row.kind === 'folder' && row.node.name))
      .toEqual(['characters', 'a', 'b', 'c', 'd', 'e', 'ui']);
  });

  it('lists picker folders two levels deep before their subfolders', () => {
    expect(imagePickerFolders(assets).map((folder) => folder.value)).toEqual([
      'assets/characters/a',
      'assets/characters/b',
      'assets/characters/c',
      'assets/characters/d',
      'assets/characters/e',
      'assets/ui',
      'assets/characters/e/battle',
    ]);
  });
});

describe('upload targets', () => {
  it('keeps the file name as the label and makes a free canonical path in the folder', () => {
    expect(uploadTarget('Portrait Front.png', 'assets/characters/su', ['assets/characters/su/portrait-front.webp']))
      .toEqual({ label: 'Portrait Front', path: 'assets/characters/su/portrait-front-2.webp' });
  });

  it('falls back to image for names without ASCII letters and never takes the cover path', () => {
    expect(uploadTarget('苏晚晴.jpg', 'assets', [])).toEqual({ label: '苏晚晴', path: 'assets/image.webp' });
    expect(uploadTarget('cover.webp', 'assets', [])).toEqual({ label: 'cover', path: 'assets/cover-2.webp' });
  });
});
