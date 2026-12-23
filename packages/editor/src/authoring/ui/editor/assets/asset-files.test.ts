import { describe, expect, it } from 'vitest';

import {
  assetPathError,
  formatBytes,
  pickImageFile,
  selectedImageFile,
  selectedImageFiles,
  styleNameError,
  uniqueAssetPath,
} from './asset-files';

function fakeFile(type: string, name = 'image'): File {
  return { name, type } as File;
}

describe('pickImageFile', () => {
  it('returns null for empty or missing file lists', () => {
    expect(pickImageFile(null)).toBeNull();
    expect(pickImageFile(undefined)).toBeNull();
    expect(pickImageFile([])).toBeNull();
  });

  it('accepts jpeg, png, and webp labels and their aliases, and ignores other formats', () => {
    expect(pickImageFile([fakeFile('image/jpeg')])?.type).toBe('image/jpeg');
    expect(pickImageFile([fakeFile('image/png')])?.type).toBe('image/png');
    expect(pickImageFile([fakeFile('image/webp')])?.type).toBe('image/webp');
    expect(pickImageFile([fakeFile('image/jpg')])?.type).toBe('image/jpg');
    expect(pickImageFile([fakeFile('IMAGE/PNG')])?.type).toBe('IMAGE/PNG');
    expect(pickImageFile([fakeFile('image/gif')])).toBeNull();
    expect(pickImageFile([fakeFile('image/svg+xml')])).toBeNull();
  });

  // The upload reads the bytes, so a file the platform could not label still reaches it.
  it('falls back to an unlabelled file only when no file is labelled as a supported image', () => {
    expect(pickImageFile([fakeFile('', 'photo')])?.name).toBe('photo');
    expect(pickImageFile([fakeFile('application/octet-stream', 'photo.bin')])?.name).toBe('photo.bin');
    expect(pickImageFile([fakeFile('', 'unknown'), fakeFile('image/png', 'labelled')])?.name).toBe('labelled');
  });

  it('picks the first supported file, matching the single-file upload flow', () => {
    const files = [
      fakeFile('text/html', 'notes'),
      fakeFile('image/png', 'first'),
      fakeFile('image/webp', 'second'),
    ];
    expect(pickImageFile(files)?.name).toBe('first');
  });
});

describe('selected images', () => {
  it('uploads the images of a selection and leaves the other files out', () => {
    const files = [fakeFile('text/html', 'notes'), fakeFile('image/png', 'first'), fakeFile('', 'second')];

    expect(selectedImageFiles(files).map(({ name }) => name)).toEqual(['first', 'second']);
    expect(selectedImageFile(files)?.name).toBe('first');
  });

  // The upload reads the bytes and names its own refusal, so the author learns why nothing was added.
  it('hands an unsupported selection to the upload, and an empty one to nobody', () => {
    const files = [fakeFile('image/gif', 'first'), fakeFile('image/svg+xml', 'second')];

    expect(selectedImageFiles(files).map(({ name }) => name)).toEqual(['first']);
    expect(selectedImageFile(files)?.name).toBe('first');
    expect(selectedImageFiles([])).toEqual([]);
    expect(selectedImageFile(null)).toBeNull();
  });
});

describe('styleNameError', () => {
  it('accepts lowercase names with digits, dashes, and underscores', () => {
    expect(styleNameError('theme')).toBeNull();
    expect(styleNameError('a')).toBeNull();
    expect(styleNameError('theme-dark_v2')).toBeNull();
  });

  it('rejects empty, uppercase-leading, and illegal characters', () => {
    expect(styleNameError('')).not.toBeNull();
    expect(styleNameError('Theme')).not.toBeNull();
    expect(styleNameError('2theme')).not.toBeNull();
    expect(styleNameError('theme.css')).not.toBeNull();
  });
});

describe('assetPathError', () => {
  it('accepts canonical asset paths, including nested directories', () => {
    expect(assetPathError('assets/image.webp')).toBeNull();
    expect(assetPathError('assets/pack/portrait-01.webp')).toBeNull();
  });

  it('rejects non-webp, missing directory, and illegal segments', () => {
    expect(assetPathError('image.webp')).not.toBeNull();
    expect(assetPathError('assets/image.png')).not.toBeNull();
    expect(assetPathError('assets/Image.webp')).not.toBeNull();
    expect(assetPathError('assets//image.webp')).not.toBeNull();
    expect(assetPathError('assets/../image.webp')).not.toBeNull();
  });

  it('reserves the cover path for Basic Information', () => {
    expect(assetPathError('assets/cover.webp')).toMatch(/Basic info/i);
  });
});

describe('formatBytes', () => {
  it('formats bytes, KiB, and MiB', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KiB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MiB');
  });
});

describe('uniqueAssetPath', () => {
  it('returns the preferred path when it is free', () => {
    expect(uniqueAssetPath([], 'assets/pack/banner.webp')).toBe('assets/pack/banner.webp');
  });

  it('increments the stem until the path is free', () => {
    expect(uniqueAssetPath(['assets/image.webp'])).toBe('assets/image-2.webp');
    expect(uniqueAssetPath(['assets/image.webp', 'assets/image-2.webp'])).toBe('assets/image-3.webp');
    expect(uniqueAssetPath(['assets/pack/banner.webp'], 'assets/pack/banner.webp')).toBe('assets/pack/banner-2.webp');
  });
});
