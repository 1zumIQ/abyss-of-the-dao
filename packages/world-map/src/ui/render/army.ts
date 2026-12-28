import { BARED, FALLS_ON, FIRST_BANNER, GLIMPSED, SWEPT } from '../art/army';
import { overlap } from '../art/ground';
import { tilesOver } from '../art/index';
import { changedBy, landOf, onceForAll } from '../art/lands';
import { ARMY_PICTURES } from '../art/pictures';
import { levelOf } from '../art/scroll';
import { CALM, driftAt, FALL, fallAt, FARTHEST, goesByLeft, liesAt, NEAREST, type Drift } from '../life/army';
import { chance, mix } from '../math';
import { finestIn, fitted } from './contents';
import { createEased, EASE } from './eased';
import { finely } from './films';
import { areaOf, latest, type Look } from './look';
import { QUAD } from './meshes';
import type { Palette, WonderFrame, WonderPainter } from './painter';
import { paintOpacity } from './pictures';

/** Milliseconds in which the ice clears under the pointer, in which snow covers it again, and in which it does that once the ground groans. */
const [CLEARS_MS, COVERED_MS, SHUT_MS] = [2600, 1500, 700];
/** Milliseconds in which the wind lets go of the wall around the pointer, and comes back. */
const [LETS_GO_MS, COMES_BACK_MS] = [1500, 2200];
/** How far around the first banner it does, in 亿里. */
const ROOM = 118;
/** How a gust takes the snow away from there, or brings it back: how much of it flies then and how hard it blows, both from 0 to 1, the milliseconds in which it rises, the seconds until it falls, and the milliseconds of that. */
const GUST = { amount: 0.86, gust: 0.8, rises: 500, lasts: 1.2, falls: 1600 } as const;
/** Milliseconds in which the wind of a scene takes over from that, and in the end gives way to it. */
const TAKES_OVER_MS = 800;
/** So many flakes fly at once. */
const FLAKES = 2000;
/** From where the wind lets go of the wall, in shares of the ground over which it blows. */
const FROM = [(FIRST_BANNER[0] - SWEPT[0]) / (SWEPT[2] - SWEPT[0]), (SWEPT[3] - FIRST_BANNER[1]) / (SWEPT[3] - SWEPT[1])] as const;

/** The host in the glacier: the snow on the ice, what one sees through that under the pointer, and the outer ice as it falls. */
export function createArmy({ mesh, quad, rectangle, surroundings: { grainMap, scene }, show, films }: Palette): WonderPainter {
  const flakes = mesh({ row: 'corner', data: QUAD }, { row: 'seed', data: Float32Array.from({ length: FLAKES * 4 }, (_, index) => chance(index, 61)) });
  const [ice, wind, blowing, scenes] = [createEased(), createEased(), createEased(), createEased()];
  let [noticed, stirred] = [false, -Infinity];

  /** How many pixels an 亿里 has once the camera shows a piece of the ground. */
  const scaleOver = (look: Look, [west, south, east, north]: typeof NEAREST) => Math.min(look.width / (east - west), look.height / (north - south));
  /** The tiles that show before the banner. They have to be there before the snow clears. */
  const behindSnow = onceForAll((changed) => latest((look: Look) => tilesOver(finestIn({ level: levelOf(scaleOver(look, NEAREST)) }), NEAREST, changed)));
  const glimpse = latest((look: Look) => (overlap(look.ground, GLIMPSED) ? [fitted(ARMY_PICTURES.glimpse, look.scale, 2)] : []));
  const bared = latest((look: Look) => fitted(ARMY_PICTURES.bared, scaleOver(look, FARTHEST), 1));

  function seen({ awake: { army: since }, changed, pointed }: WonderFrame) {
    return { since, land: landOf(changed, 'army'), near: pointed === 'army' };
  }

  /** What the wind does: it blows once as somebody comes near and once more as they leave, and lets go of the wall in the meantime. A scene has a wind of its own. None of that begins or ends at once, for a reader may press in the middle of a gust. */
  function driftIn(frame: WonderFrame): Drift {
    const { now, clock } = frame;
    const { since, land, near } = seen(frame);
    const waits = since === undefined;
    if (waits && near !== noticed) [noticed, stirred] = [near, clock];
    const [rises, parts] = [waits && clock - stirred < GUST.lasts, waits && near];
    const blows = blowing(Number(rises), now, rises ? [GUST.rises, EASE.soft] : [GUST.falls, EASE.leaving]);
    const parted = ROOM * wind(Number(parts), now, parts ? [LETS_GO_MS, EASE.soft] : [COMES_BACK_MS, EASE.leaving]);
    const [own, share] = [driftAt(since, land), scenes(Number(!waits), now, [TAKES_OVER_MS, EASE.soft])];
    return { amount: mix(mix(CALM.amount, GUST.amount, blows), own.amount, share), gust: mix(GUST.gust * blows, own.gust, share), parted: mix(parted, own.parted, share) };
  }

  return {
    draws: ['renewed', 'body', 'clearing', 'drift', 'flakes'],
    filmed: true,
    asleep: (look, changed) => (landOf(changed, 'army') === 'untouched' ? glimpse(look) : []),
    needs(frame, stays) {
      const { look, changed } = frame;
      const { since, land } = seen(frame);
      if (since === undefined && !stays) return undefined;
      const tiles = behindSnow(changedBy([...changed, 'army']))(look);
      if (land === 'changed') return { pictures: tiles };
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

      const { amount, gust, parted } = driftIn(frame);
      if (amount > 0.01) {
        const numbers = { area: areaOf(look, SWEPT), amount, gust, parted, from_: FROM };
        draw({ pipeline: 'drift', mesh: quad, textures: { grainMap }, numbers });
        draw({ pipeline: 'flakes', mesh: flakes, textures: { grainMap }, numbers });
      }

      const playing = since === undefined || land === 'changed' ? undefined : fallAt(since);
      const film = playing && playing.at >= 0 ? films.show(playing) : undefined;
      if (film) draw({ pipeline: 'body', mesh: quad, textures: { picture: film.picture, grainMap }, numbers: { area: areaOf(look, FALLS_ON), opacity: 1 } });
    },
  };
}
