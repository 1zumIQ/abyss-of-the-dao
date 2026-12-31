/** What a whole map takes from the browser, the network and the graphics card, for tests in which all of its parts work together. */
import { vi } from 'vitest';
import { FILMS, type FilmId } from '../src/ui/art/films';
import type { Answer, Asked } from '../src/ui/render/bitmap';
import { createPlanes, type Device, type Recording } from '../src/ui/render/device';
import { createDecoders, filmed } from './films';

export class Bitmap implements ImageBitmap {
  readonly height: number;
  constructor(readonly width: number) { this.height = width; }
  close() {}
}

type Bytes = Uint8Array<ArrayBuffer>;
/** A film whose file comes as a whole. */
const comesWhole = (file: Bytes) => new ReadableStream<Bytes>({ start(stream) { stream.enqueue(file); stream.close(); } });

/** Everything comes at once and is drawn at once, until a test says otherwise. Its time goes by only as it is told. */
export function createSurroundings() {
  const browser = createDecoders(['av01']);
  const network = {
    /** Whether a picture comes, fails, or is not heard of until `resume`. */
    picture: (_url: string): 'comes' | 'fails' | 'stalls' => 'comes',
    film: (_film: FilmId, file: Bytes): ReadableStream<Bytes> => comesWhole(file),
  };
  /** The addresses of the pictures that were asked for. */
  const asked: string[] = [];
  /** What brings those that have stalled. */
  let stalled: (() => void)[] = [];
  let [frames, now]: [FrameRequestCallback[], number] = [[], 0];

  class PictureThread extends EventTarget {
    postMessage({ id, url, width = 256 }: Asked) {
      if (url === undefined) return;
      asked.push(url);
      const comes = network.picture(url);
      const data: Answer = comes === 'fails' ? { id, failure: 'offline' } : { id, bitmap: new Bitmap(width) };
      const answer = () => { this.dispatchEvent(new MessageEvent('message', { data })); };
      if (comes === 'stalls') stalled.push(answer);
      else queueMicrotask(answer);
    }
    terminate() {}
  }
  vi.stubGlobal('ImageBitmap', Bitmap);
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
  let painted: Recording | undefined;
  const device: Device = {
    describe: () => ({ api: 'WebGL 2', renderer: 'test', format: 'rgba8', maxTexture: 4096, features: [] }),
    lost: false, software: false, alignment: 256, planes: createPlanes(), resize() {}, strip() {}, ready: () => true, missing: () => false,
    *texture() { yield; return texture; },
    screen: () => ({ ...texture, show() {} }), bytes: { exact: 4, packed: 1, apart: 1.5, grey: 0.5 }, mesh: () => ({ kind: 'mesh' }), submit(frame) { painted = frame; },
  };
  return {
    device, network, asked,
    get painted() { return painted; },
    /** Lets the pictures come that have stalled. */
    resume() {
      const due = stalled;
      stalled = [];
      for (const answer of due) answer();
    },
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
