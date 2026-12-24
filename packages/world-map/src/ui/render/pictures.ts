import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import { TILE_PIXELS, type Picture } from '../art/index';
import type { Device, Texture } from './device';
import type { Moment, Size } from './look';

const LOADING = 10;
const UPLOADS_PER_FRAME = 2;
const RETRY_MS = 5000;
/** Tiles kept beyond those on screen, at 6 MB of graphics memory each. */
const SPARE_TILES = 14;
/** A picture stays at least so long after it was last shown. */
const KEEP_MS = 400;

/** A picture on the graphics card. `since` and `used` are times of the page, `clock` is what the scene's own clock showed when it came. */
type Loaded = Readonly<{ texture: Texture; since: number; clock: number }>;

export type Pictures = Readonly<{
  /** Asks for the pictures a frame needs, the most urgent first, and gives up on those it no longer does. */
  want(wanted: readonly Picture[], now: number): void;
  /** Takes a few that have arrived to the graphics card, and drops those that have not been shown for longest. */
  take(size: Size, moment: Moment): void;
  /** One to show now, if it is there. */
  show(picture: Picture, now: number): Loaded | undefined;
  /** Whether a picture is there, or could not be loaded. */
  answered(picture: Picture): boolean;
}>;

const decode = (url: string) => Effect.tryPromise(async (signal) => (
  createImageBitmap(await (await fetch(url, { signal })).blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' })
));

/** Loads the pictures of the map, and keeps as many as the canvas can use. */
export function createPictures(device: Device, life: Lifetime): Pictures {
  const loaded = new Map<string, Loaded & { used: number }>();
  const loading = new Map<string, Lifetime>();
  const arrived = new Map<string, Readonly<{ bitmap: ImageBitmap; grey?: boolean }>>();
  /** When a picture failed to load; it is asked for again later. */
  const failed = new Map<string, number>();
  life.defer(() => { for (const { bitmap } of arrived.values()) bitmap.close(); });

  return {
    want(wanted, now) {
      const keys = new Set(wanted.map(({ key }) => key));
      for (const [key, request] of loading) {
        if (keys.has(key)) continue;
        request.close();
        loading.delete(key);
      }
      for (const { key, url, grey } of wanted) {
        if (loading.size >= LOADING) return;
        if (loaded.has(key) || loading.has(key) || arrived.has(key) || now - (failed.get(key) ?? -RETRY_MS) < RETRY_MS) continue;
        const request = life.child();
        loading.set(key, request);
        request.await(decode(url), (outcome) => {
          loading.delete(key);
          // A tile that cannot load leaves the coarser one in view, and anything else only stands still.
          if (outcome.kind === 'failed') failed.set(key, now);
          else arrived.set(key, { bitmap: outcome.value, grey });
          request.close();
        });
      }
    },
    take({ width, height }, { now, clock }) {
      for (const [key, { bitmap, grey }] of [...arrived].slice(0, UPLOADS_PER_FRAME)) {
        loaded.set(key, { texture: device.texture(bitmap, { grey }), since: now, clock, used: now });
        arrived.delete(key);
        bitmap.close();
      }
      const spare = loaded.size - Math.ceil((width * height) / TILE_PIXELS ** 2) * 8 - SPARE_TILES;
      if (spare <= 0) return;
      const oldest = [...loaded].filter(([, { used }]) => used < now - KEEP_MS).sort(([, a], [, b]) => a.used - b.used);
      for (const [key, { texture }] of oldest.slice(0, spare)) {
        texture.release();
        loaded.delete(key);
      }
    },
    show({ key }, now) {
      const picture = loaded.get(key);
      if (picture) picture.used = now;
      return picture;
    },
    answered: ({ key }) => loaded.has(key) || failed.has(key),
  };
}
