import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { WANDERER } from '@daoyuan/world-map/atlas';
import type { Land } from '../art/deer';
import { EFFECTS_PICTURE, SEA_PICTURE, TILE_OVERLAP, TILE_PIXELS, unhidden, WANDERER_PICTURE, type Picture } from '../art/index';
import { around, holds } from '../art/ground';
import { wandererAt, wandererWidth } from '../art/sites';
import { RUINS } from '../art/wonders';
import { LAYERS } from '../life/atmosphere';
import { goesByChanged, landUnder } from '../life/deer';
import { WAKING } from '../life/wonders';
import { smooth } from '../math';
import { MOST_COVERS, WINDOW_EDGE } from './contract';
import { contentsOf, FADE_FROM, MOVING_FROM, picturesIn, widthFor, type Contents } from './contents';
import { createCutouts } from './cutouts';
import { createBeast } from './deer';
import { atOnce, sideOf, type Device, type Shares } from './device';
import { createEased, EASE } from './eased';
import { createLivingLayers } from './living-layers';
import { latest, lookAt, squareOf, touches, windowOf, type Frame, type Look, type Moment, type Size, type View } from './look';
import { QUAD, WHOLE } from './meshes';
import { noise } from './noise';
import { createPictures } from './pictures';
import { createRecorder, type Draw } from './recorder';
import { beaconsIn, boatsIn, flashesIn, placesIn } from './scene-lights';
import { createSigns, type Lettering } from './signs';
import { createSpotlight } from './spotlight';

/** The pictures every view needs. */
const ALWAYS: readonly Picture[] = [EFFECTS_PICTURE, SEA_PICTURE];
/** How much shows of the maps and the outlines of a window so many milliseconds after they came. */
const cameIn = (milliseconds: number) => smooth(milliseconds / 900);
/** Steps a second in which pictures go to the graphics card once the map shows, and all else is prepared that a frame has no time to make. */
const STEPS_A_SECOND = 360;
/** Milliseconds of a frame after which none of those steps begins. Safari takes so long for each that a frame would come later and later if it made up for the one before. */
const TAKING = 5;
/** Milliseconds of a frame that go into those preparations while nothing shows yet and the map waits for its pictures. */
const WAITING = 5;
/** Milliseconds in which the clouds before the map part. */
const PARTING = 1900;

