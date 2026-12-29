import type { Extent } from '@daoyuan/world-map/atlas';
import { boxOf } from '../art/cut';
import { overlap } from '../art/ground';
import { SUNS_PICTURES } from '../art/pictures';
import { AVATAR, BLOCKS, MIDDLE, ROLLS, SUNS, SUNS_SHEET, SUN_REACH, THREE_SUNS } from '../art/suns';
import { ARMS_CELS } from '../art/suns-arms-cels';
import { PILGRIM_CELS } from '../art/suns-cels';
import { AVATAR_TIME, heavesAt, HIMSELF, MIRRORED, NEVER, pointedAt, SUNS_IN_ORDER, shownAt, sunsAt, type Story } from '../life/suns';
import { smooth } from '../math';
import { fitted } from './contents';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import type { Mesh } from './device';
import { latest, rectangleOf, touches, type Look } from './look';
import { QUAD, seedsOf } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

const { foot: [EAST, NORTH], bed: [WEST, SOUTH, RIGHT, TOP] } = SUNS;
/** The ground around his spot on which shafts of light stand. */
const BEAMS = { west: -200, south: -70, wide: 400, high: 300 } as const;
/** The way from him to each sun, from where its shafts of light fall. The middle one stands a little to his left, and its light falls more aslant than that. That of the others falls steeper, or it would lie flat on the hills. */
const WAYS = THREE_SUNS.map(([east, north], sun) => {
  const [across, up] = [(east - EAST) * (sun === MIDDLE ? 3.2 : .52), north - NORTH];
  return [across / Math.hypot(across, up), up / Math.hypot(across, up)] as const;
});
/** How many map units a second light goes over the land. */
const SPREADS = 1150;
/** The land that the suns light, to its last frayed edge. */
const { middle: [ACROSS, UP], half, frays } = SUNS.lights;
const [WIDE, HIGH] = half.map((far) => far * (1 + frays));
const LIT: Extent = [ACROSS - WIDE, UP - HIGH, ACROSS + WIDE, UP + HIGH];
/** The ground of the saddle and of the golden figure that stands behind it. */
const STAGE: Extent = [EAST + AVATAR.ground[0], SOUTH, EAST + AVATAR.ground[2], NORTH + AVATAR.behind[1] + AVATAR.ground[3]];
/** The ground of the saddle with the mist that rolls off it. */
const AROUND = [WEST - ROLLS[0], TOP + ROLLS[3], RIGHT - WEST + ROLLS[0] + ROLLS[2], TOP - SOUTH + ROLLS[1] + ROLLS[3]] as const;

/** The shaders that the praise of a sun takes, and those that only the golden figure does, half a minute into a visit. */
const PRAISES = ['saddle', 'pilgrim', 'sunlit', 'daylight', 'shafts'] as const;
const LATER = ['golden', 'stones', 'ashes'] as const;
const ALL = [...PRAISES, ...LATER];
/** Every block into which the golden figure can break, by its column and row. */
const everyBlock = () => ({
  row: 'seed', data: Float32Array.from({ length: 4 * BLOCKS.columns * BLOCKS.rows }, (_, index) => {
    const block = Math.floor(index / 4);
    return [BLOCKS.from[0] + block % BLOCKS.columns, BLOCKS.from[1] + Math.floor(block / BLOCKS.columns), 0, 0][index % 4];
  }),
}) as const;

/** Where one of his drawings lies on its sheet, seen in a mirror or not. */
const drawingOf = (drawing: number) => boxOf(PILGRIM_CELS, drawing % MIRRORED, SUNS_SHEET.foot);

