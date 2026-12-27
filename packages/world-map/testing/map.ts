/** What a whole map takes from the browser, the network and the graphics card, for tests in which all of its parts work together. */
import { vi } from 'vitest';
import { FILMS, type FilmId } from '../src/ui/art/films';
import type { Answer, Asked } from '../src/ui/render/decoder';
import { createPlanes, type Device } from '../src/ui/render/device';
import { createDecoders, filmed } from './films';

type Bytes = Uint8Array<ArrayBuffer>;
/** A film whose file comes as a whole. */
export const comesWhole = (file: Bytes) => new ReadableStream<Bytes>({ start(stream) { stream.enqueue(file); stream.close(); } });

/** Everything comes at once and is drawn at once, until a test says otherwise. Its time goes by only as it is told. */
export function createSurroundings() {
  const browser = createDecoders(['av01']);
  const network = {
    /** Whether a picture comes, fails, or is never heard of again. */
    picture: (_url: string): 'comes' | 'fails' | 'stalls' => 'comes',
    film: (_film: FilmId, file: Bytes): ReadableStream<Bytes> => comesWhole(file),
  };
  /** The addresses of the pictures that were asked for. */
  const asked: string[] = [];
  let [frames, now]: [FrameRequestCallback[], number] = [[], 0];

  class PictureThread extends EventTarget {
    postMessage({ id, url, width = 256 }: Asked & { width?: number }) {
      if (url === undefined) return;
      asked.push(url);
      const comes = network.picture(url);
      if (comes === 'stalls') return;
      const data: Answer = comes === 'fails' ? { id, failure: 'offline' } : { id, bitmap: { width, height: width, close() {} } };
      queueMicrotask(() => { this.dispatchEvent(new MessageEvent('message', { data })); });
    }
    terminate() {}
  }
  vi.stubGlobal('Worker', PictureThread);
  vi.stubGlobal('VideoDecoder', browser.VideoDecoder);
  vi.stubGlobal('EncodedVideoChunk', browser.EncodedVideoChunk);
  vi.stubGlobal('fetch', (url: string) => {
    const film = (Object.keys(FILMS) as FilmId[]).find((id) => url.includes(id));
    if (!film) throw new Error(`Nothing but films is fetched here, and no ${url}`);
    return Promise.resolve(new Response(network.film(film, filmed({ count: FILMS[film].frames }).file)));
  });
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal('cancelAnimationFrame', () => {});

  const texture = { release() {} };
  const device: Device = {
    lost: false, software: false, alignment: 256, planes: createPlanes(), resize() {}, ready: () => true,
    *texture() { yield; return texture; },
    screen: () => ({ ...texture, show() {} }), bytes: { exact: 4, packed: 1, apart: 1.5, grey: 0.5 }, mesh: () => ({ kind: 'mesh' }), submit() {},
  };
  return {
    device, network, asked,
    /** Paints the next frame, a sixtieth of a second later. What was asked for before comes until then. */
    frame() {
      now += 1000 / 60;
      for (const decoder of browser.decoders) {
        decoder.keepsUp = true;
        decoder.let(Infinity);
      }
      const due = frames;
      frames = [];
      for (const each of due) each(now);
    },
  };
}
