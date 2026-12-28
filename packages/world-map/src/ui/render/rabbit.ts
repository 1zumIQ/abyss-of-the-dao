import { overlap, under } from '../art/ground';
import { RABBIT_PICTURE } from '../art/pictures';
import { RABBIT, RABBIT_SHEET, SPRIGS } from '../art/rabbit';
import { createPounding, type Teasing } from '../life/rabbit';
import { smooth } from '../math';
import { fitted } from './contents';
import type { Drawing } from './encounter';
import { latest, type Look } from './look';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

const { side, foot, scale, grid } = RABBIT_SHEET;
const GALLERY = under([...RABBIT.line, ...SPRIGS]);
const FROM = 1.9;

/** The ice flowers and the rabbit share a sheet. The last snow falls in front of both. */
export function createRabbit({ show, quad }: Palette, still: boolean, reaction: () => Teasing): Drawing {
  const pounding = createPounding();
  const visible = latest((look: Look) => look.view.scale > FROM && overlap(look.ground, GALLERY)
    ? [fitted(RABBIT_PICTURE, look.scale, 2)] : []);
  return {
    draws: ['poses'],
    asleep: visible,
    needs: ({ awake, look }) => awake.rabbit === undefined ? undefined : { pictures: visible(look), waits: true },
    paint(draw, { look, now, clock, awake }) {
      const [sheet] = visible(look);
      const shown = sheet && show(sheet, now);
      if (!shown) return;
      const opacity = paintOpacity(now - shown.since) * smooth((look.view.scale - FROM) / 1.3);
      const textures = { picture: shown.texture };
      const [x, y] = look.on(RABBIT.feet);
      const unit = look.scale / scale;
      const area = [x - foot[0] * unit, y + foot[1] * unit, side * unit, -side * unit];
      const { pose, flowers } = still ? { pose: 9, flowers: [] } : pounding(clock, awake.rabbit, reaction());
      draw({ pipeline: 'poses', mesh: quad, textures, numbers: { area, opacity, grid, pose } });
      for (const { east, north, size, alpha, cell } of flowers) {
        const [u, v] = look.on([east, north]);
        const span = size * look.scale;
        const box = [u - span / 2, v + span / 2, span, -span];
        draw({ pipeline: 'poses', mesh: quad, textures, numbers: { area: box, opacity: opacity * alpha, grid, pose: cell } });
      }
    },
  };
}
