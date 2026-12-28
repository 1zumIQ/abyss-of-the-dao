import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { WANDERER, type Point } from '@daoyuan/world-map/atlas';
import type { Land } from '../art/deer';
import { EFFECTS_PICTURE, SEA_PICTURE, tileAt, unhidden, WANDERER_PICTURE, type Picture } from '../art/index';
import { FINEST_LEVEL, TILE_OVERLAP, TILE_PIXELS } from '../art/scroll';
import { around, holds, overlap } from '../art/ground';
import { WANDERER_SIZE, wandererAt, wandererWidth } from '../art/sites';
import type { WonderId } from '../art/wonders';
import { LAYERS } from '../life/atmosphere';
import type { Exchange } from '../life/caravan';
import { RIDGE, visibleSand } from '../life/dunes';
import { sweptAt } from '../life/monk';
import { strikesAt } from '../life/storm';
import { smooth } from '../math';
import { createCaravan } from './caravan';
import { MOST_COVERS, WINDOW_EDGE } from './contract';
import { contentsOf, eitherOf, FADE_FROM, MOVING_FROM, picturesIn, widthFor, type Contents } from './contents';
import { createCranes } from './cranes';
import { createCutouts } from './cutouts';
import { atOnce, sideOf, type Device, type Shares } from './device';
import { createEased, EASE } from './eased';
import { createFallingIsle } from './falling-isle';
import { createFerry } from './ferry';
import type { Pace } from './films';
import { createFishing } from './fishing';
import type { Lettering } from './lettering';
import { createLivingLayers } from './living-layers';
import { areaOf, latest, lookAt, rectangleOf, touches, type Frame, type Look, type Moment, type Size, type View } from './look';
import { createMarket } from './market';
import { QUAD, WHOLE } from './meshes';
import { noise } from './noise';
import { createPeaches } from './peaches';
import { createMountain } from './peak';
import { createPictures, paintOpacity } from './pictures';
import { createPractice } from './practice';
import { createRecorder, type Draw } from './recorder';
import { beaconsIn, boatsIn, flashesIn, placesIn } from './scene-lights';
import { createSigns } from './signs';
import { createSkiff } from './skiff';
import { createSpotlight } from './spotlight';
import { createTails } from './tails';
import { createWedding } from './wedding';
import { createWoodcutter } from './woodcutter';
import { createWonders } from './wonders';

/** The pictures every view needs. */
const ALWAYS: readonly Picture[] = [EFFECTS_PICTURE, SEA_PICTURE];
/** The white star in the galaxy of 无垠沙海镜像. The same tile goes on under the near bank even when the pit is out of view. */
const GALAXY = [-1520.95, -183.3] as const;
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
/** The way in which names and marks step aside in the dark, and come back. */
const HUSHES = [450, EASE.soft] as const;

/** What a frame may show. While the deer is up that is what either land has. */
type Shows = ReturnType<typeof eitherOf>;

/** Pixels beyond the part of the canvas that shows which are painted as well: what lies there shines into it. */
const AROUND = 96;
/** The share of a side of the canvas that has to be painted for so many pixels of it to show. */
const seenOf = (shown: number, side: number) => Math.min(1, (shown + (shown < side ? AROUND : 0)) / side);

/** A quiet float or a ferry still in motion takes the tap without offering an action. */
export type Figure = Readonly<
  { kind: 'chair' | 'crane' | 'peak' | 'ferry' | null } |
  { kind: 'float'; bite: number } |
  { kind: 'shadow'; exchange: Exchange }
>;

