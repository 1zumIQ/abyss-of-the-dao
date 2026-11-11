import { env } from 'cloudflare:workers';
import { afterEach, expect, it, vi } from 'vitest';

import { deriveReleaseImageOg } from './release-image-og';

function imagesBinding(contentType: string, bytes: Uint8Array) {
  const output = vi.fn(async () => ({
    response: () => new Response(null),
    contentType: () => contentType,
    image: () => new Blob([Uint8Array.from(bytes)]).stream(),
  }));
  const transform = vi.fn(() => ({ transform, output }));
  const input = vi.fn(() => ({ transform, output }));
  Object.assign(env, { IMAGES: { input, info: vi.fn() } });
  return { input, output, transform };
}

afterEach(() => {
  delete (env as Partial<Cloudflare.Env>).IMAGES;
});

it('asks the Images binding for a JPEG that covers the exact OG size at the profile quality', async () => {
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9);
  const provider = imagesBinding('image/jpeg', jpeg);

  const derived = await deriveReleaseImageOg(Uint8Array.of(1, 2, 3), { width: 512, height: 640 }, {});

  expect([...derived]).toEqual([...jpeg]);
  expect(provider.transform).toHaveBeenCalledWith({ width: 512, height: 640, fit: 'cover' });
  expect(provider.output).toHaveBeenCalledWith({ format: 'image/jpeg', quality: 88 });
});

it('rejects another media type', async () => {
  imagesBinding('image/webp', Uint8Array.of(1));
  await expect(deriveReleaseImageOg(Uint8Array.of(1), { width: 512, height: 640 }, {}))
    .rejects.toMatchObject({ code: 'DERIVATIVE_INVALID' });
});