/** The pilgrim of 炎极仙域, who praises three suns. */
export function createSuns({ quad, mesh, surroundings, blank, show }: Palette, story: () => Story | undefined): Drawing {
  const gazes = SUNS_IN_ORDER.map(() => createEased());
  const { stone: STONE, giant: GIANT, melt: MELT, arms: ARMS, ...AWAKE } = SUNS_PICTURES;
  const visible = latest((look: Look) => {
    const strength = shownAt(look.view.scale);
    if (!strength) return undefined;
    const near = overlap(look.ground, STAGE);
    const suns = THREE_SUNS.map(([east, north, radius]) => touches(look, look.on([east, north]), SUN_REACH * radius * look.scale));
    const fit = (picture: (typeof SUNS_PICTURES)[keyof typeof SUNS_PICTURES]) => fitted(picture, look.scale, 3);
    return { strength, near, suns, lit: overlap(look.ground, LIT), stone: near ? [fit(STONE)] : [], awake: Object.values(AWAKE).map(fit), golden: [GIANT, MELT, ARMS].map(fit) };
  });
  let [flakes, blocks, stones]: (Mesh | undefined)[] = [];
  /** Whether he kept still in the last frame. */
  let still = false;
  /** Whether night has fallen and the golden figure comes next. The story does not go on to that without its shaders. */
  let night = false;

  return {
    // Safari holds the page up for every shader that is new to its driver. So those of the golden figure are only made while he keeps still and a pause is not seen.
    get draws() { return night ? ALL : PRAISES; },
    get later() { return still ? LATER : undefined; },
    asleep: (look) => visible(look)?.stone ?? [],
    needs({ look, awake: { suns: since } }, stays) {
      const seen = visible(look);
      if (!seen?.near || (since === undefined && !stays)) return undefined;
      // One more sun after two, and it comes.
      const last = since !== undefined && (story()?.praised.length ?? 0) > 1;
      return { pictures: [...seen.stone, ...seen.awake, ...(last ? seen.golden : [])], waits: true };
    },
    paint(draw, { look, now, pointed, pointer, awake: { suns: since } }) {
      const seen = visible(look);
      if (!seen) return;
      const told = since === undefined ? undefined : story();
      const { strength } = seen;
      const scene = sunsAt(told, since ?? 0, strength);
      const { avatar, dusk, parts, closes } = scene;
      night = avatar > AVATAR_TIME.cracks;
      still = scene.still;
      const over = pointed === 'suns' && pointer && avatar < 0 ? pointedAt(pointer, look.view.scale, 0, scene.east, !told) : -1;
      const [stone] = seen.stone.map((picture) => show(picture, now));

      const blaze = SUNS_IN_ORDER.map((sun) => {
        const { rays, flare, answered } = scene.suns[sun];
        return { amount: strength * Math.max(.80 * rays, flare), gone: flare > 0 ? (avatar - AVATAR_TIME.flares) * SPREADS : answered * SPREADS };
      });
      if (seen.lit && (dusk > .004 || blaze.some(({ amount }) => amount > .004) || scene.suns.some(({ sent }) => sent[1] > .004))) {
        draw({
          pipeline: 'daylight', mesh: quad, textures: surroundings,
          numbers: {
            area: [0, 0, look.width, look.height], dusk: dusk * strength, fire: [scene.fire[0], scene.fire[1] * strength], east: scene.east,
            suns: blaze.flatMap(({ amount, gone }, sun) => [84 + gone, amount, scene.suns[sun].sent[0], scene.suns[sun].sent[1] * strength]),
          },
        });
      }
      SUNS_IN_ORDER.forEach((sun, index) => {
        const { disc, lit, rays, flare } = scene.suns[sun];
        // Whoever points at him is shown what he looks up to.
        const gaze = gazes[index](over < 0 ? 0 : over >= HIMSELF ? .7 : Number(Math.floor(over) === sun), now, [520, EASE.soft]);
        if (!seen.suns[sun] || (!disc && Math.max(lit, flare, gaze) < .004)) return;
        const [east, north, radius] = THREE_SUNS[sun];
        draw({
          pipeline: 'sunlit', mesh: quad, textures: surroundings,
          numbers: { area: rectangleOf(look, east - SUN_REACH * radius, north + SUN_REACH * radius, 2 * SUN_REACH * radius), disc: disc ?? [0, 0], covers: Number(!!disc), lit, rays, flare: flare * strength, gaze: gaze * strength, seed: .37 * sun },
        });
      });
      if (!seen.near || !stone) return;

      const opacity = strength * paintOpacity(now - stone.since);
      const foot = look.on([EAST + scene.east, NORTH]);
      const him = { foot, light: scene.lights.map(({ shines }) => shines), gilt: scene.gilt, glow: scene.glow, heart: scene.heart, opacity, dusk, stone: scene.stone };
      const [[sheet, saddle, light, form], [giant, melt, arms]] = [seen.awake, seen.golden].map((some) => told ? some.map((picture) => show(picture, now)) : []);
      if (!sheet || !saddle || !light || !form) {
        draw({ pipeline: 'pilgrim', mesh: quad, textures: { ...surroundings, picture: stone.texture, home: stone.texture }, numbers: { ...him, stone: 1, pose: 0, box: [0, 0, ...SUNS_SHEET.cell], sole: SUNS_SHEET.foot, sheet: SUNS_SHEET.cell, warm: 0, mist: 1 } });
        return;
      }

      const shine = () => {
        if (!scene.suns.some(({ rays }) => rays > .004)) return;
        draw({
          pipeline: 'shafts', mesh: quad, textures: surroundings,
          numbers: {
            area: rectangleOf(look, EAST + BEAMS.west, NORTH + BEAMS.south + BEAMS.high, BEAMS.wide, BEAMS.high),
            from_: [BEAMS.west, BEAMS.south + BEAMS.high], size: [BEAMS.wide, BEAMS.high],
            beams: scene.suns.flatMap(({ rays }, sun) => [...WAYS[sun], rays * opacity, scene.east]),
          },
        });
      };
      const rises = giant && melt && avatar > 0 && avatar < AVATAR_TIME.settles;
      if (rises) {
        shine();
        const [west, south, east, north] = AVATAR.ground;
        const { drawings } = AVATAR.arms;
        const heaves = arms ? heavesAt(avatar) : drawings;
        draw({
          pipeline: 'golden', mesh: quad, textures: { ...surroundings, picture: giant.texture, home: melt.texture, curtain: arms?.texture ?? blank },
          numbers: { area: rectangleOf(look, EAST + AVATAR.behind[0] + west, NORTH + AVATAR.behind[1] + north, east - west, north - south), since: avatar, heaves, ...boxOf(ARMS_CELS, Math.min(heaves, drawings - 1), [0, 0]), opacity: strength, dusk },
        });
      }
      const breaks = rises && avatar > AVATAR_TIME.breaks;
      const behind = look.on([EAST + AVATAR.behind[0], NORTH + AVATAR.behind[1]]);
      if (breaks) {
        blocks ??= mesh({ row: 'corner', data: QUAD }, everyBlock());
        draw({ pipeline: 'stones', mesh: blocks, textures: { ...surroundings, picture: giant.texture }, numbers: { origin: behind, since: avatar, lands: 0, dusk, opacity: strength } });
      }
      const [first] = told?.touches ?? [];
      const wind = first ? WAYS[first.sun].map((way) => -way) : [0, 0];
      draw({
        pipeline: 'saddle', mesh: quad, textures: { ...surroundings, picture: saddle.texture, home: sheet.texture, curtain: light.texture, hand: form.texture },
        numbers: {
          area: rectangleOf(look, ...AROUND), opacity, since: avatar, parts, closes, wind, dusk, east: scene.east,
          casts: scene.lights.flatMap(({ shines, cast }, sun) => [cast < MIRRORED ? 1 : -1, shines, ...scene.suns[sun].sent]),
          cels: scene.lights.flatMap(({ cast }) => { const { box, sole } = drawingOf(cast); return [...box, ...sole, 0, 0]; }),
        },
      });
      // In front of the light mist behind him.
      if (!rises) shine();
      if (giant && avatar > AVATAR_TIME.breaks) {
        stones ??= mesh({ row: 'corner', data: QUAD }, seedsOf(BLOCKS.stones, 37));
        draw({ pipeline: 'stones', mesh: stones, textures: { ...surroundings, picture: giant.texture }, numbers: { origin: behind, since: avatar, lands: 1, dusk, opacity: strength } });
      }
      draw({
        pipeline: 'pilgrim', mesh: quad, textures: { ...surroundings, picture: sheet.texture, home: stone.texture },
        numbers: { ...him, pose: scene.drawing, ...drawingOf(scene.drawing), sheet: PILGRIM_CELS.size, warm: closes > 0 || avatar > NEVER ? .25 : 1, mist: Math.max(1 - smooth(parts / 1.1), smooth((closes - .7) / 1.9)) },
      });
      if (rises) {
        flakes ??= mesh({ row: 'corner', data: QUAD }, seedsOf(260, 71));
        draw({
          pipeline: 'ashes', mesh: flakes, textures: surroundings,
          numbers: { origin: behind, since: avatar, opacity: strength },
        });
      }
    },
  };
}
