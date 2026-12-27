import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import { FRAMES } from '../art/deer';
import type { FilmFile } from '../art/index';
import type { Screen } from './device';
import { reelOf, type Reel } from './reel';

/** Pictures that are decoded ahead of the one that shows, and those of them that have to be there before a film begins. */
const [AHEAD, BEGINS_WITH] = [9, 4];
/** A film may fall so many pictures behind before everything waits for it. */
const LATE = 2;
/** How the films write down their colours. Read in any other way they would come out a little lighter or darker than the paintings that take over from them. */
const COLOURS: VideoColorSpaceInit = { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: false };

/** A film that is loaded and played picture after picture, from its beginning and only once. */
export type Film = Readonly<{
  /** Whether its first pictures are there. */
  readonly ready: boolean;
  /** Puts what it shows at a time, in seconds, on a screen. Tells whether it keeps up; one that broke holds nothing up. */
  show(time: number, screen: Screen): boolean;
}>;

/** Loads a film and has the browser decode it beside everything else. */
export function createFilm(life: Lifetime, { url, codec }: FilmFile): Film {
  let play: ReturnType<typeof player> | undefined;
  let broken = false;
  life.await(Effect.tryPromise(async (signal) => (await fetch(url, { signal })).arrayBuffer()), (outcome) => {
    if (outcome.kind === 'failed') {
      broken = true;
      return;
    }
    play = player(life, outcome.value, reelOf(outcome.value), codec, () => { broken = true; });
  });
  return {
    get ready() { return broken || play?.begun === true; },
    show: (time, screen) => broken || play?.show(time, screen) === true,
  };
}

function player(life: Lifetime, file: ArrayBuffer, { description, shots }: Reel, codec: string, onBroken: () => void) {
  /** What has been decoded and is still to come. */
  const waiting: VideoFrame[] = [];
  let [asked, decoded, shown] = [0, 0, -1];
  const numberOf = ({ timestamp }: VideoFrame) => Math.round((timestamp * FRAMES) / 1_000_000);
  const decoder = life.acquire(() => new VideoDecoder({
    output(frame) {
      decoded += 1;
      if (life.closed) frame.close();
      else waiting.push(frame);
    },
    error: onBroken,
  }), (made) => {
    for (const frame of waiting) frame.close();
    if (made.state !== 'closed') made.close();
  });
  decoder.configure({ codec, description, colorSpace: COLOURS, optimizeForLatency: false });
  const feed = () => {
    while (decoder.state === 'configured' && asked < shots.length && asked - decoded + waiting.length < AHEAD) {
      const { from, length, key, at } = shots[asked];
      decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: at, data: new Uint8Array(file, from, length) }));
      asked += 1;
      // It would keep the last ones to itself in case more came.
      if (asked === shots.length) life.await(Effect.tryPromise(() => decoder.flush()), ({ kind }) => { if (kind === 'failed') onBroken(); });
    }
  };
  feed();
  return {
    get begun() { return waiting.length >= BEGINS_WITH || shown >= 0; },
    show(time: number, screen: Screen): boolean {
      const wanted = Math.min(Math.floor(time * FRAMES), shots.length - 1);
      const due = waiting.filter((frame) => numberOf(frame) <= wanted);
      waiting.splice(0, due.length);
      const last = due.at(-1);
      if (last) {
        shown = numberOf(last);
        screen.show(last);
      }
      for (const frame of due) frame.close();
      feed();
      return shown >= wanted - LATE;
    },
  };
}

/** Whether this browser can decode a file. One that does not even know what is asked of it cannot. */
const decodes = ({ codec, width, height }: FilmFile) => Effect.tryPromise(() => VideoDecoder.isConfigSupported({ codec, codedWidth: width, codedHeight: height })).pipe(
  Effect.map(({ supported }) => supported === true),
  Effect.orElseSucceed(() => false),
);
/** The first of some files that this browser can decode, or none. */
export const playable = (files: readonly FilmFile[]): Effect.Effect<FilmFile | undefined> => (
  typeof VideoDecoder === 'undefined' ? Effect.succeed(undefined) : Effect.map(Effect.findFirst(files, decodes), Option.getOrUndefined)
);
