import { overlap } from '../art/ground';
import { WEB_PICTURES } from '../art/pictures';
import { CRAG, HUB, WEB, webSpot } from '../art/web';
import { weave, WEB_ROWS, WEB_TIME } from '../life/web';
import { smooth } from '../math';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf, latest, type Look } from './look';
import { gridOf, QUAD } from './meshes';
import type { Palette } from './painter';

const MIDDLE = webSpot(...HUB);

/** Rain moves from the grey ridge to the wooded one. In clear air none of the three draws is needed. */
export function createWeb({ mesh, quad, surroundings, blank, show }: Palette): Drawing {
  const attention = createEased();
  const seenIn = latest((look: Look) => {
    const amount = smooth(((WEB.bounds[2] - WEB.bounds[0]) * look.view.scale - 70) / 143);
    return amount && overlap(look.ground, WEB.body) ? { amount, area: areaOf(look, WEB.body) } : undefined;
  });
  const spin = () => {
    const { threads, travel } = weave();
    const strands = { row: 'thread', data: threads } as const;
    return {
      silk: mesh({ row: 'corner', data: gridOf(10, 1) }, strands),
      dew: mesh({ row: 'corner', data: QUAD }, strands),
      travel: latest(travel),
    };
  };
  let net: ReturnType<typeof spin> | undefined;
  const resting = new Float32Array(WEB_ROWS * 4);
  return {
    draws: ['drizzle', 'silk', 'dew'],
    needs({ look, awake: { web: since } }, stays) {
      if (!(since === undefined ? stays : since < WEB_TIME.clear) || !seenIn(look)) return undefined;
      return { pictures: [WEB_PICTURES.leg], waits: since !== undefined && since >= WEB_TIME.part };
    },
    paint(draw, { look, clock, now, awake: { web: since = -1 }, pressed, pointed }) {
      const seen = seenIn(look);
      if (!seen) return;
      const gaze = attention(Number(pointed === 'web' && since < 0), now, [650, EASE.soft]);
      const damp = Math.max(gaze * .64, smooth(since / .95) * smooth((WEB_TIME.clear - since) / 1.9));
      const bank = (clock % 13.7) * 287 - 355;
      if (damp === 0 && (bank < -250 || bank > 2210) && since < 0) return;
      net ??= spin();
      const weather = { ...seen, since, bank, damp };
      const leg = since >= WEB_TIME.part && since < WEB_TIME.clear ? show(WEB_PICTURES.leg, now) : undefined;
      draw({ pipeline: 'drizzle', mesh: quad, numbers: weather, textures: { ...surroundings, picture: leg?.texture ?? blank } });
      // When the claw comes down on the grey crag, one fainter tremor travels back from it.
      const origin = since >= WEB_TIME.touch ? CRAG : pressed.web ?? MIDDLE;
      const numbers = { ...weather, lengths: since < 0 ? resting : net.travel(origin) };
      draw({ pipeline: 'silk', mesh: net.silk, numbers, textures: surroundings });
      draw({ pipeline: 'dew', mesh: net.dew, numbers, textures: surroundings });
    },
  };
}
