import { CHEST, CHEST_SHEET } from '../art/chest';
import { overlap } from '../art/ground';
import { CHEST_PICTURES } from '../art/pictures';
import { CHEST_ENDS, chestAt, quietAt, type Coin } from '../life/chest';
import { smooth } from '../math';
import { fitted } from './contents';
import type { Mesh } from './device';
import type { Drawing } from './encounter';
import { areaOf, latest, rectangleOf, type Look } from './look';
import { QUAD, seedsOf } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

const { foot, bed } = CHEST;
const { scale, coffer, people, quiet } = CHEST_SHEET;
/** CSS pixels to a map unit from which the figures can be made out, and pixels from which the finer ground is worth having. */
const [FIGURES, GROUND] = [3, 6];
/** How wide a coin is from its middle, in map units. */
const COIN = .115;
/** The middle of the soft shadow under someone and how far it reaches to the right and down, in pixels of the sheet. The younger sister mostly sits or crawls. */
const [UNDER_COFFER, UNDER_THE_ELDER, UNDER_THE_YOUNGER] = [[22, 1, 56, 10], [1, 1, 22, 5], [1, -4, 22, 8]];
const SHEETS = {
  coffer: { ...coffer, shade: UNDER_COFFER }, elder: { ...people, shade: UNDER_THE_ELDER }, younger: { ...people, shade: UNDER_THE_YOUNGER },
  /** The sister waits on the same small sheet as the coffer. */
  waiting: { ...quiet, cell: coffer.cell, foot: coffer.foot, shade: UNDER_THE_ELDER }, swinging: { ...quiet, cell: coffer.cell, foot: coffer.foot, shade: UNDER_COFFER },
} as const;

/** The glutton coffer under the ribs of 陨圣乱墟, whoever hangs in it, and her sister. */
export function createChest({ mesh, quad, rectangle, show }: Palette, still: boolean): Drawing {
  const visible = latest((look: Look) => {
    const strength = smooth((look.view.scale - FIGURES) / 2.4);
    if (!strength || !overlap(look.ground, bed)) return undefined;
    const small = fitted(CHEST_PICTURES.quiet, look.scale, 2);
    const ground = look.scale > GROUND ? fitted(CHEST_PICTURES.bed, look.scale, 2) : undefined;
    return {
      strength, small, ground, resting: ground ? [small, ground] : [small],
      action: [fitted(CHEST_PICTURES.coffer, look.scale, 2), fitted(CHEST_PICTURES.people, look.scale, 2)] as const,
    };
  });
  let coins: Mesh | undefined;
  let turf: Mesh | undefined;
  /** When the boots and the sister began their rounds, so that both go on where the scene leaves them. */
  const began = { boots: 0, sister: 0 };
  let [pointedFrom, wokenUntil]: (number | undefined)[] = [];

  return {
    draws: ['gate', 'coffer', 'gold', 'coins', 'turf'],
    asleep: (look) => visible(look)?.resting ?? [],
    needs({ look, awake }, stays) {
      const seen = visible(look);
      // Nobody moves before the turf under them is there as well.
      return seen && (stays || awake.chest !== undefined) ? { pictures: [...seen.resting, ...seen.action], waits: true } : undefined;
    },
    ground(draw, { look, now }) {
      const picture = visible(look)?.ground;
      const shown = picture && show(picture, now);
      if (!shown) return;
      const opacity = paintOpacity(now - shown.since) * smooth((look.scale - GROUND) / 8);
      draw({ pipeline: 'gate', mesh: rectangle, textures: { picture: shown.texture }, numbers: { area: areaOf(look, bed), opacity } });
    },
    paint(draw, { look, now, clock, pointed, awake: { chest: since } }) {
      const seen = visible(look);
      const small = seen && show(seen.small, now);
      if (!small) return;
      const [large, both] = since === undefined ? [] : seen.action.map((picture) => show(picture, now));
      const opacity = seen.strength * paintOpacity(now - small.since);
      const unit = look.scale / scale;
      const [east, north] = look.on(foot);

      if (since !== undefined) wokenUntil = clock - since + CHEST_ENDS;
      else if (wokenUntil !== undefined) [began.boots, began.sister, wokenUntil] = [wokenUntil, wokenUntil, undefined];
      if (pointed === 'chest' && !still) pointedFrom ??= clock;
      else if (pointedFrom !== undefined) [began.boots, pointedFrom] = [clock, undefined];

      type Placed = Readonly<{ drawing: number; x: number; high?: number; turn?: number }>;
      const figure = (on: keyof typeof SHEETS, picture: typeof small, { drawing, x, high = 0, turn = 0 }: Placed, warm = 0) => {
        const { cell, foot: spot, grid, shade } = SHEETS[on];
        draw({
          pipeline: 'coffer', mesh: quad, textures: { picture: picture.texture, home: small.texture },
          numbers: {
            foot: [east + x * look.scale, north], unit, cell: [...cell, ...spot], grid, pose: drawing, turn: [Math.cos(turn), Math.sin(turn)],
            high: high * scale, shade, beside: x * scale, warm, opacity,
          },
        });
      };
      const money = (all: readonly Coin[]) => {
        if (!all.length) return;
        coins ??= mesh({ row: 'corner', data: QUAD }, { row: 'coin' });
        const size = COIN * look.scale;
        const on = (x: number, y: number) => [east + x * look.scale, north + y * look.scale];
        const stream = [
          ...all.flatMap(({ at: [x, y], below, shown }) => [...on(x + .04, below - .05), size, 0, 0, 0, 0, opacity * shown * Math.exp(-1.3 * Math.max(0, y - below))]),
          ...all.flatMap(({ at: [x, y], face, roll, shine, shown }) => [...on(x, y), size, 0, face, roll, shine, opacity * shown]),
        ];
        draw({ pipeline: 'coins', mesh: coins, stream: Float32Array.from(stream), numbers: {}, textures: {} });
      };

      if (since === undefined || !large || !both) {
        const { coffer: hung, elder, coins: lying } = still ? quietAt(2.1, 0)
          : { ...quietAt(clock - began.boots, pointedFrom === undefined ? 0 : clock - pointedFrom + .001), elder: quietAt(clock - began.sister, 0).elder };
        figure('waiting', small, { drawing: elder, x: CHEST.waits });
        figure('swinging', small, { drawing: hung, x: 0 });
        money(lying);
        return;
      }
      const scene = chestAt(since, clock, clock - since - began.sister);
      const light = scene.gold && ((amount: number) => draw({
        pipeline: 'gold', mesh: quad, textures: {}, numbers: { area: rectangleOf(look, foot[0] - 3, foot[1] + 5.2, 9, 7), amount: amount * scene.gold * opacity },
      }));
      if (light) light(1);
      const elder = () => { if (scene.elder) figure('elder', both, scene.elder, .5 * scene.gold); };
      const little = () => { if (scene.little) figure('younger', both, scene.little, scene.gold); };
      if (scene.beforeElder) elder();
      figure('coffer', large, { drawing: scene.coffer, x: 0 });
      if (!scene.beforeElder) elder();
      little();
      money(scene.coins);
      if (light) light(.3);
      for (const { x, hard, age } of scene.turf) {
        turf ??= mesh({ row: 'corner', data: QUAD }, seedsOf(46, 57));
        draw({ pipeline: 'turf', mesh: turf, textures: {}, numbers: { foot: [east + x * look.scale, north], age, hard, opacity } });
      }
    },
  };
}
