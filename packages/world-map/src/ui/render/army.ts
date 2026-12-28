import type { Point } from '@daoyuan/world-map/atlas';
import { BARED, FALLS_ON, FIRST_BANNER, GAP, GLIMPSED, LEDGES, SWEPT } from '../art/army';
import { SPEARS } from '../art/army-spears';
import { overlap } from '../art/ground';
import { tilesOver } from '../art/index';
import { changedBy, landOf, onceForAll } from '../art/lands';
import { ARMY_PICTURES } from '../art/pictures';
import { levelOf } from '../art/scroll';
import { CALM, driftAt, FALL, fallAt, FARTHEST, goesByLeft, liesAt, LIGHT, NEAREST } from '../life/army';
import { chance, mix } from '../math';
import { finestIn, fitted } from './contents';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { finely } from './films';
import { areaOf, latest, type Frame, type Look } from './look';
import { QUAD } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';
import type { Draw } from './recorder';

/** Milliseconds in which the ice clears under the pointer, in which snow covers it again, and in which it does that once the ground groans. */
const [CLEARS_MS, COVERED_MS, SHUT_MS] = [2600, 1500, 700];
/** Milliseconds in which the wind lets go of the wall near the pointer, and comes back. */
const [LETS_GO_MS, COMES_BACK_MS] = [1500, 2200];
/** How far around it does, in 亿里: around the first banner, and around the pointer itself once all of the host can be seen. */
const ROOM = 118;
/** How a gust takes the snow away from there, or brings it back: how much of it flies then and how hard it blows, both from 0 to 1, the milliseconds in which it rises, the seconds until it falls, and the milliseconds of that. */
const GUST = { amount: 0.86, gust: 0.8, rises: 500, lasts: 1.2, falls: 1600 } as const;
/** Milliseconds in which the wind of a scene takes over from that, and in the end gives way to it. */
const TAKES_OVER_MS = 800;
/** So many flakes fly at once. */
const FLAKES = 2000;
/** Milliseconds in which light gathers in the ice under the pointer, in which it goes out again, and by which it is behind the pointer as that moves. */
const [GATHERS_MS, GOES_OUT_MS, BEHIND_MS] = [450, 700, 110];
/** How far from its edge the wall takes as much light as in its middle, in 亿里. */
const BRINK = 12;
/** So many grains lie on each 亿里 of a ledge. */
const CRUMBLY = 45;

/** A spot, in shares of the ground over which the wind blows, and how far around it that lets go of the wall. */
const partedAt = ([east, north]: Point, far: number) => [(east - SWEPT[0]) / (SWEPT[2] - SWEPT[0]), (SWEPT[3] - north) / (SWEPT[3] - SWEPT[1]), far, 0] as const;

/** The wall in the gap as one strip: a rim along the line around it, and then all that this holds. */
function wallIn({ line, bounds: [west, south, east, north] }: typeof GAP): Float32Array {
  const middle: Point = [(west + east) / 2, (south + north) / 2];
  const around = [...line, line[0]].map(([x, y]) => {
    const inwards = BRINK / Math.hypot(middle[0] - x, middle[1] - y);
    return { edge: [x, y, 0], within: [mix(x, middle[0], inwards), mix(y, middle[1], inwards), 1] };
  });
  return Float32Array.from([...around.flatMap(({ edge, within }) => [...edge, ...within]), ...around.flatMap(({ within }) => [...within, ...middle, 1])]);
}
/** Blade by blade of the host: where its tip is, how long it is, in 亿里, and how clearly it shows through the ice, from 0 to 1. */
function bladesOf({ west, south, steps, clear, packed }: typeof SPEARS): Float32Array {
  const numbers = new Uint16Array(Uint8Array.from(atob(packed), (byte) => byte.charCodeAt(0)).buffer);
  return Float32Array.from(numbers, (value, index) => [west + value / steps, south + value / steps, value / steps, value / clear][index % 4]);
}
/** Grain by grain of the snow on the ledges: where the middle of its ledge is, how far beside that it lies, most of them near it, and a chance number. */
const crumbsOn = (ledges: typeof LEDGES) => Float32Array.from(ledges.flatMap(([east, north, wide], ledge) => Array.from({ length: wide * CRUMBLY }, (_, index) => {
  const [aside, again, luck] = [1, 2, 3].map((key) => chance(ledge, index, key));
  return [east, north - 1, (aside + again - 1) * wide * 1.1, luck];
})).flat());

