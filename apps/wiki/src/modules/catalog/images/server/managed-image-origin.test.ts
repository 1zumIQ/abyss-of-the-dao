import { describe, expect, it } from 'vitest';

import { projectManagedImagesToAssetOrigin } from './managed-image-origin';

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
