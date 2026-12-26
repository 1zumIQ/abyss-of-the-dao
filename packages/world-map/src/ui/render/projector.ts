import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import type { Reel } from '../art/index';
import { FRAMES_A_SECOND } from '../art/wonders';
import { dropsOf, openReel, type Frames } from './reel';

/** What the projector is asked: first for a film, and then again and again for the frame that shows. */
export type Asked = Readonly<{ reels: readonly Reel[] }> | Readonly<{ frame: number }>;
/** Once its `drops` have come it can play. The `timestamp` of a picture is its number in the film, for the map has a clock of its own. */
export type Answer = Readonly<{ drops: Float32Array }> | Readonly<{ picture: VideoFrame }> | Readonly<{ failure: string }>;

/** Frames that are decoded before they show. */
const AHEAD = 5;
/** What a film holds are numbers, and no browser is to bend them on their way. Some go by what they are told here, others by the film, which says the same. */
const colorSpace = { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: false } as const satisfies VideoColorSpaceInit;

/** Runs as a worker beside the map, one for each film: loads it, and decodes one frame after the other as the map comes to them. */
const life = createLifetime(liveRunner);
const answer = (what: Answer, ...transfer: Transferable[]) => { globalThis.postMessage(what, { transfer }); };
const fail = (error: unknown) => { answer({ failure: String(error) }); };
/** Waits for what the browser does by itself, and tells the map where that fails. */
function wait<Made>(making: Effect.Effect<Made, unknown>, then?: (made: Made) => void) {
  life.await(making, (outcome) => {
    if (outcome.kind === 'succeeded') then?.(outcome.value);
    else fail(outcome.error);
  });
}

let [now, fed] = [-Infinity, 0];
let film: Readonly<{ frames: Frames; decoder: VideoDecoder }> | undefined;

function feed() {
  if (film?.decoder.state !== 'configured') return;
  const { frames, decoder } = film;
  for (; fed < frames.length && fed <= now + AHEAD; fed += 1) {
    const { whole, time, data } = frames[fed];
    decoder.decode(new EncodedVideoChunk({ type: whole ? 'key' : 'delta', timestamp: Math.round((time * FRAMES_A_SECOND) / 1000), data }));
    if (fed === frames.length - 1) wait(Effect.tryPromise(() => decoder.flush()));
  }
}

function hand(picture: VideoFrame) {
  // A map that was held up needs only where it is now.
  if (picture.timestamp < Math.floor(now)) picture.close();
  else answer({ picture }, picture);
}

const open = (reels: readonly Reel[]) => Effect.tryPromise(async (signal) => {
  for (const { url, codec } of reels) {
    if (!(await VideoDecoder.isConfigSupported({ codec })).supported) continue;
    const { frames, description, attached = new Uint8Array() } = openReel(new Uint8Array(await (await fetch(url, { signal })).arrayBuffer()));
    if (frames.length === 0) throw new Error('A film without a frame');
    return { codec, frames, description, drops: dropsOf(attached) };
  }
  throw new Error('No film in a format that this browser reads');
}).pipe(Effect.timeout('20 seconds'));

life.listen<MessageEvent<Asked>>(globalThis, 'message', ({ data: asked }) => {
  if ('frame' in asked) {
    now = asked.frame;
    feed();
    return;
  }
  wait(open(asked.reels), ({ codec, frames, description, drops }) => {
    const decoder = new VideoDecoder({ output: hand, error: fail });
    decoder.configure({ codec, description, colorSpace, optimizeForLatency: true });
    film = { frames, decoder };
    answer({ drops }, drops.buffer);
    feed();
  });
});
