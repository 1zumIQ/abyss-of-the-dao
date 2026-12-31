import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { type Keeping, type Picture } from '../art/index';
import { TILE_PIXELS } from '../art/scroll';
import type { Snapshot } from '../details/contract';
import type { Pace } from '../life/course';
import { smooth } from '../math';
import { createDecoding, type Decoded } from './decoding';
import type { Device, Loading, Texture } from './device';
import type { Moment, Size } from './look';

/** Pictures that are on their way or wait for the graphics card, each of which takes as much memory as it has pixels. */
const LOADING = 10;
/** So long after something could not be loaded it is asked for again, if it is still wanted. */
export const RETRY_MS = 5000;
/** Tiles for each time that one would fill the canvas, and beyond those, whose graphics memory all pictures share. */
const [TILES, SPARE_TILES] = [8, 14];
/** What the coarser levels of a picture add to its size. */
const LEVELS = 4 / 3;
/** A picture stays at least so long after it was last requested or shown. */
const KEEP_MS = 400;

/** Newly loaded paint fades in over the existing ground. A larger replacement keeps the original arrival time. */
export const paintOpacity = (milliseconds: number) => smooth(milliseconds / 280);

/** A picture on the graphics card. `since` and `used` are times of the page, `clock` is what the scene's own clock showed when it came. */
type Loaded = Readonly<{ texture: Texture; since: number; clock: number }>;
/** One that is kept: how large it is, and when it was last shown. */
type Kept = Loaded & Readonly<{ width: number; bytes: number }> & { used: number };
/** Whether a picture has as many pixels across as are asked for. */
const suffices = (kept: Kept | undefined, { width = 0 }: Picture) => kept !== undefined && kept.width >= width;

export type Pictures = Readonly<{
  /** A picture is being decoded or still has steps left to upload. */
  pending: boolean;
  describe(): NonNullable<Snapshot['pictures']>;
  /** Asks for the pictures a frame needs, the most urgent first, and gives up on those it no longer does. */
  want(wanted: readonly Picture[], now: number): void;
  /** Takes those that have arrived to the graphics card, as far as so many steps go and none begins after a time of the page, and drops those that have not been shown for longest. Tells whether anything is left of both. */
  take(size: Pick<Size, 'width' | 'height'>, moment: Pick<Moment, 'now' | 'clock'>, steps: number, until?: number): boolean;
  /** Drops all but those that the last frame has asked for. */
  keepShown(): void;
  /** One to show now, if it is there. */
  show(picture: Picture, now: number): Loaded | undefined;
  /** A smaller copy can still be shown while the requested one waits or fails. */
  pace(picture: Picture): Pace;
}>;

/** Loads the pictures of the map, and keeps as many as the canvas can use. */
export function createPictures(device: Device, life: Lifetime): Pictures {
  const loaded = new Map<string, Kept>();
  let held = 0;
  /** When pictures were last asked for. */
  let wantedAt = -Infinity;
  const loading = new Map<string, Lifetime>();
  const decode = createDecoding(life);
  /** Those that wait for the graphics card, and whether a part of them is there already. */
  const arrived = new Map<string, Readonly<{ picture: Decoded; keeping: Keeping; steps: Loading }> & { begun: boolean }>();
  /** When a picture failed to load, by the last frame before that. */
  const failed = new Map<string, number>();
  life.defer(() => { for (const { picture } of arrived.values()) picture.giveBack(); });

  // A prefetched picture can be needed for several seconds before it is first drawn.
  function use({ key }: Picture, now: number) {
    const picture = loaded.get(key);
    if (picture) picture.used = now;
    return picture;
  }

  /** Drops those that were last used before a time, the oldest first, until the others fit. A single busy view can exceed the budget for many frames, so only those are looked through that can leave. */
  function dropTo(room: number, before: number) {
    const oldest: [string, Kept][] = [];
    loaded.forEach((picture, key) => {
      if (picture.used < before) oldest.push([key, picture]);
    });
    oldest.sort(([, a], [, b]) => a.used - b.used);
    for (const [key, { texture, bytes }] of oldest) {
      if (held <= room) break;
      texture.release();
      loaded.delete(key);
      held -= bytes;
    }
  }

  return {
    describe: () => ({ loaded: loaded.size, loading: loading.size, uploading: arrived.size, failed: failed.size, bytes: Math.round(held) }),
    get pending() { return loading.size > 0 || arrived.size > 0; },
    want(wanted, now) {
      wantedAt = now;
      if (loading.size + arrived.size > 0) {
        const keys = new Set(wanted.map(({ key }) => key));
        for (const [key, request] of loading) {
          if (keys.has(key)) continue;
          request.close();
          loading.delete(key);
        }
        // Its texture is made with the first step, so before that there is nothing else to give back.
        for (const [key, { picture, begun }] of arrived) {
          if (begun || keys.has(key)) continue;
          picture.giveBack();
          arrived.delete(key);
        }
      }
      for (const picture of wanted) {
        const { key, keeping } = picture;
        if (suffices(use(picture, now), picture) || loading.size + arrived.size >= LOADING) continue;
        if (loading.has(key) || arrived.has(key) || now - (failed.get(key) ?? -RETRY_MS) < RETRY_MS) continue;
        // While it is on its way once more nobody knows whether it can be had.
        failed.delete(key);
        const request = life.child();
        loading.set(key, request);
        request.await(decode(picture), (outcome) => {
          loading.delete(key);
          // A tile that cannot load leaves the coarser one in view, and anything else only stands still.
          if (outcome.kind === 'failed') failed.set(key, wantedAt);
          else arrived.set(key, { picture: outcome.value, keeping, steps: device.texture(outcome.value.bitmap, keeping), begun: false });
          request.close();
        });
      }
    },
    take({ width, height }, { now, clock }, steps, until = Infinity) {
      if (!device.ready()) return false;
      let left = steps;
      const goesOn = () => left > 0 && performance.now() < until;
      for (const [key, next] of arrived) {
        const { picture, keeping, steps: loading } = next;
        next.begun = true;
        let step = loading.next();
        for (left -= 1; !step.done && goesOn(); left -= 1) step = loading.next();
        if (!step.done) return false;
        const [before, { width: across, height: down }] = [loaded.get(key), picture.bitmap];
        // A larger one takes the place of the smaller, and nothing comes in anew.
        const bytes = across * down * device.bytes[keeping] * LEVELS;
        held += bytes - (before?.bytes ?? 0);
        loaded.set(key, { since: before?.since ?? now, clock: before?.clock ?? clock, texture: step.value, width: across, bytes, used: now });
        before?.texture.release();
        arrived.delete(key);
        picture.giveBack();
        if (!goesOn()) break;
      }
      const room = (Math.ceil((width * height) / TILE_PIXELS ** 2) * TILES + SPARE_TILES) * TILE_PIXELS ** 2 * device.bytes.packed * LEVELS;
      if (held > room) dropTo(room, now - KEEP_MS);
      return goesOn();
    },
    keepShown() { dropTo(0, wantedAt); },
    show: use,
    pace: (picture) => suffices(loaded.get(picture.key), picture) ? 'goes' : failed.has(picture.key) ? 'ends' : 'waits',
  };
}
