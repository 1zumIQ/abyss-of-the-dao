import { afterEach, describe, expect, it, vi } from 'vitest';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createOgSansFonts } from './fonts';
import { loadOgPicture } from './pictures';
import { createOgRenderer, type OgImageResponse } from './render';

describe('social image rendering', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('retries fonts whose load failed, then keeps them for the isolate', async () => {
    let status = 503;
    const requested: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      requested.push(input);
      return new Response(new Uint8Array([0]), { status });
    }));
    const FakeImageResponse = class extends Response {
      constructor() { super('png'); }
    } as unknown as OgImageResponse;
    const loadFonts = createOgSansFonts(() => 'https://fonts.example');
    const draw = () => runPromise(createOgRenderer({ ImageResponse: FakeImageResponse, logo: 'data:,', loadFonts, loadPicture: loadOgPicture })({ kind: 'expired' }, 'en'));

    await expect(draw()).rejects.toThrow('503');
    status = 200;
    requested.length = 0;
    await expect(draw()).resolves.toBeInstanceOf(ArrayBuffer);
    await draw();
    expect(requested).toEqual([
      'https://fonts.example/fonts/noto-sans-sc-chinese-simplified-400-normal.woff',
      'https://fonts.example/fonts/noto-sans-sc-chinese-simplified-700-normal.woff',
    ]);
  });

  it('fails whole when the image breaks off while it is drawn', async () => {
    const Broken = class extends Response {
      constructor() {
        super(new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array([1]));
            controller.error(new Error('render stopped'));
          },
        }));
      }
    } as unknown as OgImageResponse;
    const render = createOgRenderer({ ImageResponse: Broken, logo: 'data:,', loadFonts: createOgSansFonts(() => 'https://fonts.example'), loadPicture: loadOgPicture });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([0]))));

    await expect(runPromise(render({ kind: 'expired' }, 'en'))).rejects.toThrow('render stopped');
  });
});
