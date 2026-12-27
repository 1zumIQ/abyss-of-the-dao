import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { WANDERER } from '@daoyuan/world-map/atlas';
import { EFFECTS_PICTURE, SEA_PICTURE, TILE_OVERLAP, TILE_PIXELS, unhidden, WANDERER_PICTURE, type Picture } from '../art/index';
import { around, holds } from '../art/ground';
import { wandererAt, wandererWidth } from '../art/sites';
import { LAYERS } from '../life/atmosphere';
import { strikesAt } from '../life/storm';
import { watersAt } from '../life/kun';
import { smooth } from '../math';
import { createCity } from './city';
import { MOST_COVERS, WINDOW_EDGE } from './contract';
import { contentsOf, FADE_FROM, kunIn, MOVING_FROM, picturesIn, veinsIn, widthFor, type Contents } from './contents';
import { createCutouts } from './cutouts';
import { atOnce, sideOf, type Device, type Shares } from './device';
import { createEased, EASE } from './eased';
import { createFilms } from './films';
import { createKun } from './kun';
import { createLivingLayers } from './living-layers';
import { latest, lookAt, rectangleOf, touches, type Frame, type Look, type Moment, type Size, type View } from './look';
import { QUAD, WHOLE } from './meshes';
import { noise } from './noise';
import { createPictures, paintOpacity } from './pictures';
import { createRecorder, type Draw } from './recorder';
import { beaconsIn, boatsIn, flashesIn, placesIn } from './scene-lights';
import { createSigns, type Lettering } from './signs';
import { createSpotlight } from './spotlight';
import { createVeins } from './veins';

/** The pictures every view needs. */
const ALWAYS: readonly Picture[] = [EFFECTS_PICTURE, SEA_PICTURE];
/** How much shows of the maps and the outlines of a window so many milliseconds after they came. */
const cameIn = (milliseconds: number) => smooth(milliseconds / 900);
/** Steps a second in which pictures go to the graphics card once the map shows, and all else is prepared that a frame has no time to make. */
const STEPS_A_SECOND = 360;
/** Milliseconds of a frame that go into those preparations while nothing shows yet and the map waits for its pictures. */
const WAITING = 5;
/** Milliseconds in which the clouds before the map part. */
const PARTING = 1900;

/** Pixels beyond the part of the canvas that shows which are painted as well: what lies there shines into it. */
const AROUND = 96;
/** The share of a side of the canvas that has to be painted for so many pixels of it to show. */
const seenOf = (shown: number, side: number) => Math.min(1, (shown + (shown < side ? AROUND : 0)) / side);

export type Painting = Readonly<{
  /** Takes a new canvas, and how many of its pixels the painting on it is worked out with while it rests and while it moves. */
  resize(size: Size, shares: Shares): void;
  /** Loads what a view will need before the camera arrives there, on a canvas that may have another size by then. */
  prepare(view: View, on: Size): void;
  /** Takes the names as the page has drawn them. */
  letter(lettering: Lettering): void;
  /** Paints one frame. Reports whether there is anything to show yet. */
  draw(view: View, moment: Moment): boolean;
  /** Whether the Kun has water to leap from: not known while that is on its way. */
  readonly leaps: boolean | undefined;
}>;

/**
 * The painting on a device: the tiles and what was cut out of them, the maps of what may move in them, the mist,
 * the scene that brings all of it to life, and what lives over it. For a reader who wants it `still` nothing moves by itself.
 */
