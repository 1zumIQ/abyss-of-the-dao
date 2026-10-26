import { describe, expect, it } from 'vitest';

import { projectAssetUrl, projectManagedImagesToAssetOrigin } from './image-origin';

const image = {
  url: 'https://source.example/characters/images/v1/example.image.0123456789.webp',
  width: 1_024,
  height: 1_536,
  blurDataURL: 'data:image/webp;base64,UklGRg==',
  og: {
    url: 'https://source.example/characters/images/v1/example-og.image.0123456789.webp',
    width: 1_200,
    height: 630,
  },
};

describe('managed image asset-origin projection', () => {
  it('projects generated character URLs and leaves other URLs', () => {
    expect(projectAssetUrl(
      'https://historical.example/characters/images/v1/portrait.webp?rev=1',
      'https://assets.example',
    )).toBe('https://assets.example/characters/images/v1/portrait.webp?rev=1');
    expect(projectAssetUrl(
      'https://third-party.example/avatar.png',
      'https://assets.example',
    )).toBe('https://third-party.example/avatar.png');
  });

  it('projects display and Open Graph resources through the same origin', () => {
    const [projected] = projectManagedImagesToAssetOrigin(
      [image],
      'https://assets.example',
    );

    expect(projected).toMatchObject({
      url: 'https://assets.example/characters/images/v1/example.image.0123456789.webp',
      og: {
        url: 'https://assets.example/characters/images/v1/example-og.image.0123456789.webp',
      },
    });
    expect(projected).not.toBe(image);
  });
});
