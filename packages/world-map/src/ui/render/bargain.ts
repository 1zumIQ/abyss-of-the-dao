import type { Point } from '@daoyuan/world-map/atlas';
import { BARGAIN, street, STREET_SCALE } from '../art/bargain';
import { overlap } from '../art/ground';
import { BARGAIN_PICTURES } from '../art/pictures';
import { atCounter, riderAt } from '../life/bargain';
import { smooth } from '../math';
import { fitted } from './contents';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { latest, type Look } from './look';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

const { stall, chase } = BARGAIN_PICTURES;
const { bounds, meantFrom, cell, sole } = BARGAIN;

export function createBargain({ show, quad }: Palette, still: boolean): Drawing {
  const attention = createEased();
  const counter = latest((look: Look) => {
    const width = (bounds[2] - bounds[0]) * look.view.scale;
    const strength = smooth((width / meantFrom - .55) / .45);
    return strength && overlap(bounds, look.ground) ? { sheet: fitted(stall, look.scale, 2), strength } : undefined;
  });
  return {
    draws: ['poses', 'bargain'],
    asleep(look) {
      const seen = counter(look);
      return seen ? [seen.sheet] : [];
    },
    needs: ({ awake, look }, stays) => stays || awake.bargain !== undefined ? { pictures: [fitted(stall, look.scale, 2), fitted(chase, look.scale, 2)], waits: true } : undefined,
    paint(draw, { look, now, clock, pointed, awake: { bargain: since } }) {
      const seen = counter(look);
      const action = since !== undefined && overlap(look.ground, BARGAIN.way) ? show(chase, now) : undefined;
      if (seen) {
        const scene = atCounter(still ? 2.85 : clock, since);
        const little = show(seen.sheet, now);
        const glow = attention(Number(pointed === 'bargain' && !still), now, [240, EASE.soft]);
        const figure = (at: Point, pose: number | undefined, small: boolean, alpha: number) => {
          const sheet = small ? little : action;
          if (!sheet || pose === undefined || !alpha) return;
          const opacity = seen.strength * alpha * (since === undefined ? paintOpacity(now - sheet.since) : 1);
          const grid = small ? BARGAIN.stall.grid : BARGAIN.chase.grid;
          const unit = look.scale / STREET_SCALE;
          const [x, y] = look.on(street(...at));
          const area = [x - sole[0] * unit, y + sole[1] * unit, cell[0] * unit, -cell[1] * unit];
          draw({ pipeline: 'poses', mesh: quad, textures: { picture: sheet.texture }, numbers: { area, opacity, pose, grid } });
        };
        figure(BARGAIN.merchant, BARGAIN.stall.counter, true, 1);
        figure(BARGAIN.merchant, scene.merchant, scene.small, scene.opacity);
        figure(BARGAIN.customer, scene.customer, scene.small, scene.opacity);
        if (scene.small) figure(BARGAIN.customer, BARGAIN.stall.glint, true, glow * scene.opacity);
      }
      if (since === undefined || !action) return;
      const origin = look.on(street(0, 0));
      for (const shop of [false, true]) {
        const rider = riderAt(since, shop);
        if (!rider) continue;
        const { x, y, pitch, size, side, pose, behind, light, bend } = rider;
        draw({
          pipeline: 'bargain', mesh: quad, textures: { picture: action.texture },
          numbers: { origin, rider: [x, y, pitch, size], side, pose, shop: Number(shop), behind: Number(behind), light, bend },
        });
      }
    },
  };
}
