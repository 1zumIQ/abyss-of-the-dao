import { VEIN_PICTURES } from '../art/index';
import { VEIN_TIME, veinHintAt } from '../life/veins';
import { smooth } from '../math';
import type { Contents, veinsIn } from './contents';
import type { Mesh, Texture } from './device';
import { createEased, EASE } from './eased';
import type { Frame } from './look';
import { paintOpacity, type Pictures } from './pictures';
import type { Draw, DrawCall } from './recorder';

type Surroundings = Omit<DrawCall<'veins'>['textures'], 'picture' | 'home'>;

/** The west and east passes stay in place as the full light map loads behind them. */
export function createVeins(mesh: Mesh, surroundings: Surroundings, blank: Texture, { show }: Pick<Pictures, 'show'>) {
  const attention = createEased();
  return (draw: Draw, { now, clock, pointed, awake: { veins: since = -1 } }: Frame, passes: Contents['veinPasses'], pulse: ReturnType<typeof veinsIn>) => {
    const gaze = attention(Number(pointed === 'veins' && since < 0), now, [850, EASE.soft]);
    if (pulse) {
      const { area, wanted: [light, rock] } = pulse;
      const map = show(light, now);
      const stone = show(rock, now);
      // The lamps belong to the original painting. Only the seams and rock faces wait for their sheets.
      const opacity = map ? paintOpacity(now - map.since) : 0;
      const arrival = stone ? opacity * paintOpacity(now - stone.since) : 0;
      draw({
        pipeline: 'veins', mesh, textures: { ...surroundings, picture: map?.texture ?? blank, home: stone?.texture ?? blank },
        numbers: { area, row: 0, since, gaze: 0, hint: 0, opacity, arrival },
      });
    }
    if (!passes.length) return;
    const fade = 1 - smooth(since / VEIN_TIME.dusk);
    if (!fade) return;
    const map = show(VEIN_PICTURES.hint, now);
    if (!map) return;
    const opacity = paintOpacity(now - map.since) * fade;
    for (const { row, area } of passes) {
      const hint = veinHintAt(clock, row);
      if (!gaze && !hint) continue;
      draw({
        pipeline: 'veins', mesh, textures: { ...surroundings, picture: map.texture, home: blank },
        numbers: { area, row, since: -1, gaze, hint, opacity, arrival: 0 },
      });
    }
  };
}
