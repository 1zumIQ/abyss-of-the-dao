import { overlap } from '../art/ground';
import { VEIN_PICTURES } from '../art/pictures';
import { VEIN_PASSES, VEINS } from '../art/veins';
import { VEIN_TIME, veinHintAt } from '../life/veins';
import { smooth } from '../math';
import { MOVING_FROM } from './contents';
import { createEased, EASE } from './eased';
import { areaOf, latest, type Look } from './look';
import type { Palette, WonderPainter } from './painter';
import { paintOpacity } from './pictures';

// The camera crosses several zoom levels. Decode the two animation sheets once for the entire shot.
const RIDGES = [VEIN_PICTURES.light, VEIN_PICTURES.stone] as const;

/** The nine dragon veins under 神都洛阳. The west and east passes stay in place as the full light map loads behind them. */
export function createVeins({ quad, surroundings, blank, show }: Palette): WonderPainter {
  const attention = createEased();
  /** Where the light map lies, and the passes in view; nothing where the ridges are out of view or too small for anything to move in them. */
  const seenIn = latest((look: Look) => {
    const [west, , east] = VEINS.body;
    if ((east - west) * look.view.scale <= MOVING_FROM || !overlap(look.ground, VEINS.body)) return undefined;
    return { area: areaOf(look, VEINS.body), passes: VEIN_PASSES.flatMap((pass, row) => (overlap(look.ground, pass) ? [{ row, area: areaOf(look, pass) }] : [])) };
  });

  return {
    draws: ['veins'],
    asleep: (look) => (seenIn(look)?.passes.length ? [VEIN_PICTURES.hint] : []),
    // The lamps go out at once, and nothing may have them wait in the dark. The last stretch of the return flight needs only the original painting.
    needs: ({ look, awake: { veins: since } }, stays) => ((since === undefined ? stays : since < VEIN_TIME.clear) && seenIn(look) ? { pictures: RIDGES, waits: since !== undefined } : undefined),
    paint(draw, { look, now, clock, pointed, awake: { veins: since = -1 } }) {
      const gaze = attention(Number(pointed === 'veins' && since < 0), now, [850, EASE.soft]);
      const seen = seenIn(look);
      if (!seen) return;
      if (since >= 0 && since < VEIN_TIME.clear) {
        const [map, stone] = RIDGES.map((picture) => show(picture, now));
        // The lamps belong to the original painting. Only the seams and rock faces fade in with their sheets.
        const opacity = map ? paintOpacity(now - map.since) : 0;
        const arrival = stone ? opacity * paintOpacity(now - stone.since) : 0;
        draw({
          pipeline: 'veins', mesh: quad, textures: { ...surroundings, picture: map?.texture ?? blank, home: stone?.texture ?? blank },
          numbers: { area: seen.area, row: 0, since, gaze: 0, hint: 0, opacity, arrival },
        });
      }
      const fade = 1 - smooth(since / VEIN_TIME.dusk);
      const map = seen.passes.length && fade ? show(VEIN_PICTURES.hint, now) : undefined;
      if (!map) return;
      const opacity = paintOpacity(now - map.since) * fade;
      for (const { row, area } of seen.passes) {
        const hint = veinHintAt(clock, row);
        if (!gaze && !hint) continue;
        draw({
          pipeline: 'veins', mesh: quad, textures: { ...surroundings, picture: map.texture, home: blank },
          numbers: { area, row, since: -1, gaze, hint, opacity, arrival: 0 },
        });
      }
    },
  };
}