/** The host in the glacier: the snow on the ice, what one sees through that under the pointer, the outer ice as it falls, and the light that answers a touch once that is gone. */
export function createArmy({ mesh, quad, rectangle, surroundings: { grainMap, scene }, show, films }: Palette): Drawing {
  const each = (data: Float32Array) => mesh({ row: 'corner', data: QUAD }, { row: 'seed', data });
  const flakes = each(Float32Array.from({ length: FLAKES * 4 }, (_, index) => chance(index, 61)));
  const [wall, blades, ledges, crumbs] = [mesh({ row: 'brink', data: wallIn(GAP) }), each(bladesOf(SPEARS)), each(Float32Array.from(LEDGES.flat())), each(crumbsOn(LEDGES))];
  const [ice, wind, blowing, scenes, gathering] = [createEased(), createEased(), createEased(), createEased(), createEased()];
  let [noticed, stirred] = [false, -Infinity];
  /** Where light has gathered under the pointer, and when that was last moved. */
  let [held, movedAt]: [Point, number] = [FIRST_BANNER, 0];

  /** How many pixels an 亿里 has once the camera shows a piece of the ground. */
  const scaleOver = (look: Look, [west, south, east, north]: typeof NEAREST) => Math.min(look.width / (east - west), look.height / (north - south));
  /** The tiles that show before the banner. They have to be there before the snow clears. */
  const behindSnow = onceForAll((changed) => latest((look: Look) => tilesOver(finestIn({ level: levelOf(scaleOver(look, NEAREST)) }), NEAREST, changed)));
  const glimpse = latest((look: Look) => (overlap(look.ground, GLIMPSED) ? [fitted(ARMY_PICTURES.glimpse, look.scale, 2)] : []));
  const bared = latest((look: Look) => fitted(ARMY_PICTURES.bared, scaleOver(look, FARTHEST), 1));

  const seen = latest(({ awake: { army: since }, pressed: { army: touched = FIRST_BANNER }, changed, pointed }: Frame) => {
    const [land, near] = [landOf(changed, 'army'), pointed === 'army'];
    return { since, touched, land, near, /** Whether it answers the pointer. A press comes first, and once the host lies bare the pointer is answered again as soon as the light of that has gone by. */ answers: near && (since === undefined || (land === 'changed' && since > LIGHT.gathers)) };
  });

  /** What the wind does. Over the untouched ice it blows once as somebody comes near and once more as they leave, and lets go of the first banner in the meantime. Later it only makes room around the pointer. A scene has a wind of its own. None of that begins or ends at once, for a reader may press in the middle of a gust. */
  function driftIn(frame: Frame) {
    const { now, clock } = frame;
    const { since, touched, land, near, answers } = seen(frame);
    const waits = since === undefined;
    if (waits && near !== noticed) [noticed, stirred] = [near, clock];
    const rises = waits && land === 'untouched' && clock - stirred < GUST.lasts;
    const blows = blowing(Number(rises), now, rises ? [GUST.rises, EASE.soft] : [GUST.falls, EASE.leaving]);
    const room = ROOM * wind(Number(answers), now, answers ? [LETS_GO_MS, EASE.soft] : [COMES_BACK_MS, EASE.leaving]);
    const [own, share] = [driftAt(since, land), scenes(Number(!waits), now, [TAKES_OVER_MS, EASE.soft])];
    return {
      amount: mix(mix(CALM.amount, GUST.amount, blows), own.amount, share), gust: mix(GUST.gust * blows, own.gust, share),
      parted: [...partedAt(land === 'untouched' ? FIRST_BANNER : held, room), ...partedAt(touched, own.parted)],
    };
  }

  /** The light in the bared wall. It gathers under the pointer and goes along with that, also from nothing under one that was there before the ice had fallen, so that is followed all the time. A touch lets go of it: it runs through all of the ice, and shakes loose what snow lies on the edge above. */
  function paintLight(draw: Draw, frame: Frame) {
    const { now, pointer } = frame;
    const { since, touched, land, answers } = seen(frame);
    const gathers = answers && land === 'changed';
    const gathered = gathering(Number(gathers), now, gathers ? [GATHERS_MS, EASE.soft] : [GOES_OUT_MS, EASE.leaving]);
    // One that comes from outside has it at once.
    const follows = gathered === 0 ? 1 : 1 - Math.exp((movedAt - now) / BEHIND_MS);
    if (pointer) held = [mix(held[0], pointer[0], follows), mix(held[1], pointer[1], follows)];
    movedAt = now;
    if (land === 'untouched' || (since === undefined && gathered === 0)) return;
    const numbers = { touched, since: since ?? -1, held: [...held, gathered] };
    draw({ pipeline: 'gleam', mesh: wall, textures: { scene, grainMap }, numbers });
    draw({ pipeline: 'glints', mesh: blades, textures: {}, numbers });
    if (since === undefined) return;
    draw({ pipeline: 'trickle', mesh: ledges, textures: { grainMap }, numbers });
    draw({ pipeline: 'crumbs', mesh: crumbs, textures: {}, numbers });
  }

  return {
    draws: ['renewed', 'body', 'clearing', 'drift', 'flakes', 'gleam', 'glints', 'trickle', 'crumbs'],
    filmed: true,
    asleep: (look, changed) => (landOf(changed, 'army') === 'untouched' ? glimpse(look) : []),
    needs(frame, stays) {
      const { look, changed } = frame;
      const { since, land } = seen(frame);
      if (land === 'changed' || (since === undefined && !stays)) return undefined;
      const tiles = behindSnow(changedBy([...changed, 'army']))(look);
      const playing = since === undefined ? { film: 'army-fall', at: -1 } as const : fallAt(since);
      return {
        pictures: since !== undefined && since > FALL.hidden ? tiles : [bared(look), ARMY_PICTURES.times, ...tiles],
        ...(playing && { films: [{ ...playing, width: finely(playing.film, scaleOver(look, FARTHEST), look.ratio) }] }),
        waits: since === 0,
      };
    },
    lies(frame) {
      const { since, land } = seen(frame);
      return since === undefined || land === 'changed' ? undefined : { land: liesAt(since), share: goesByLeft(since) };
    },
    /** What the ice has laid bare, until snow hides all of it. */
    ground(draw, frame) {
      const { since, land } = seen(frame);
      if (since === undefined || land === 'changed' || liesAt(since) === 'changed') return;
      const [picture, times] = [show(bared(frame.look), frame.now), show(ARMY_PICTURES.times, frame.now)];
      if (picture && times) draw({ pipeline: 'renewed', mesh: rectangle, textures: { picture: picture.texture, home: times.texture }, numbers: { area: areaOf(frame.look, BARED), by: [1, 0, 0], since: since / FALL.hidden, opacity: 1 } });
    },
    paint(draw, frame) {
      const { look, now } = frame;
      if (!overlap(look.ground, FALLS_ON)) return;
      const { since, land, near } = seen(frame);
      const opens = land === 'changed' ? 0 : ice(Number(near && since === undefined), now, since === undefined ? near ? [CLEARS_MS, EASE.soft] : [COVERED_MS, EASE.leaving] : [SHUT_MS, EASE.leaving]);
      const [picture] = glimpse(look);
      const behind = opens > 0 && picture ? show(picture, now) : undefined;
      if (behind) draw({ pipeline: 'clearing', mesh: quad, textures: { picture: behind.texture, grainMap, scene }, numbers: { area: areaOf(look, GLIMPSED), opens: opens * paintOpacity(now - behind.since) } });

      paintLight(draw, frame);

      const { amount, gust, parted } = driftIn(frame);
      if (amount > 0.01) {
        const numbers = { area: areaOf(look, SWEPT), amount, gust, parted };
        draw({ pipeline: 'drift', mesh: quad, textures: { grainMap }, numbers });
        draw({ pipeline: 'flakes', mesh: flakes, textures: { grainMap }, numbers });
      }

      const playing = since === undefined || land === 'changed' ? undefined : fallAt(since);
      const film = playing && playing.at >= 0 ? films.show(playing) : undefined;
      if (film) draw({ pipeline: 'body', mesh: quad, textures: { picture: film.picture, grainMap }, numbers: { area: areaOf(look, FALLS_ON), opacity: 1 } });
    },
  };
}
