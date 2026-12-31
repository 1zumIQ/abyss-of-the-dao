import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { WANDERER } from '@daoyuan/world-map/atlas';
import type { EncounterId } from '../art/encounters';
import { around, holds } from '../art/ground';
import { EFFECTS_PICTURE, SEA_PICTURE, unhidden, WANDERER_PICTURE, type Picture } from '../art/index';
import { changedBy, onceForAll, type Changed } from '../art/lands';
import { TILE_OVERLAP, TILE_PIXELS } from '../art/scroll';
import { WANDERER_SIZE, wandererAt, wandererWidth } from '../art/sites';
import { LAYERS } from '../life/atmosphere';
import type { Pace } from '../life/course';
import { sweptAt } from '../life/monk';
import { strikesAt } from '../life/storm';
import { smooth } from '../math';
import type { Lettering } from '../stage/contract';
import { contentsOf, eitherOf, FADE_FROM, MOVING_FROM, picturesIn, widthFor, type Contents } from './contents';
import { MOST_COVERS, WINDOW_EDGE } from './contract';
import { createCutouts } from './cutouts';
import { atOnce, sideOf, type Device, type Shares } from './device';
import { mountEncounters, type LandShares } from './drawings';
import { createEased, EASE } from './eased';
import type { Encounters } from './encounters';
import { createLivingLayers } from './living-layers';
import { latest, lookAt, rectangleOf, touches, type Frame, type Look, type Moment, type Size, type View } from './look';
import { QUAD, WHOLE } from './meshes';
import { noise } from './noise';
import { createPictures, paintOpacity } from './pictures';
import type { Pipeline } from './pipelines';
import { createRecorder, type Area, type Draw } from './recorder';
import { beaconsIn, boatsIn, flashesIn, placesIn } from './scene-lights';
import { createSigns } from './signs';
import { createSpotlight } from './spotlight';

/** The pictures every view needs. */
const ALWAYS: readonly Picture[] = [EFFECTS_PICTURE, SEA_PICTURE];
/** What the map itself is painted with. Until all of it is there nothing shows. */
const PAINTED_WITH = ['tile', 'window', 'outline', 'bareGround', 'bareMaps', 'bareFronts', 'haze', 'scene', 'inset', 'beacon', 'mark', 'name', 'veil'] as const satisfies readonly Pipeline[];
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
/** A square of the canvas that is painted anew for the sake of something that nobody sees: where nothing moves the painting stays as it is, and nothing at all is drawn on it. */
const CORNER: Area = [0, 0, 1, 1];
/** The way in which names and marks step aside in the dark, and come back. */
const HUSHES = [450, EASE.soft] as const;

/** What a frame may show. While a wonder is up that changes its land, that is what either has. */
type Shows = ReturnType<typeof eitherOf>;

/** Pixels beyond the part of the canvas that shows which are painted as well: what lies there shines into it. */
const AROUND = 96;
/** The share of a side of the canvas that has to be painted for so many pixels of it to show. */
const seenOf = (shown: number, side: number) => Math.min(1, (shown + (shown < side ? AROUND : 0)) / side);

export type Painting = Readonly<{
  /** Whether a picture has yet to reach the graphics card. */
  pending: boolean;
  pictures: ReturnType<typeof createPictures>['describe'];
  /** Takes a new canvas, and how many of its pixels the painting on it is worked out with while it rests and while it moves. */
  resize(size: Size, shares: Shares): void;
  /** Gives back all that no reader would miss while the page is out of sight. It has to be sized again before it goes on. */
  doze(): void;
  /** Loads what a view will need before the camera arrives there, on a canvas that may have another size by then. */
  prepare(view: View, on: Size): void;
  /** Gives up on that, for the reader has taken the camera elsewhere. */
  abandon(): void;
  /** Takes the names as the page has drawn them. */
  letter(lettering: Lettering): void;
  /** Whether a wonder can wake here. */
  able(id: EncounterId): boolean;
  /** What a hand can do to the encounters, and what of them lies under it. */
  hands: Pick<ReturnType<typeof mountEncounters>, 'under' | 'approach' | 'brush' | 'lift' | 'drag'>;
  /** Whether time goes on for one that is awake, by what the last frame took. */
  pace(id: EncounterId): Pace;
  /** Paints one frame. Reports whether there is anything to show yet. */
  draw(view: View, moment: Moment): boolean;
}>;