export function createPainting(device: Device, life: Lifetime, still: boolean): Painting {
  const quad = device.mesh({ row: 'corner', data: QUAD });
  const rectangle = device.mesh({ row: 'corner', data: QUAD }, { row: 'area' });
  const recorders = () => ({ resting: createRecorder(device, rectangle, 'resting'), moving: createRecorder(device, rectangle, 'moving') });
  let record = recorders();
  let shares: Shares = { resting: 1, moving: 1 };
  const whole = device.mesh({ row: 'corner', data: WHOLE });
  const beacons = device.mesh({ row: 'corner', data: QUAD }, { row: 'beacon' });
  const grainMap = atOnce(device.texture(noise(256)));
  const blank = atOnce(device.texture({ width: 1, height: 1, data: new Uint8Array(4) }));
  /** What everything over the painting reads. */
  const surroundings = { ...device.planes, grainMap };

  const pictures = createPictures(device, life);
  const films = createFilms(device, life);
  const city = createCity(device, quad, grainMap, pictures);
  const paintKun = createKun(device, quad, grainMap, pictures, films);
  const paintVeins = createVeins(quad, surroundings, blank, pictures);
  const cutouts = createCutouts(device, { grainMap, blank });
  const spotlight = createSpotlight(device, quad, surroundings, still);
  const living = createLivingLayers(device, surroundings, LAYERS, still, pictures);
  const signs = createSigns(device, quad, still);
  const preparations = (function* prepare() {
    yield* living.prepare();
    yield* spotlight.prepare();
  })();

  let size: Size = { width: 1, height: 1, ratio: 1 };
  let look: Look | undefined;
  let prepared: readonly Picture[] = [];
  let [rush, lastScale] = [0, 0];
  let shows = false;
  const parting = createEased();
  const contentsIn = latest((seen: Look) => contentsOf(seen, still));
  const wanted: Picture[] = [];
  const litBy = latest((seen: Look) => ({ ...placesIn(seen), ...boatsIn(seen, still) }));

  function paintTiles(draw: Draw, { look: seen, now }: Frame, tiles: Contents['tiles']) {
    const present = tiles.flatMap((tile) => {
      const paint = pictures.show(tile, now);
      if (!paint) return [];
      const opacity = paintOpacity(now - paint.since) * (tile.level === 0 ? 1 : smooth((seen.level - tile.level + FADE_FROM) / 0.5));
      return opacity > 0 ? [{ tile, texture: paint.texture, opacity }] : [];
    });
    for (const { tile: { west, north, units, bare }, texture, opacity } of unhidden(present, ({ tile, opacity: shown }) => shown === 1 && tile.bare === 0)) {
      draw({ pipeline: 'tile', mesh: rectangle, numbers: { area: rectangleOf(seen, west, north, units), overlap: TILE_OVERLAP / TILE_PIXELS, opacity, bare }, textures: { picture: texture } });
    }
  }

  /** Resolve each loaded window once for the moving pieces and the ground beneath them.
   * A window hides only what is under its fully opaque interior. Later windows are finer. */
  function layMaps({ look: seen, now }: Frame, windows: Contents['windows']) {
    const covers: number[] = [];
    const maps = windows.flatMap((window) => {
      const shown = pictures.show(window, now);
      if (!shown) return [];
      const { at, area } = window;
      const opacity = cameIn(now - shown.since);
      const visible = opacity * smooth((at[2] * 2 * seen.view.scale - MOVING_FROM) / 110);
      if (visible === 1) {
        const [west, north, width] = area;
        covers.push(west + width * WINDOW_EDGE, north - width * (1 - WINDOW_EDGE), west + width * (1 - WINDOW_EDGE), north - width * WINDOW_EDGE);
      }
      return [{ bounds: around(at), texture: shown.texture, opacity, area, visible, next: covers.length }];
    });
    return { maps, covers };
  }

  /** Where everything that was cut out in a view is at a moment. */
  function layCutouts(frame: Frame, sheets: Contents['sheets'], maps: ReturnType<typeof layMaps>['maps']) {
    const { look: { view }, now, clock } = frame;
    return sheets.flatMap((sheet) => {
      const shown = pictures.show(sheet, now);
      if (!shown) return [];
      const [east, north, half] = sheet.at;
      // The maps of the closest loaded window that it was cut out of.
      let home: (typeof maps)[number] | undefined;
      for (let i = maps.length - 1; i >= 0; i--) {
        if (holds(maps[i].bounds, [east, north])) { home = maps[i]; break; }
      }
      // It comes in as it was painted and only then begins to move, and it is back in its painted place before it is too small to be shown.
      const [since, near] = [now - shown.since, (half * 2 * view.scale) / MOVING_FROM - 1];
      return [cutouts.lay({
        sheet, texture: shown.texture, home, age: clock - shown.clock,
        opacity: paintOpacity(since) * smooth(near / 0.25), settled: smooth(since / 1600) * smooth((near - 0.25) / 0.55),
      }, frame)];
    });
  }

  function paintMaps(draw: Draw, { maps, covers }: ReturnType<typeof layMaps>) {
    for (const { texture, area, visible, next } of maps) {
      draw({ pipeline: 'window', mesh: rectangle, numbers: { area, opacity: visible, covers: covers.slice(next, next + MOST_COVERS * 4) }, textures: { picture: texture } });
    }
  }

  function paintOutlines(draw: Draw, now: number, windows: Contents['fronts']) {
    for (const window of windows) {
      const shown = pictures.show(window, now);
      if (shown) draw({ pipeline: 'outline', mesh: rectangle, numbers: { area: window.area, opacity: cameIn(now - shown.since) }, textures: { picture: shown.texture } });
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
      pipeline: 'inset', mesh: quad, textures: { picture: shown.texture },
      numbers: { area: [x - span / 2, y + span * 0.46 + Math.sin(clock * 0.5) * span * 0.012, span, -span * 0.875], opacity: (0.93 + 0.05 * Math.sin(clock * 0.7)) * clearer * paintOpacity(now - shown.since) },
    });
  }

  function paintBeacons(draw: Draw, frame: Frame) {
    const rows = beaconsIn(frame, spotlight.on);
    if (rows.length > 0) draw({ pipeline: 'beacon', mesh: beacons, stream: rows, numbers: {}, textures: surroundings });
  }

  /** The clouds before the map, which part once it has something to show. */
  function paintVeil(draw: Draw, { now }: Frame) {
    const opened = still ? 1 : parting(Number(shows), now, [PARTING, EASE.veil]);
    if (opened < 1) draw({ pipeline: 'veil', mesh: whole, numbers: { opened }, textures: { grainMap } });
  }

  /** How fast the camera zooms, from 0 to 1, a little after it does. */
  function rushing({ look: { view }, seconds }: Frame): number {
    const speed = lastScale > 0 && seconds > 0 ? Math.abs(Math.log2(view.scale / lastScale)) / seconds : 0;
    lastScale = view.scale;
    rush += (Math.min(1, speed / 3) - rush) * Math.min(1, seconds * 5);
    return rush;
  }

  return {
    resize(next, by) {
      [size, shares] = [next, by];
      look = undefined;
      device.resize(next.width, next.height, by);
      record = recorders();
    },
    letter: signs.letter,
    get leaps() {
      const plays = films.plays(watersAt(0)[0].water);
      return plays && !device.ready('kun', 'film') ? undefined : plays;
    },
    prepare(view, on) { prepared = picturesIn(contentsOf(lookAt(view, on), still)); },
    draw(view, moment) {
      if (device.lost) return false;
      if (look?.view !== view) look = lookAt(view, size);
      const frame: Frame = { ...moment, look };
      const { now, clock } = moment;
      const contents = contentsIn(look);
      // A prepared picture is asked for once; after that it stays only as long as others do.
      if (prepared.length) prepared = prepared.filter((picture) => !pictures.answered(picture));
      const wanderer = wandererIn(frame);
      const crossing = still ? undefined : kunIn(moment, size);
      films.play(crossing?.films ?? []);
      const basin = still ? undefined : city.plan(frame, contents.ruins !== undefined);
      const veins = veinsIn(contents, moment.awake.veins);
      wanted.length = 0;
      if (crossing?.skin) wanted.push(crossing.skin);
      if (basin) wanted.push(...basin.wanted);
      if (veins) wanted.push(...veins.wanted);
      wanted.push(...ALWAYS);
      wanted.push(...picturesIn(contents, moment.passing));
      if (moment.pointed === 'dragon' || moment.awake.dragon !== undefined) wanted.push(...contents.fires);
      if (wanderer) wanted.push(wanderer.picture);
      if (prepared.length) wanted.push(...prepared);
      pictures.want(wanted, now);
      const steps = shows ? Math.max(1, Math.round(moment.seconds * STEPS_A_SECOND)) : Infinity;
      let free = pictures.take(size, moment, steps);
      const until = performance.now() + (shows ? 0 : WAITING);
      while (free) free = !preparations.next().done && performance.now() < until;
      if (!device.ready('tile', 'window', 'outline', 'bareGround', 'bareMaps', 'bareFronts', 'haze', 'scene', 'inset', 'beacon', 'mark', 'name', 'veil')) return false;

      const motion = layMaps(frame, contents.windows);
      const laid = layCutouts(frame, contents.sheets, motion.maps);
      const within = laid.flatMap((sheet) => sheet.within);
      const { width, height, ratio, scale, level, detail, patternLevel } = look;
      const seen = { ...surroundings, regions: pictures.show(EFFECTS_PICTURE, now)?.texture ?? blank, sea: pictures.show(SEA_PICTURE, now)?.texture ?? blank };
      const pace = shares.moving < shares.resting && moment.moving ? 'moving' : 'resting';
      const grain = [width, height].map((side) => side / sideOf(side, shares[pace]));
      record[pace]({ camera: [view.east, view.north, 1 / scale], level, pixels: [width, height], grain, time: clock, ratio, scale, alive: still ? 0 : 1, detail, patternLevel }, [seenOf(moment.stage.width * ratio, width), seenOf(moment.stage.height * ratio, height)], within, (pass) => {
        pass('ground', { rests: (draw) => { paintTiles(draw, frame, contents.tiles); }, moves: (draw) => { cutouts.paint(draw, laid, frame); } });
        pass('maps', { rests: (draw) => { paintMaps(draw, motion); }, moves: (draw) => { cutouts.hold(draw, laid); } });
        // Where two outlines meet the plainer one counts.
        pass('fronts', { rests: (draw) => { paintOutlines(draw, now, contents.fronts); }, moves: (draw) => { cutouts.stand(draw, laid); } });
        pass('mist', { moves: (draw) => { draw({ pipeline: 'haze', mesh: whole, numbers: {}, textures: seen }); } });
        pass('canvas', { moves: (draw) => {
          const strikes = still ? [] : strikesAt(clock);
          draw({ pipeline: 'scene', mesh: whole, numbers: { ...litBy(frame.look), ...flashesIn(frame.look, strikes), rush: still ? 0 : rushing(frame) }, textures: seen });
          // What shines by itself does so in the light as well, and is not made to shine brighter.
          spotlight.paint(draw, frame);
          living.paint(draw, frame, strikes);
          paintVeins(draw, frame, contents.veinPasses, veins);
          if (contents.ruins) city.paint(draw, frame, contents.ruins, basin);
          if (wanderer) paintWanderer(draw, frame, wanderer);
          living.weather(draw, frame, basin?.wind ?? 0);
          paintBeacons(draw, frame);
        } });
        pass('signs', { moves: (draw) => {
          signs.paint(draw, frame);
          paintKun(draw, frame, seen.sea, crossing);
          paintVeil(draw, frame);
        } });
      });
      shows ||= pictures.answered(contents.tiles[0]);
      return shows;
    },
  };
}
