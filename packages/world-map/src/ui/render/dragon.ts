import type { Extent } from '@daoyuan/world-map/atlas';
import { DRAGON } from '../art/dragon';
import { DRAGON_PICTURES } from '../art/pictures';
import { glimmerAt, lateAlong, WAKING } from '../life/dragon';
import { circle, presence } from '../life/living';
import { fitted } from './contents';
import type { Mesh } from './device';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf, latest, touches, type Look } from './look';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';
import { flamesOf } from './ribbons';

/** Milliseconds in which the fire in the eyes comes and goes, and in which its light on the bones does. */
const [FIRE_MS, GLOW_MS] = [[260, 1900], [1100, 3400]] as const;
/** A sheet that was halved more often could not be packed. */
const HALVES = 3;

/** The dragon of 南离火洲: a glimmer in its eyes, the fire that burns in them under the pointer, and that which runs through all of its bones. */
export function createDragon({ mesh, quad, surroundings, show }: Palette): Drawing {
  const { fire, glow, body, eye, spine, ridges } = DRAGON;
  const [west, south, east, north] = glow;
  const around = circle([[body[0], body[1]], [body[2], body[3]]]);
  const [burning, glowing] = [createEased(), createEased()];
  let flames: Mesh | undefined;
  let [caught, burnt] = [0, 0];
  /** How much of it shows, and its sheets as large as they show: for the glow while it sleeps, for its eyes under the pointer, and for all of its fire; nothing where it lies out of view or is too small. */
  const seenIn = latest((look: Look) => {
    const half = around.radius * look.scale;
    const amount = presence(2 * half);
    if (amount <= 0.004 || !touches(look, look.on(around.at), half)) return undefined;
    const sheet = (name: keyof typeof DRAGON_PICTURES) => fitted(DRAGON_PICTURES[name], look.scale, HALVES);
    return { amount, glow: [sheet('glow')], eyes: [sheet('eye')], fires: [sheet('eye'), sheet('embers'), sheet('flames')] };
  });

  return {
    draws: ['lit', 'blaze', 'embers', 'flames'],
    asleep: (look) => seenIn(look)?.glow ?? [],
    needs({ look, pointed, awake: { dragon: since } }, stays) {
      const seen = pointed === 'dragon' || since !== undefined ? seenIn(look) : undefined;
      if (!seen) return undefined;
      if (since === undefined && !stays) return { pictures: seen.eyes };
      flames ??= mesh({ row: 'flame', data: flamesOf(ridges, lateAlong(spine), eye) });
      return { pictures: seen.fires, waits: since !== undefined && since >= WAKING.runs[0] };
    },
    paint(draw, { look, now, clock, awake: { dragon: since }, pointed }) {
      const seen = seenIn(look);
      if (!seen) return;
      const wakes = pointed === 'dragon' || (since !== undefined && since < WAKING.dims);
      const [burns, glows] = ([[burning, FIRE_MS], [glowing, GLOW_MS]] as const).map(([eased, [comes, goes]]) => eased(Number(wakes), now, wakes ? [comes, EASE.out] : [goes, EASE.soft]));
      const lay = (name: keyof typeof DRAGON_PICTURES, bounds: Extent) => {
        const picture = show(DRAGON_PICTURES[name], now);
        return picture && { amount: seen.amount * paintOpacity(now - picture.since), area: areaOf(look, bounds), textures: { ...surroundings, picture: picture.texture } };
      };
      if (since !== undefined) {
        const [light, small] = [lay('embers', body), lay('flames', body)];
        if (light) draw({ pipeline: 'embers', mesh: quad, textures: light.textures, numbers: { amount: light.amount, area: light.area, since } });
        if (small && flames) draw({ pipeline: 'flames', mesh: flames, textures: small.textures, numbers: { amount: small.amount, origin: look.on(eye), since } });
      }
      const [light, crept] = [lay('glow', glow), Math.max(glows, glimmerAt(clock))];
      if (light && crept > 0.004) draw({ pipeline: 'lit', mesh: quad, textures: light.textures, numbers: { amount: light.amount * Math.min(1, crept * 1.4), area: light.area, eye: [(eye[0] - west) / (east - west), (north - eye[1]) / (north - south)], crept } });
      const blaze = burns > 0.004 && lay('eye', fire);
      // It catches once it can be seen, and one that has not died yet goes on where it is.
      if (burnt < 0.02 || !blaze) caught = clock;
      burnt = burns;
      if (blaze) draw({ pipeline: 'blaze', mesh: quad, textures: blaze.textures, numbers: { amount: blaze.amount, area: blaze.area, age: clock - caught, burns } });
    },
  };
}