/**
 * The painting on a device: the tiles and what was cut out of them, the maps of what may move in them, the mist,
 * the scene that brings all of it to life, and what lives over it. For a reader who wants it `still` nothing moves by itself.
 */
export function createPainting(device: Device, life: Lifetime, still: boolean, cast: Encounters, discover: (id: EncounterId) => void): Painting {
  const quad = device.mesh({ row: 'corner', data: QUAD });
  const rectangle = device.mesh({ row: 'corner', data: QUAD }, { row: 'area' });
  // A second set of frame buffers is only needed if this device switches resolution during motion.
  let recorders: Partial<Record<keyof Shares, ReturnType<typeof createRecorder>>> = {};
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
  const living = createLivingLayers(device, surroundings, LAYERS, still);
  const encounters = mountEncounters(cast, { device, quad, rectangle, surroundings, blank, show: pictures.show, cutouts, still }, life, pictures, discover);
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
  const contentsOn = onceForAll((changed) => latest((seen: Look) => contentsOf(seen, still, changed)));
  const eitherOn = onceForAll((before) => onceForAll((after) => latest((seen: Look) => eitherOf(contentsOn(before)(seen), contentsOn(after)(seen)))));
  /** The wonders whose land has changed on the tiles that show. */
  let changed: Changed = changedBy([]);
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
  function layMaps({ look: seen, now }: Frame, windows: Shows['windows'], parts: LandShares) {
    const covers: number[] = [];
    const maps = windows.flatMap((window) => {
      const shown = pictures.show(window, now);
      if (!shown) return [];
      const { at, area, of } = window;
      const opacity = cameIn(now - shown.since);
      const visible = opacity * smooth((at[2] * 2 * seen.view.scale - MOVING_FROM) / 110) * (of ? parts[of] ?? 1 : 1);
      if (visible === 1) {
        const [west, north, width] = area;
        covers.push(west + width * WINDOW_EDGE, north - width * (1 - WINDOW_EDGE), west + width * (1 - WINDOW_EDGE), north - width * WINDOW_EDGE);
      }
      return [{ bounds: around(at), texture: shown.texture, opacity, area, visible, next: covers.length, ofLand: !of || changed.has(of) }];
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

  function paintOutlines(draw: Draw, now: number, windows: Shows['fronts'], parts: LandShares) {
    for (const window of windows) {
      const shown = pictures.show(window, now);
      if (shown) draw({ pipeline: 'outline', mesh: rectangle, numbers: { area: window.area, opacity: cameIn(now - shown.since) * (window.of ? parts[window.of] ?? 1 : 1) }, textures: { picture: shown.texture } });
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
    pictures: pictures.describe,
    get pending() { return pictures.pending; },
    resize(next, by) {
      [size, shares] = [next, by];
      look = undefined;
      device.resize(next.width, next.height, by);
      recorders = {};
    },
    doze() {
      pictures.keepShown();
      device.strip();
    },
    letter: signs.letter,
    // Nobody comes near one on a map that is never painted.
    able: (id) => !device.missing(...PAINTED_WITH) && encounters.able(id),
    hands: encounters,
    pace: encounters.pace,
    prepare(view, on) {
      const ahead = lookAt(view, on);
      prepared = [...picturesIn(contentsOf(ahead, still, changed)), ...encounters.asleepAt(ahead, changed)];
    },
    abandon() { prepared = []; },
    draw(view, moment) {
      if (device.lost) return false;
      if (look?.view !== view) look = lookAt(view, size);
      const frame: Frame = { ...moment, look };
      const { now, clock } = moment;
      const lies = encounters.lands(frame);
      ({ changed } = lies);
      const contents = contentsOn(changed)(look);
      const { tiles, windows, fronts }: Shows = lies.up ? eitherOn(lies.up.before)(lies.up.after)(look) : contents;
      const parts: LandShares = lies.up?.shares ?? {};
      // A prepared picture is asked for once; after that it stays only as long as others do.
      if (prepared.length) prepared = prepared.filter((picture) => pictures.pace(picture) === 'waits');
      const wanderer = wandererIn(frame);
      wanted.length = 0;
      wanted.push(...ALWAYS, ...tiles);
      encounters.needs(frame, wanted);
      // What moves in a view that a flight only passes would be gone before it has come in.
      if (!moment.flying) wanted.push(...encounters.asleep(look, changed), ...windows, ...fronts, ...contents.sheets);
      if (wanderer) wanted.push(wanderer.picture);
      if (prepared.length) wanted.push(...prepared);
      pictures.want(wanted, now);
      const steps = shows ? Math.max(1, Math.round(moment.seconds * STEPS_A_SECOND)) : Infinity;
      let free = pictures.take(size, moment, steps, shows ? performance.now() + TAKING : Infinity);
      const until = performance.now() + (shows ? 0 : WAITING);
      while (free) free = !preparations.next().done && performance.now() < until;
      if (!device.ready(...PAINTED_WITH)) return false;

      const { warmUp } = encounters;
      /** Whether all of the map lies hidden. It goes on loading, but only what hides it is painted. */
      const hidden = encounters.hides(frame);
      const motion = hidden ? undefined : layMaps(frame, windows, parts);
      const laid = motion ? [...layCutouts(frame, contents.sheets, motion.maps), ...encounters.lay(frame)] : [];
      const within = laid.flatMap((sheet) => sheet.within);
      if (warmUp.on === 'ground') within.push(CORNER);
      const { width, height, ratio, scale, level, detail, patternLevel } = look;
      const seen = { ...surroundings, regions: pictures.show(EFFECTS_PICTURE, now)?.texture ?? blank, sea: pictures.show(SEA_PICTURE, now)?.texture ?? blank, relief: encounters.relief ?? blank };
      const pace = shares.moving < shares.resting && moment.moving ? 'moving' : 'resting';
      const grain = [width, height].map((side) => side / sideOf(side, shares[pace]));
      const record = recorders[pace] ??= createRecorder(device, rectangle, pace);
      record({ camera: [view.east, view.north, 1 / scale], level, pixels: [width, height], grain, time: clock, ratio, scale, alive: still ? 0 : 1, dusk: encounters.dusk(frame), hushed: hushing(Number(moment.unnamed), now, HUSHES), detail, patternLevel }, { seen: [seenOf(moment.stage.width * ratio, width), seenOf(moment.stage.height * ratio, height)], watched: Object.keys(moment.awake).length > 0 }, within, (pass) => {
        if (motion) {
          pass('ground', { rests: (draw) => {
            paintTiles(draw, frame, contents.tiles);
            encounters.ground(draw, frame);
          }, moves: (draw) => {
            warmUp.paint('ground', draw, now);
            cutouts.paint(draw, laid, frame);
          } });
          pass('maps', { rests: (draw) => { paintMaps(draw, motion); }, moves: (draw) => { cutouts.hold(draw, laid); } });
          // Where two outlines meet the plainer one counts.
          pass('fronts', { rests: (draw) => { paintOutlines(draw, now, fronts, parts); }, moves: (draw) => { cutouts.stand(draw, laid); } });
          pass('mist', { moves: (draw) => { draw({ pipeline: 'haze', mesh: whole, numbers: {}, textures: seen }); } });
          pass('canvas', { moves: (draw) => {
            const strikes = still ? [] : strikesAt(clock);
            encounters.lightning(frame, strikes);
            const sweep = sweptAt(frame.awake.monk);
            const throughClouds = still ? 0 : rushing(frame);
            draw({ pipeline: 'scene', mesh: whole, numbers: { ...litBy(frame.look), ...flashesIn(frame.look, strikes), ...encounters.moves(frame), ...encounters.blast(frame), sweep, rush: throughClouds }, textures: seen });
            // What shines by itself does so in the light as well, and is not made to shine brighter.
            spotlight.paint(draw, frame);
            living.paint(draw, frame, strikes);
            warmUp.paint('canvas', draw, now);
            encounters.paint(draw, frame, laid, throughClouds);
            if (wanderer) paintWanderer(draw, frame, wanderer);
            encounters.weather(draw, frame, living.fall);
            living.weather(draw, frame, encounters.headwind, sweep);
            paintBeacons(draw, frame);
          } });
        }
        pass('signs', { moves: (draw) => {
          if (!hidden) signs.paint(draw, frame);
          warmUp.paint('signs', draw, now);
          encounters.over(draw, frame);
          paintVeil(draw, frame);
        } });
      });
      shows ||= pictures.pace(contents.tiles[0]) !== 'waits';
      return shows;
    },
  };
}
