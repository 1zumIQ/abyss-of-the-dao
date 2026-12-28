import type { Extent } from '@daoyuan/world-map/atlas';
import { overlap } from '../art/ground';
import { VEIN_PICTURES } from '../art/pictures';
import { VEIN_PASSES, VEIN_RIDGES, VEINS } from '../art/veins';
import { type LitVeins, VEIN_TIME, VEINS_TO_WAKE, veinAt, veinHintAt } from '../life/veins';
import { smooth } from '../math';
import { MOVING_FROM } from './contents';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf, latest, type Look } from './look';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

// The camera crosses several zoom levels. Decode the two animation sheets once for the entire shot.
const LIGHT = [VEIN_PICTURES.light];
const RIDGES = [...LIGHT, VEIN_PICTURES.stone];

/** The same piece of a ridge in the full light map and, for the two passes, on the smaller sheet. */
function crop([west, south, east, north]: Extent, [left, bottom, right, top]: Extent, row = 0, rows = 1) {
  return [(west - left) / (right - left), (row + (top - north) / (top - bottom)) / rows,
    (east - west) / (right - left), (north - south) / (top - bottom) / rows];
}
const crests = VEIN_RIDGES.map(({ bounds, dx, dy, row }, index) => ({
  index, bounds, axis: [dx, -dy], full: crop(bounds, VEINS.body),
  pass: row === undefined ? undefined : crop(bounds, VEIN_PASSES[row], row, VEIN_PASSES.length),
}));

/** The nine dragon veins under 神都洛阳. Only the third distinct touch puts out the lamps. */
export function createVeins({ quad, surroundings, blank, show }: Palette, lights: () => LitVeins | undefined): Drawing {
  const attention = crests.map(() => createEased());
  const seenIn = latest((look: Look) => {
    const [west, , east] = VEINS.body;
    if ((east - west) * look.view.scale <= MOVING_FROM || !overlap(look.ground, VEINS.body)) return undefined;
    const visible = crests.flatMap((crest) => overlap(look.ground, crest.bounds) ? [{ ...crest, area: areaOf(look, crest.bounds) }] : []);
    return { area: areaOf(look, VEINS.body), visible };
  });

  return {
    draws: ['veins'],
    asleep: (look) => (seenIn(look)?.visible.some(({ pass }) => pass) ? [VEIN_PICTURES.hint] : []),
    needs({ look, awake: { veins: since } }, stays) {
      const veins = lights();
      const seen = seenIn(look);
      if (!seen) return undefined;
      if (since !== undefined) return since < VEIN_TIME.clear ? { pictures: RIDGES, waits: true } : undefined;
      // A passing pointer gets the small sheet alone. A touch need not wait for a hover.
      if (!seen.visible.length || (!veins && !stays)) return undefined;
      return { pictures: veins?.size === VEINS_TO_WAKE - 1 ? RIDGES : LIGHT };
    },
    paint(draw, { look, now, clock, pointed, pointer, awake: { veins: since = -1 } }) {
      const veins = lights();
      const seen = seenIn(look);
      if (!seen) return;
      if (since >= 0 && since < VEIN_TIME.clear) {
        const [map, stone] = RIDGES.map((picture) => show(picture, now));
        // The lamps belong to the original painting. Only the seams and rock faces fade in with their sheets.
        const opacity = map ? paintOpacity(now - map.since) : 0;
        const arrival = stone ? opacity * paintOpacity(now - stone.since) : 0;
        draw({
          pipeline: 'veins', mesh: quad, textures: { ...surroundings, picture: map?.texture ?? blank, home: stone?.texture ?? blank },
          numbers: { area: seen.area, crop: [0, 0, 1, 1], axis: [0, 0], age: -1, since, gaze: 0, hint: 0, opacity, arrival },
        });
      }
      const fade = 1 - smooth(since / VEIN_TIME.dusk);
      if (!fade || !seen.visible.length) return;
      const over = pointed === 'veins' && pointer && since < 0 ? veinAt(pointer) : -1;
      for (const { index, area, axis, pass, full } of seen.visible) {
        const struck = veins?.get(index);
        const gaze = attention[index](Number(over === index), now, [360, EASE.soft]);
        const hint = veinHintAt(clock, index, !!veins);
        if (!gaze && !hint && struck === undefined) continue;
        const small = pass && show(VEIN_PICTURES.hint, now);
        const map = small ?? show(VEIN_PICTURES.light, now);
        if (!map) continue;
        const age = struck === undefined ? -1 : clock - Math.max(struck, map.clock);
        const opacity = paintOpacity(now - map.since) * fade;
        draw({
          pipeline: 'veins', mesh: quad, textures: { ...surroundings, picture: map.texture, home: blank },
          numbers: { area, crop: small ? pass : full, axis, age, since: -1, gaze, hint, opacity, arrival: 0 },
        });
      }
    },
  };
}
