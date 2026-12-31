import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { sendBitmap } from '../../../src/ui/render/bitmap';
import { createDecoding } from '../../../src/ui/render/decoding';
import { colourOf, painted, type Colour } from './colour';

declare global {
  interface Window {
    bitmaps: Readonly<{ decoded: typeof decoded; sent: typeof sent }>;
  }
}

/** What pictures show that the map's decoder was asked for together. */
async function decoded(colours: readonly Colour[]) {
  const decode = createDecoding(createLifetime(liveRunner));
  const files = await Promise.all(colours.map((colour) => new Promise<Blob | null>((done) => { painted(colour).toBlob(done); })));
  const come = await runPromise(Effect.forEach(files, (file, index) => decode({ key: String(index), url: URL.createObjectURL(file!), keeping: 'exact' }), { concurrency: 'unbounded' }));
  return come.map(({ bitmap }) => colourOf(bitmap));
}

/** What sheets show on another thread, each of which the page has made after the one before had come there. */
async function sent(colours: readonly Colour[]) {
  const reader = new Worker(new URL('./reader.ts', import.meta.url), { type: 'module' });
  const answer = () => new Promise<unknown>((done) => { reader.addEventListener('message', ({ data }: MessageEvent<unknown>) => { done(data); }, { once: true }); });
  for (const colour of colours) {
    const sheet = await createImageBitmap(painted(colour));
    sendBitmap(reader, sheet, sheet);
    await answer();
  }
  reader.postMessage('read');
  return answer();
}

window.bitmaps = { decoded, sent };
document.title = 'ready';
