import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { WANDERER } from '@daoyuan/world-map/atlas';
import { EFFECTS_PICTURE, SEA_PICTURE, TILE_OVERLAP, TILE_PIXELS, unhidden, WANDERER_PICTURE, type Picture } from '../art/index';
import { wandererAt, wandererWidth } from '../art/sites';
import { BEACONS, LAYERS } from '../life/atmosphere';
import { chance, smooth, wander } from '../life/living';
import { MOST_COVERS, WINDOW_EDGE } from './contract';
import { contentsOf, FADE_FROM, MOVING_FROM, picturesIn, widthFor, type Contents } from './contents';
import { createCutouts } from './cutouts';
import type { Device } from './device';
import { createLivingLayers } from './living-layers';
import { latest, lookAt, squareOf, touches, windowOf, type Frame, type Look, type Moment, type Size, type View } from './look';
import { QUAD, WHOLE } from './meshes';
import { noise } from './noise';
import { createPictures } from './pictures';
import { createRecorder, type Draw } from './recorder';
import { boatsIn, flashesIn, placesIn } from './scene-lights';
import { createSpotlight } from './spotlight';

/** The pictures every view needs. */
const ALWAYS: readonly Picture[] = [EFFECTS_PICTURE, SEA_PICTURE];
/** How much shows of the maps and the outlines of a window so many milliseconds after they came. */
const cameIn = (milliseconds: number) => smooth(milliseconds / 900);

export type Painting = Readonly<{
  resize(size: Size): void;
  /** Loads what a view will need before the camera arrives there, on a canvas that may have another size by then. */
  prepare(view: View, on: Size): void;
  /** Paints one frame. Reports whether there is anything to show yet. */
  draw(view: View, moment: Moment): boolean;
}>;

/**
 * The painting on a device: the tiles and what was cut out of them, the maps of what may move in them, the mist,
 * the scene that brings all of it to life, and what lives over it. For a reader who wants it `still` nothing moves by itself.
 */
