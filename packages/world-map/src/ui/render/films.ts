import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import type { Reel } from '../art/index';
import type { Device, Texture } from './device';
import type { Answer, Asked } from './projector';

/** A film and where it is: before 0 it is only loaded. */
export type Wanted = Readonly<{ key: string; reels: readonly Reel[]; /** How many pixels across it is worth decoding with. */ width: number; frame: number }>;
/** The two frames between which a film is, and how far it is on its way to the second. */
export type Shown = Readonly<{ picture: Texture; next: Texture; share: number }>;
export type Films = Readonly<{
  /** Plays these films and ends all others. They load one after the other, the first one first. */
  play(wanted: readonly Wanted[]): void;
  show(wanted: Pick<Wanted, 'key' | 'frame'>): Shown | undefined;
  /** Whether a film can play: not known while it is on its way. */
  plays(key: string): boolean | undefined;
  /** The drops that fly while it plays, in rows of `drop`. */
  dropsOf(key: string): Float32Array | undefined;
}>;

/** Plays films, each of which is decoded on a thread of its own a few frames before they show. */
export function createFilms(device: Device, life: Lifetime): Films {
  type Running = Readonly<{ life: Lifetime; projector: Worker; frames: Map<number, Texture> }> & { plays?: boolean; drops?: Float32Array };
  const running = new Map<string, Running>();

  function begin({ reels, width }: Wanted): Running {
    const own = life.child();
    const projector = own.acquire(() => new Worker(new URL('./projector.ts', import.meta.url), { type: 'module', name: 'world-map-film' }), (made) => { made.terminate(); });
    const frames = new Map<number, Texture>();
    own.defer(() => { for (const frame of frames.values()) frame.release(); });
    const film: Running = { life: own, projector, frames };
    own.listen<MessageEvent<Answer>>(projector, 'message', ({ data }) => {
      if ('picture' in data) {
        frames.set(data.picture.timestamp, device.frame(data.picture, width));
        data.picture.close();
        return;
      }
      film.plays = 'drops' in data;
      if ('drops' in data) film.drops = data.drops;
    });
    own.listen(projector, 'error', () => { film.plays = false; });
    projector.postMessage({ reels } satisfies Asked);
    return film;
  }
  /** The latest frame that has come by then. */
  const latest = (frames: Map<number, Texture>, frame: number) => Math.max(...[...frames.keys()].filter((each) => each <= frame));

  return {
    play(wanted) {
      for (const [key, film] of running) {
        if (wanted.some((each) => each.key === key)) continue;
        film.life.close();
        running.delete(key);
      }
      for (const each of wanted) {
        let film = running.get(each.key);
        if (!film) {
          if ([...running.values()].some(({ plays }) => plays === undefined)) return;
          film = begin(each);
          running.set(each.key, film);
        }
        film.projector.postMessage({ frame: each.frame } satisfies Asked);
        const shown = latest(film.frames, each.frame);
        for (const [frame, texture] of film.frames) {
          if (frame >= shown) continue;
          texture.release();
          film.frames.delete(frame);
        }
      }
    },
    show({ key, frame }) {
      const frames = running.get(key)?.frames;
      const first = frames && latest(frames, frame);
      const picture = first === undefined ? undefined : frames?.get(first);
      const next = frames?.get(Math.floor(frame) + 1);
      return picture && { picture, next: next ?? picture, share: next ? frame % 1 : 0 };
    },
    plays: (key) => running.get(key)?.plays,
    dropsOf: (key) => running.get(key)?.drops,
  };
}
