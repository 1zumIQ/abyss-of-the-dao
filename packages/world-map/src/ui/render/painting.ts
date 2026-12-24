import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { EFFECTS_PICTURE, SEA_PICTURE, TILE_OVERLAP, TILE_PIXELS, unhidden, WANDERER_PICTURE, type Picture } from '../art/index';
import { wandererAt } from '../art/sites';
import { BEACONS, LAYERS } from '../life/atmosphere';
import { chance, smooth, wander } from '../life/living';
import { contentsOf, FADE_FROM, MOVING_FROM, picturesIn, type Contents } from './contents';
import { createCutouts } from './cutouts';
import type { Device, Draw } from './device';
import { createLivingLayers } from './living-layers';
import { latest, lookAt, type Frame, type Look, type Moment, type Size, type View } from './look';
import { QUAD } from './meshes';
import { noise } from './noise';
import { createPictures } from './pictures';
import { boatsIn, flashesIn, placesIn } from './scene-lights';

/** The pictures every view needs. */
const ALWAYS: readonly Picture[] = [EFFECTS_PICTURE, SEA_PICTURE, WANDERER_PICTURE];
const DARK = [0.026, 0.045, 0.078, 1] as const;
const NOTHING = [0, 0, 0, 0] as const;
/** In the first map every channel at its middle means that nothing moves; in the others nothing does where they are empty. */
const STANDS = [128 / 255, 128 / 255, 0.5, 0] as const;

export type Painting = Readonly<{
  resize(size: Size): void;
  /** Loads what a view will need before the camera arrives there. */
  prepare(view: View): void;
  /** Paints one frame. Reports whether there is anything to show yet. */
  draw(view: View, moment: Moment): boolean;
}>;

/** The clip coordinates of a rectangle of the canvas, from a corner on in pixels. */
const areaOf = ({ width, height }: Size, x: number, y: number, across: number, up: number) => [(x / width) * 2 - 1, (y / height) * 2 - 1, (across / width) * 2, (up / height) * 2];
/** Those of a square of the ground. Rows run south and pictures run down, so it is drawn from its north-west corner. */
function squareOf(look: Look, west: number, north: number, units: number) {
  const [x, y] = look.on([west, north]);
  return areaOf(look, x, y, units * look.scale, -units * look.scale);
}

/**
 * The painting on a device: the tiles and what was cut out of them, the maps of what may move in them, the mist,
 * the scene that brings all of it to life, and what lives over it. For a reader who wants it `still` nothing moves by itself.
 */