export type Painting = Readonly<{
  /** Takes a new canvas, and how many of its pixels the painting on it is worked out with while it rests and while it moves. */
  resize(size: Size, shares: Shares): void;
  /** Loads what a view will need before the camera arrives there, on a canvas that may have another size by then. */
  prepare(view: View, on: Size): void;
  /** Takes the names as the page has drawn them. */
  letter(lettering: Lettering): void;
  /** Whether a wonder can wake here. */
  able(id: WonderId): boolean;
  /** A hand approaching the boat where it was last painted. */
  approachSkiff?(spot: Point): boolean;
  /** Test a moving figure where it was painted in the last frame. */
  figureAt?(spot: Point, room: number): Figure | undefined;
  /** Whether time goes on for one that is awake, by what the last frame took. */
  pace(id: WonderId): Pace;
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
  const living = createLivingLayers(device, surroundings, LAYERS, still, pictures.show);
  const practice = still ? undefined : createPractice(device, surroundings);
  const woodcutter = still ? undefined : createWoodcutter(device, surroundings);
  const caravan = still ? undefined : createCaravan(device, surroundings);
  const isle = still ? undefined : createFallingIsle(device, quad, surroundings);
  const peaches = still ? undefined : createPeaches(device, quad, surroundings);
  const market = createMarket(device, pictures.show, still);
  const wedding = still ? undefined : createWedding(device, pictures.show);
  const peak = still ? undefined : createMountain(cutouts, pictures.show);
  const cranes = still ? undefined : createCranes(device, surroundings);
  const fishing = still ? undefined : createFishing(device, surroundings);
  const skiff = still ? undefined : createSkiff(device, surroundings);
  const tails = still ? undefined : createTails(device, surroundings);
  const ferry = still ? undefined : createFerry(device, quad, surroundings);
  const wonders = createWonders(device, life, { quad, rectangle, surroundings, blank, show: pictures.show }, pictures, still);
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
  const [parting, hushing] = [createEased(), createEased()];
  const contentsOn = (land: Land) => latest((seen: Look) => contentsOf(seen, still, land));
  const contentsIn = { untouched: contentsOn('untouched'), changed: contentsOn('changed') };
  const eitherIn = latest((seen: Look) => eitherOf(contentsIn.untouched(seen), contentsIn.changed(seen)));
  /** How the land over the deer lies that the tiles show. */
  let land: Land = 'untouched';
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
   * A window hides only what is under its fully opaque interior. Later windows are finer. `changes` is how much shows of those of the changed land. */
  function layMaps({ look: seen, now }: Frame, windows: Shows['windows'], changes: number) {
    const covers: number[] = [];
    const maps = windows.flatMap((window) => {
      const shown = pictures.show(window, now);
      if (!shown) return [];
      const { at, area, changed } = window;
      const opacity = cameIn(now - shown.since);
      const visible = opacity * smooth((at[2] * 2 * seen.view.scale - MOVING_FROM) / 110) * (changed ? changes : 1);
      if (visible === 1) {
        const [west, north, width] = area;
        covers.push(west + width * WINDOW_EDGE, north - width * (1 - WINDOW_EDGE), west + width * (1 - WINDOW_EDGE), north - width * WINDOW_EDGE);
      }
      return [{ bounds: around(at), texture: shown.texture, opacity, area, visible, next: covers.length, ofLand: !changed || land === 'changed' }];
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
      // The maps of the closest loaded window that it was cut out of, on the land that shows.
      let home: (typeof maps)[number] | undefined;
      for (let i = maps.length - 1; i >= 0; i--) {
        if (maps[i].ofLand && holds(maps[i].bounds, [east, north])) { home = maps[i]; break; }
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

  function paintOutlines(draw: Draw, now: number, windows: Shows['fronts'], changes: number) {
    for (const window of windows) {
      const shown = pictures.show(window, now);
      if (shown) draw({ pipeline: 'outline', mesh: rectangle, numbers: { area: window.area, opacity: cameIn(now - shown.since) * (window.changed ? changes : 1) }, textures: { picture: shown.texture } });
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
      numbers: { area: [x - span / 2, y + span * 0.46 + Math.sin(clock * 0.5) * span * 0.012, span, (-span * WANDERER_SIZE[1]) / WANDERER_SIZE[0]], opacity: (0.93 + 0.05 * Math.sin(clock * 0.7)) * clearer * paintOpacity(now - shown.since) },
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
    able: (id) => wonders.able(id) && (id !== 'tenth' || wonders.tenth.open),
    approachSkiff: skiff?.approach,
    figureAt(spot, room) {
      if (wedding?.onChair(spot, room)) return { kind: 'chair' };
      if (cranes?.onCrane(spot, room)) return { kind: 'crane' };
      const exchange = caravan?.onShadow(spot, room);
      if (exchange) return { kind: 'shadow', exchange };
      if (peak?.under(spot, room)) return { kind: 'peak' };
      const bite = fishing?.onFloat(spot, room);
      if (bite !== undefined) return bite < 0 ? { kind: null } : { kind: 'float', bite };
      const moored = ferry?.onBoat(spot, room);
      if (moored !== undefined) return { kind: moored ? 'ferry' : null };
    },
    pace: wonders.pace,
    prepare(view, on) {
      const ahead = lookAt(view, on);
      prepared = [...picturesIn(contentsOf(ahead, still, land)), ...living.pictures(ahead), ...wonders.asleep(ahead)];
    },
    draw(view, moment) {
      if (device.lost) return false;
      if (look?.view !== view) look = lookAt(view, size);
      const frame: Frame = { ...moment, look };
      const { now, clock } = moment;
      const lies = wonders.lands(moment);
      ({ land } = lies);
      const contents = contentsIn[land](look);
      const { tiles, windows, fronts }: Shows = lies.changes === undefined ? contents : eitherIn(look);
      const { changes = 1 } = lies;
      // A prepared picture is asked for once; after that it stays only as long as others do.
      if (prepared.length) prepared = prepared.filter((picture) => !pictures.answered(picture));
      const wanderer = wandererIn(frame);
      const sand = !still && !moment.passing && overlap(look.ground, RIDGE) ? visibleSand(look.scale) : 0;
      if (sand) device.ready('dunes');
      const sky = sand && moment.dunes ? tileAt(land, FINEST_LEVEL, ...GALAXY) : undefined;
      wanted.length = 0;
      wanted.push(...wonders.needs(frame), ...ALWAYS, ...tiles);
      market.ask(frame, wanted);
      if (sky) wanted.push(sky);
      const procession = wedding?.ask(frame);
      if (procession) wanted.push(procession);
      const mountain = peak?.ask(frame);
      if (mountain) wanted.push(mountain);
      // What moves in a view that a flight only passes would be gone before it has come in.
      if (!moment.passing) wanted.push(...wonders.asleep(look), ...windows, ...fronts, ...contents.sheets, ...living.pictures(look));
      if (wanderer) wanted.push(wanderer.picture);
      if (prepared.length) wanted.push(...prepared);
      pictures.want(wanted, now);
      const steps = shows ? Math.max(1, Math.round(moment.seconds * STEPS_A_SECOND)) : Infinity;
      let free = pictures.take(size, moment, steps, shows ? performance.now() + TAKING : Infinity);
      const until = performance.now() + (shows ? 0 : WAITING);
      while (free) free = !preparations.next().done && performance.now() < until;
      if (!device.ready('tile', 'window', 'outline', 'bareGround', 'bareMaps', 'bareFronts', 'haze', 'scene', 'inset', 'beacon', 'mark', 'name', 'veil')) return false;

      const motion = layMaps(frame, windows, changes);
      const laid = layCutouts(frame, contents.sheets, motion.maps);
      const walking = peak?.lay(frame);
      if (walking) laid.push(walking);
      const within = laid.flatMap((sheet) => sheet.within);
      const { width, height, ratio, scale, level, detail, patternLevel } = look;
      const seen = { ...surroundings, regions: pictures.show(EFFECTS_PICTURE, now)?.texture ?? blank, sea: pictures.show(SEA_PICTURE, now)?.texture ?? blank };
      const pace = shares.moving < shares.resting && moment.moving ? 'moving' : 'resting';
      const grain = [width, height].map((side) => side / sideOf(side, shares[pace]));
      record[pace]({ camera: [view.east, view.north, 1 / scale], level, pixels: [width, height], grain, time: clock, ratio, scale, alive: still ? 0 : 1, dusk: wonders.dusk(frame), hushed: hushing(Number(moment.unnamed), now, HUSHES), detail, patternLevel }, [seenOf(moment.stage.width * ratio, width), seenOf(moment.stage.height * ratio, height)], within, (pass) => {
        pass('ground', { rests: (draw) => {
          paintTiles(draw, frame, contents.tiles);
          wonders.ground(draw, frame);
        }, moves: (draw) => { cutouts.paint(draw, laid, frame); } });
        pass('maps', { rests: (draw) => { paintMaps(draw, motion); }, moves: (draw) => { cutouts.hold(draw, laid); } });
        // Where two outlines meet the plainer one counts.
        pass('fronts', { rests: (draw) => { paintOutlines(draw, now, fronts, changes); }, moves: (draw) => { cutouts.stand(draw, laid); } });
        pass('mist', { moves: (draw) => { draw({ pipeline: 'haze', mesh: whole, numbers: {}, textures: seen }); } });
        pass('canvas', { moves: (draw) => {
          const strikes = still ? [] : strikesAt(clock);
          if (!still) wonders.tenth.lightning(frame, strikes);
          const sweep = sweptAt(frame.awake.monk);
          const throughClouds = still ? 0 : rushing(frame);
          draw({ pipeline: 'scene', mesh: whole, numbers: { ...litBy(frame.look), ...flashesIn(frame.look, strikes), ...wonders.moves(frame), sweep, rush: throughClouds }, textures: seen });
          // What shines by itself does so in the light as well, and is not made to shine brighter.
          spotlight.paint(draw, frame);
          living.paint(draw, frame, strikes);
          if (sky && moment.dunes) {
            const stars = pictures.show(sky, now);
            const { west, north, units } = sky;
            if (stars) draw({
              pipeline: 'dunes', mesh: quad, textures: { ...surroundings, picture: stars.texture },
              numbers: { area: areaOf(frame.look, RIDGE), amount: sand, banks: moment.dunes, sky: [(GALAXY[0] - west) / units, (north - GALAXY[1]) / units, 1 / units] },
            });
          }
          practice?.(draw, frame, laid);
          woodcutter?.(draw, frame);
          caravan?.paint(draw, frame);
          isle?.(draw, frame, laid);
          peaches?.(draw, frame);
          market.paint(draw, frame);
          wedding?.paint(draw, frame);
          cranes?.paint(draw, frame);
          fishing?.paint(draw, frame);
          skiff?.paint(draw, frame);
          tails?.(draw, frame);
          ferry?.paint(draw, frame);
          wonders.paint(draw, frame, throughClouds);
          if (wanderer) paintWanderer(draw, frame, wanderer);
          living.weather(draw, frame, wonders.headwind, sweep);
          paintBeacons(draw, frame);
        } });
        pass('signs', { moves: (draw) => {
          signs.paint(draw, frame);
          wonders.over(draw, frame);
          paintVeil(draw, frame);
        } });
      });
      shows ||= pictures.answered(contents.tiles[0]);
      return shows;
    },
  };
}