/** The maps and the outlines that a frame needs. While the beast is up those of the changed land are among them. */
type Windows = Readonly<{ [Kind in 'windows' | 'fronts']: readonly (Contents[Kind][number] & Readonly<{ changed?: boolean }>)[] }>;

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
  /** Whether a wonder can wake here. */
  able(id: string): boolean;
  /** Loads what a wonder wakes with, and tells whether all of that is there. */
  rouse(id: string): boolean;
  /** Whether what is filmed of the beast has fallen behind, so that its time has to stand still. */
  readonly late: boolean;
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
  const cutouts = createCutouts(device, { grainMap, blank });
  const spotlight = createSpotlight(device, quad, surroundings, still);
  const living = createLivingLayers(device, surroundings, LAYERS, still, { show: pictures.show });
  const signs = createSigns(device, quad, still);
  const beast = createBeast(device, life, quad, surroundings, pictures, still);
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
  const contentsOn = (land: Land) => latest((seen: Look) => {
    const contents = contentsOf(seen, still, land);
    return { ...contents, wanted: [...ALWAYS, ...picturesIn(contents)], passed: [...ALWAYS, ...picturesIn(contents, true)] };
  });
  const contentsIn = { untouched: contentsOn('untouched'), changed: contentsOn('changed') };
  /** The maps and the outlines of both lands while the beast is up, those of the changed one right over the ones whose place they take. */
  const ofBoth = latest((seen: Look) => {
    const [before, after] = [contentsIn.untouched(seen), contentsIn.changed(seen)];
    const over = <Each extends Contents['windows'][number] | Contents['fronts'][number]>(old: readonly Each[], next: readonly Each[]) => {
      const known = new Set(old.map(({ key }) => key));
      return [...old, ...next.filter(({ key }) => !known.has(key)).map((each) => ({ ...each, changed: true }))].sort((a, b) => b.at[2] - a.at[2]);
    };
    return { windows: over(before.windows, after.windows), fronts: over(before.fronts, after.fronts) };
  });
  /** How the land of the beast lies that the tiles show. */
  let land: Land = 'untouched';
  const litBy = latest((seen: Look) => ({ ...placesIn(seen), ...boatsIn(seen, still) }));

  function paintTiles(draw: Draw, { look: seen, now }: Frame, tiles: Contents['tiles']) {
    const present = tiles.flatMap((tile) => {
      const paint = pictures.show(tile, now);
      if (!paint) return [];
      const opacity = smooth((now - paint.since) / 280) * (tile.level === 0 ? 1 : smooth((seen.level - tile.level + FADE_FROM) / 0.5));
      return opacity > 0 ? [{ tile, texture: paint.texture, opacity }] : [];
    });
    for (const { tile: { west, north, units, bare }, texture, opacity } of unhidden(present, ({ tile, opacity: shown }) => shown === 1 && tile.bare === 0)) {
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
        const map = holds(around(window.at), [east, north]) ? pictures.show(window, now) : undefined;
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

  /** How much shows of what is so in the changed land alone. */
  const shareOf = ({ changed }: Readonly<{ changed?: boolean }>, { awake }: Frame['beast']) => (changed && awake ? goesByChanged(awake) : 1);

  /** Lays the maps of the windows over each other. */
  function paintMaps(draw: Draw, { look: seen, now, beast: itself }: Frame, windows: Windows['windows']) {
    const present = windows.flatMap((window) => {
      const shown = pictures.show(window, now);
      // They come in with time, and with the zoom as well, so that nothing stops at once when the camera draws back.
      return shown ? [{ texture: shown.texture, area: windowOf(seen, window.at), opacity: cameIn(now - shown.since) * smooth((window.at[2] * 2 * seen.view.scale - MOVING_FROM) / 110) * shareOf(window, itself) }] : [];
    });
    /** What a window hides once it is all there: all but its edges. */
    const hides = ({ area: [west, north, width], opacity }: (typeof present)[number]) => (opacity === 1
      ? [west + width * WINDOW_EDGE, north - width * (1 - WINDOW_EDGE), west + width * (1 - WINDOW_EDGE), north - width * WINDOW_EDGE] : []);
    for (const [index, { texture, ...numbers }] of present.entries()) {
      draw({ pipeline: 'window', mesh: rectangle, numbers: { ...numbers, covers: present.slice(index + 1).flatMap(hides).slice(0, MOST_COVERS * 4) }, textures: { picture: texture } });
    }
  }

  function paintOutlines(draw: Draw, { look: seen, now, beast: itself }: Frame, windows: Windows['fronts']) {
    for (const window of windows) {
      const shown = pictures.show(window, now);
      if (shown) draw({ pipeline: 'outline', mesh: rectangle, numbers: { area: windowOf(seen, window.at), opacity: cameIn(now - shown.since) * shareOf(window, itself) }, textures: { picture: shown.texture } });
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
    able: (id) => id !== 'deer' || beast.able,
    rouse: (id) => id !== 'deer' || (look !== undefined && beast.rouse(look, land)),
    get late() { return beast.late; },
    prepare(view, on) { prepared = picturesIn(contentsOf(lookAt(view, on), still, land)); },
    draw(view, moment) {
      if (device.lost) return false;
      if (look?.view !== view) look = lookAt(view, size);
      const frame: Frame = { ...moment, look };
      const { now, clock } = moment;
      land = moment.beast.awake ? landUnder(moment.beast.awake) : moment.beast.land;
      const contents = contentsIn[land](look);
      const { windows, fronts }: Windows = moment.beast.awake ? ofBoth(look) : contents;
      // A prepared picture is asked for once; after that it stays only as long as others do.
      prepared = prepared.filter((picture) => !pictures.answered(picture));
      const wanderer = wandererIn(frame);
      const stirred = Object.keys(RUINS).some((id) => moment.pointed === id || clock - (moment.woken.get(id) ?? -Infinity) < WAKING.sleeps);
      pictures.want([...(moment.passing ? contents.passed : contents.wanted), ...(moment.beast.awake ? [...windows, ...fronts] : []), ...beast.wants(frame), ...(stirred ? contents.fires : []), ...(wanderer ? [wanderer.picture] : []), ...prepared], now);
      const steps = shows ? Math.max(1, Math.round(moment.seconds * STEPS_A_SECOND)) : Infinity;
      let free = pictures.take(size, moment, steps, shows ? performance.now() + TAKING : Infinity);
      const until = performance.now() + (shows ? 0 : WAITING);
      while (free) free = !preparations.next().done && performance.now() < until;
      if (!device.ready('tile', 'window', 'outline', 'bareGround', 'bareMaps', 'bareFronts', 'haze', 'scene', 'wanderer', 'beacon', 'mark', 'name', 'veil')) return false;

      const laid = layCutouts(frame, contents);
      const within = laid.flatMap((sheet) => sheet.within);
      const { width, height, ratio, scale, level, detail, patternLevel } = look;
      const seen = { ...surroundings, regions: pictures.show(EFFECTS_PICTURE, now)?.texture ?? blank, sea: pictures.show(SEA_PICTURE, now)?.texture ?? blank };
      const pace = shares.moving < shares.resting && moment.moving ? 'moving' : 'resting';
      const grain = [width, height].map((side) => side / sideOf(side, shares[pace]));
      record[pace]({ camera: [view.east, view.north, 1 / scale], level, pixels: [width, height], grain, time: clock, ratio, scale, alive: still ? 0 : 1, dusk: beast.dusk(frame), detail, patternLevel }, [seenOf(moment.stage.width * ratio, width), seenOf(moment.stage.height * ratio, height)], within, (pass) => {
        pass('ground', { rests: (draw) => {
          paintTiles(draw, frame, contents.tiles);
          for (const { textures, numbers } of beast.renewed(frame)) draw({ pipeline: 'renewed', mesh: rectangle, textures, numbers });
        }, moves: (draw) => { cutouts.paint(draw, laid, frame); } });
        pass('maps', { rests: (draw) => { paintMaps(draw, frame, windows); }, moves: (draw) => { cutouts.hold(draw, laid, frame); } });
        // Where two outlines meet the plainer one counts.
        pass('fronts', { rests: (draw) => { paintOutlines(draw, frame, fronts); }, moves: (draw) => { cutouts.stand(draw, laid); } });
        pass('mist', { moves: (draw) => { draw({ pipeline: 'haze', mesh: whole, numbers: {}, textures: seen }); } });
        pass('canvas', { moves: (draw) => {
          draw({ pipeline: 'scene', mesh: whole, numbers: { ...litBy(frame.look), ...flashesIn(frame.look, clock, still), rush: still ? 0 : rushing(frame), ...beast.land(frame) }, textures: seen });
          // What shines by itself does so in the light as well, and is not made to shine brighter.
          spotlight.paint(draw, frame);
          living.paint(draw, frame);
          beast.paint(draw, frame);
          if (wanderer) paintWanderer(draw, frame, wanderer);
          living.weather(draw, frame);
          paintBeacons(draw, frame);
        } });
        pass('signs', { moves: (draw) => {
          signs.paint(draw, frame);
          paintVeil(draw, frame);
        } });
      });
      shows ||= pictures.answered(contents.tiles[0]);
      return shows;
    },
  };
}