export function createPainting(device: Device, life: Lifetime, still: boolean): Painting {
  const quad = device.mesh({ sizes: [2], data: QUAD });
  const stars = device.mesh({ sizes: [2], data: QUAD }, { sizes: [4, 3] });
  const grain = device.texture(noise(256), { repeats: true });
  const blank = device.texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const ground = device.target(1, [{ format: 'colour', levels: true }]);
  // The maps are soft at their edges, so half the pixels show them as well.
  const maps = device.target(1 / 2, [{ format: 'colour' }, { format: 'colour' }, { format: 'colour' }]);
  // What stands before water and mist is outlined to the pixel.
  const fronts = device.target(1, [{ format: 'grey' }]);
  // Mist is softer than all of them, and so is the way it heaves. Its thinnest traces keep their hue only in finer steps than eight bits have.
  const mist = device.target(1 / 4, [{ format: 'fine', levels: true }, { format: 'fine' }]);
  const [[scene], [motion, air, things], [front], [haze, heaves]] = [ground.textures, maps.textures, fronts.textures, mist.textures];

  const pictures = createPictures(device, life);
  const cutouts = createCutouts(device, { grain, blank });
  const living = createLivingLayers(device, { grain, painting: scene, air, front }, LAYERS, still);

  let size: Size = { width: 1, height: 1, ratio: 1 };
  let look: Look | undefined;
  let prepared: readonly Picture[] = [];
  let [rush, lastScale] = [0, 0];
  const contentsIn = latest((seen: Look) => {
    const contents = contentsOf(seen, still);
    return { ...contents, wanted: [...ALWAYS, ...picturesIn(contents)] };
  });
  const litBy = latest((seen: Look) => ({ ...placesIn(seen), ...boatsIn(seen, still) }));

  function paintTiles(draw: Draw, { look: seen, now }: Frame, tiles: Contents['tiles']) {
    const present = tiles.flatMap((tile) => {
      const paint = pictures.show(tile, now);
      if (!paint) return [];
      const opacity = smooth((now - paint.since) / 280) * (tile.level === 0 ? 1 : smooth((seen.level - tile.level + FADE_FROM) / 0.5));
      return opacity > 0 ? [{ ...tile, texture: paint.texture, opacity }] : [];
    });
    for (const { west, north, units, texture, opacity, bare } of unhidden(present, seen.ground, (tile) => tile.opacity === 1 && tile.bare === 0)) {
      draw({ pipeline: 'tile', mesh: quad, uniforms: { area: squareOf(seen, west, north, units), overlap: TILE_OVERLAP / TILE_PIXELS, opacity, bare }, textures: { picture: texture } });
    }
  }

  /** Where everything that was cut out in a view is at a moment. */
  function layCutouts(frame: Frame, { sheets, windows }: Contents) {
    const { look: { view }, now, clock } = frame;
    return sheets.flatMap((sheet) => {
      const shown = pictures.show(sheet, now);
      if (!shown) return [];
      const [east, north, half] = sheet.at;
      // The maps of the closest loaded window that it was cut out of.
      const home = windows.flatMap((window) => {
        const map = Math.max(Math.abs(window.at[0] - east), Math.abs(window.at[1] - north)) < window.at[2] ? pictures.show(window, now) : undefined;
        return map ? [{ texture: map.texture, at: window.at, opacity: smooth((now - map.since) / 900) }] : [];
      }).at(-1);
      // It comes in as it was painted and only then begins to move, and it is back in its painted place before it is too small to be shown.
      const [since, near] = [now - shown.since, (half * 2 * view.scale) / MOVING_FROM - 1];
      return [cutouts.lay({
        sheet, texture: shown.texture, home, age: clock - shown.clock,
        opacity: smooth(since / 280) * smooth(near / 0.25), settled: smooth(since / 1600) * smooth((near - 0.25) / 0.55),
      }, frame)];
    });
  }

  function paintWindows(draw: Draw, { look: seen, now }: Frame, windows: Contents['windows']) {
    for (const window of windows) {
      const shown = pictures.show(window, now);
      if (!shown) continue;
      const [east, north, half] = window.at;
      // It comes in with time, and with the zoom as well, so that nothing stops at once when the camera draws back.
      const opacity = smooth((now - shown.since) / 900) * smooth((half * 2 * seen.view.scale - MOVING_FROM) / 110);
      draw({ pipeline: 'window', mesh: quad, uniforms: { area: squareOf(seen, east - half, north + half, half * 2), opacity }, textures: { picture: shown.texture } });
    }
  }

  function paintFronts(draw: Draw, { look: seen, now }: Frame, outlines: Contents['fronts']) {
    for (const outline of outlines) {
      const shown = pictures.show(outline, now);
      if (!shown) continue;
      const [east, north, half] = outline.at;
      draw({ pipeline: 'picture', mesh: quad, uniforms: { area: squareOf(seen, east - half, north + half, half * 2), opacity: smooth((now - shown.since) / 900) }, textures: { picture: shown.texture } });
    }
  }

  function paintWanderer(draw: Draw, { look: seen, now, clock }: Frame) {
    const shown = pictures.show(WANDERER_PICTURE, now);
    if (!shown) return;
    const [x, y] = seen.on(wandererAt(clock));
    // Its picture carries the cloud it stands in, wide enough to be found from afar.
    const span = Math.max(104 * seen.ratio, Math.min(560 * seen.scale, 900 * seen.ratio));
    draw({
      pipeline: 'picture', mesh: quad, textures: { picture: shown.texture },
      uniforms: { area: areaOf(seen, x - span / 2, y + span * 0.46 + Math.sin(clock * 0.5) * span * 0.012, span, -span * 0.875), opacity: 0.93 + 0.05 * Math.sin(clock * 0.7) },
    });
  }

  function paintBeacons(draw: Draw, { look: { width, height, ratio, level, on }, clock }: Frame) {
    const amount = 1 - smooth((level - 2.4) / 1.7);
    if (amount === 0) return;
    const rows = BEACONS.flatMap(({ at, hue }, index) => [
      // Seen from farther away the places stand closer together, and their stars are smaller.
      ...on(at), (34 + 10 * chance(index, 81)) * (1 + 0.9 * smooth(level / 3)) * ratio, wander(clock / (2.4 + 2.2 * chance(index, 82)), index), ...hue,
    ]);
    draw({ pipeline: 'beacon', mesh: stars, stream: Float32Array.from(rows), uniforms: { pixels: [width, height], ratio, amount } });
  }

  /** How fast the camera zooms, from 0 to 1, a little after it does. */
  function rushing({ look: { view }, seconds }: Frame): number {
    const speed = lastScale > 0 && seconds > 0 ? Math.abs(Math.log2(view.scale / lastScale)) / seconds : 0;
    lastScale = view.scale;
    rush += (Math.min(1, speed / 3) - rush) * Math.min(1, seconds * 5);
    return rush;
  }

  return {
    resize(next) {
      size = next;
      look = undefined;
      device.resize(next.width, next.height);
    },
    prepare(view) { prepared = picturesIn(contentsOf(lookAt(view, size), still)); },
    draw(view, moment) {
      if (device.lost) return false;
      if (look?.view !== view) look = lookAt(view, size);
      const frame: Frame = { ...moment, look };
      const { now, clock } = moment;
      const contents = contentsIn(look);
      // A prepared picture is asked for once; after that it stays only as long as others do.
      prepared = prepared.filter((picture) => !pictures.answered(picture));
      pictures.want(prepared.length > 0 ? [...contents.wanted, ...prepared] : contents.wanted, now);
      pictures.take(size, moment);
      if (!device.ready('tile', 'window', 'picture', 'haze', 'scene', 'beacon')) return false;

      const laid = layCutouts(frame, contents);
      device.pass({ target: ground, blend: 'over', clear: [DARK] }, (draw) => {
        paintTiles(draw, frame, contents.tiles);
        cutouts.paint(draw, laid, frame);
      });
      device.pass({ target: maps, blend: 'mixed', clear: [STANDS, NOTHING, NOTHING] }, (draw) => {
        paintWindows(draw, frame, contents.windows);
        cutouts.hold(draw, laid, frame);
      });
      // Where two outlines meet the plainer one counts.
      device.pass({ target: fronts, blend: 'brightest', clear: [NOTHING] }, (draw) => {
        paintFronts(draw, frame, contents.fronts);
        cutouts.stand(draw, laid, frame);
      });

      const { width, height, ratio, scale, level } = look;
      const seen = {
        uniforms: { area: [-1, -1, 2, 2], pixels: [width, height], camera: [view.east, view.north, 1 / scale], level, time: clock, ratio, alive: still ? 0 : 1 },
        textures: { scene, grainMap: grain, front, motion, air, things, where: pictures.show(EFFECTS_PICTURE, now)?.texture ?? blank, sea: pictures.show(SEA_PICTURE, now)?.texture ?? blank },
      };
      device.pass({ target: mist, blend: 'replace' }, (draw) => { draw({ pipeline: 'haze', mesh: quad, ...seen }); });
      device.pass({ blend: 'replace' }, (draw) => {
        draw({
          pipeline: 'scene', mesh: quad, textures: { ...seen.textures, haze, heaves },
          uniforms: { ...seen.uniforms, ...litBy(frame.look), ...flashesIn(frame.look, clock, still), rush: still ? 0 : rushing(frame) },
        });
      });
      device.pass({ blend: 'over' }, (draw) => {
        living.paint(draw, frame);
        paintWanderer(draw, frame);
        living.weather(draw, frame);
        paintBeacons(draw, frame);
      });
      return pictures.answered(contents.tiles[0]);
    },
  };
}
