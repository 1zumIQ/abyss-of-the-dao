import * as Effect from 'effect/Effect';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createOgSansFonts } from './fonts';
import { createOgRenderer, type OgImageResponse } from './render';

/** For cards that show no picture. */
const loadPicture = () => Effect.die('no picture');

describe('social image rendering', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('reuses a completed weight while another request is still waiting on the other weight', async () => {
    const regular = new Response('regular');
    let finishBold!: (response: Response) => void;
    const slow = new Promise<Response>((resolve) => { finishBold = resolve; });
    const requested: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      requested.push(url);
      if (url.includes('-400-')) return regular;
      return requested.length === 2 ? slow : new Response('bold');
    });
    const load = createOgSansFonts('https://fonts.example');
    const first = runPromise(load());
    await vi.waitFor(() => expect(regular.bodyUsed).toBe(true));
    const second = await runPromise(load());
    finishBold(new Response('bold'));
    expect(await first).toEqual(second);
    expect(requested.filter((url) => url.includes('-400-'))).toHaveLength(1);
    expect(requested.filter((url) => url.includes('-700-'))).toHaveLength(2);
  });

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
    const loadFonts = createOgSansFonts('https://fonts.example');
    const draw = () => runPromise(createOgRenderer({ ImageResponse: FakeImageResponse, logo: 'data:,', loadFonts, loadPicture })({ kind: 'expired' }, 'en'));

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

  it('requests the picture while the fonts still load', async () => {
    let requestPicture!: () => void;
    const pictureRequested = new Promise<void>((resolve) => { requestPicture = resolve; });
    const FakeImageResponse = class extends Response {
      constructor() { super('png'); }
    } as unknown as OgImageResponse;
    const render = createOgRenderer({
      ImageResponse: FakeImageResponse,
      logo: 'data:,',
      // The fonts arrive only after the picture was asked for.
      loadFonts: () => Effect.promise(() => pictureRequested.then(() => [])),
      loadPicture: () => Effect.sync(() => {
        requestPicture();
        return new ArrayBuffer(1);
      }),
    });
    const picture = { src: 'https://images.example/cover.webp', width: 1_200, height: 675 };
    await expect(runPromise(render({
      kind: 'character', name: 'Lin Xue', realm: null, places: [], words: null, picture,
    }, 'en'))).resolves.toBeInstanceOf(ArrayBuffer);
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
    const render = createOgRenderer({ ImageResponse: Broken, logo: 'data:,', loadFonts: createOgSansFonts('https://fonts.example'), loadPicture });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([0]))));

    await expect(runPromise(render({ kind: 'expired' }, 'en'))).rejects.toThrow('render stopped');
  });
});