export function createPainting(device: Device, life: Lifetime, still: boolean): Painting {
  const quad = device.mesh({ row: 'corner', data: QUAD });
  const rectangle = device.mesh({ row: 'corner', data: QUAD }, { row: 'area' });
  let record = createRecorder(device, rectangle);
  const whole = device.mesh({ row: 'corner', data: WHOLE });
  const stars = device.mesh({ row: 'corner', data: QUAD }, { row: 'beacon' });
  const grainMap = device.texture(noise(256));
  const blank = device.texture({ width: 1, height: 1, data: new Uint8Array(4) });
  /** What everything over the painting reads. */
  const around = { ...device.planes, grainMap };

  const pictures = createPictures(device, life);
  const cutouts = createCutouts(device, { grainMap, blank });
  const living = createLivingLayers(device, around, LAYERS, still);
  const spotlight = createSpotlight(device, quad, around, still);

  let size: Size = { width: 1, height: 1, ratio: 1 };
  let look: Look | undefined;
  let prepared: readonly Picture[] = [];
  let [rush, lastScale] = [0, 0];
  const contentsIn = latest((seen: Look) => {
    const contents = contentsOf(seen, still);
    return { ...contents, wanted: [...ALWAYS, ...picturesIn(contents)], passed: [...ALWAYS, ...picturesIn(contents, true)] };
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
      draw({ pipeline: 'tile', mesh: rectangle, numbers: { area: squareOf(seen, west, north, units), overlap: TILE_OVERLAP / TILE_PIXELS, opacity, bare }, textures: { picture: texture } });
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
        return map ? [{ texture: map.texture, at: window.at, opacity: cameIn(now - map.since) }] : [];
      }).at(-1);
      // It comes in as it was painted and only then begins to move, and it is back in its painted place before it is too small to be shown.
      const [since, near] = [now - shown.since, (half * 2 * view.scale) / MOVING_FROM - 1];
      return [cutouts.lay({
        sheet, texture: shown.texture, home, age: clock - shown.clock,
        opacity: smooth(since / 280) * smooth(near / 0.25), settled: smooth(since / 1600) * smooth((near - 0.25) / 0.55),
      }, frame)];
    });
  }

  /** Lays the maps of the windows over each other. */
  function paintMaps(draw: Draw, { look: seen, now }: Frame, windows: Contents['windows']) {
    const present = windows.flatMap((window) => {
      const shown = pictures.show(window, now);
      // They come in with time, and with the zoom as well, so that nothing stops at once when the camera draws back.
      return shown ? [{ texture: shown.texture, area: windowOf(seen, window.at), opacity: cameIn(now - shown.since) * smooth((window.at[2] * 2 * seen.view.scale - MOVING_FROM) / 110) }] : [];
    });
    /** What a window hides once it is all there: all but its edges. */
    const hides = ({ area: [west, north, width], opacity }: (typeof present)[number]) => (opacity === 1
      ? [west + width * WINDOW_EDGE, north - width * (1 - WINDOW_EDGE), west + width * (1 - WINDOW_EDGE), north - width * WINDOW_EDGE] : []);
    for (const [index, { texture, ...numbers }] of present.entries()) {
      draw({ pipeline: 'window', mesh: rectangle, numbers: { ...numbers, covers: present.slice(index + 1).flatMap(hides).slice(0, MOST_COVERS * 4) }, textures: { picture: texture } });
    }
  }

  function paintOutlines(draw: Draw, { look: seen, now }: Frame, windows: Contents['fronts']) {
    for (const window of windows) {
      const shown = pictures.show(window, now);
      if (shown) draw({ pipeline: 'outline', mesh: rectangle, numbers: { area: windowOf(seen, window.at), opacity: cameIn(now - shown.since) }, textures: { picture: shown.texture } });
    }
  }

  /** Where 天机阁 is on the canvas and how wide, with its picture as large as that; nothing while it is out of view. */
  function wandererIn({ look: seen, clock }: Frame) {
    const [at, span] = [seen.on(wandererAt(clock)), wandererWidth(seen.view.scale) * seen.ratio];
    return touches(seen, at, span) ? { at, span, picture: { ...WANDERER_PICTURE, width: widthFor(WANDERER_PICTURE.width, span) } } : undefined;
  }

  function paintWanderer(draw: Draw, { now, clock }: Frame, { at: [x, y], span, picture }: NonNullable<ReturnType<typeof wandererIn>>) {
    const shown = pictures.show(picture, now);
    if (!shown) return;
    // Its picture carries the cloud it stands in, out of which it comes when the reader points at it.
    const clearer = 1 + 0.35 * smooth(spotlight.on(WANDERER));
    draw({
      pipeline: 'wanderer', mesh: quad, textures: { picture: shown.texture },
      numbers: { area: [x - span / 2, y + span * 0.46 + Math.sin(clock * 0.5) * span * 0.012, span, -span * 0.875], opacity: (0.93 + 0.05 * Math.sin(clock * 0.7)) * clearer * smooth((now - shown.since) / 280) },
    });
  }

  function paintBeacons(draw: Draw, { look: { ratio, level, on }, clock }: Frame) {
    const amount = 1 - smooth((level - 2.4) / 1.7);
    if (amount === 0) return;
    const rows = BEACONS.flatMap(({ at, hue }, index) => [
      // Seen from farther away the places stand closer together, and their stars are smaller.
      ...on(at), (34 + 10 * chance(index, 81)) * (1 + 0.9 * smooth(level / 3)) * ratio, wander(clock / (2.4 + 2.2 * chance(index, 82)), index), ...hue,
    ]);
    draw({ pipeline: 'beacon', mesh: stars, stream: Float32Array.from(rows), numbers: { amount }, textures: around });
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
      record = createRecorder(device, rectangle);
    },
    prepare(view, on) { prepared = picturesIn(contentsOf(lookAt(view, on), still)); },
    draw(view, moment) {
      if (device.lost) return false;
      if (look?.view !== view) look = lookAt(view, size);
      const frame: Frame = { ...moment, look };
      const { now, clock } = moment;
      const contents = contentsIn(look);
      // A prepared picture is asked for once; after that it stays only as long as others do.
      prepared = prepared.filter((picture) => !pictures.answered(picture));
      const wanderer = wandererIn(frame);
      pictures.want([...(moment.passing ? contents.passed : contents.wanted), ...(wanderer ? [wanderer.picture] : []), ...prepared], now);
      pictures.take(size, moment);
      if (!device.ready('tile', 'window', 'outline', 'bareGround', 'bareMaps', 'bareFronts', 'haze', 'scene', 'wanderer', 'beacon')) return false;

      const laid = layCutouts(frame, contents);
      const within = laid.flatMap((sheet) => sheet.within);
      const { width, height, ratio, scale, level } = look;
      const seen = { ...around, regions: pictures.show(EFFECTS_PICTURE, now)?.texture ?? blank, sea: pictures.show(SEA_PICTURE, now)?.texture ?? blank };
      record({ camera: [view.east, view.north, 1 / scale], level, pixels: [width, height], time: clock, ratio, scale, alive: still ? 0 : 1 }, within, (pass) => {
        pass('ground', { rests: (draw) => { paintTiles(draw, frame, contents.tiles); }, moves: (draw) => { cutouts.paint(draw, laid, frame); } });
        pass('maps', { rests: (draw) => { paintMaps(draw, frame, contents.windows); }, moves: (draw) => { cutouts.hold(draw, laid, frame); } });
        // Where two outlines meet the plainer one counts.
        pass('fronts', { rests: (draw) => { paintOutlines(draw, frame, contents.fronts); }, moves: (draw) => { cutouts.stand(draw, laid); } });
        pass('mist', { moves: (draw) => { draw({ pipeline: 'haze', mesh: whole, numbers: {}, textures: seen }); } });
        pass('canvas', { moves: (draw) => {
          draw({ pipeline: 'scene', mesh: whole, numbers: { ...litBy(frame.look), ...flashesIn(frame.look, clock, still), rush: still ? 0 : rushing(frame) }, textures: seen });
          // What shines by itself does so in the light as well, and is not made to shine brighter.
          spotlight.paint(draw, frame);
          living.paint(draw, frame);
          if (wanderer) paintWanderer(draw, frame, wanderer);
          living.weather(draw, frame);
          paintBeacons(draw, frame);
        } });
      });
      return pictures.answered(contents.tiles[0]);
    },
  };
}
