import type { Extent } from '@daoyuan/world-map/atlas';
import { overlap } from '../art/ground';
import { SUNS_PICTURES } from '../art/pictures';
import { AVATAR, MIDDLE, SUNS, SUNS_SHEET, THREE_SUNS } from '../art/suns';
import { AVATAR_TIME, heavesAt, HIMSELF, NEVER, pointedAt, SUNS_IN_ORDER, sunsAt, type Story } from '../life/suns';
import { smooth } from '../math';
import { fitted } from './contents';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import type { Mesh } from './device';
import { latest, rectangleOf, touches, type Look } from './look';
import { QUAD, seedsOf } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';
import type { Draw } from './recorder';
import { BLOCKS, ROLLS, SUN_REACH } from './shaders/suns';

const { foot: [EAST, NORTH], bed: [WEST, SOUTH, RIGHT, TOP] } = SUNS;
/** Pixels to a map unit from which he can be seen where he stands in the mist, and from which his shadow can be read as what it is. Before that he does not answer. */
const [SEEN, READ] = [.16, .36];
/** The ground around his spot on which shafts of light stand. */
const BEAMS = { west: -200, south: -70, wide: 400, high: 300 } as const;
/** The way from him to each sun, from where its shafts of light fall. The middle one stands a little to his left, and its light falls more aslant than that. That of the others falls steeper, or it would lie flat on the hills. */
const WAYS = THREE_SUNS.map(([east, north], sun) => {
  const [across, up] = [(east - EAST) * (sun === MIDDLE ? 3.2 : .52), north - NORTH];
  return [across / Math.hypot(across, up), up / Math.hypot(across, up)] as const;
});
/** How many map units a second light goes over the land. */
const SPREADS = 1150;
/** The ground of the saddle and of the golden figure that stands behind it. */
const STAGE: Extent = [EAST + AVATAR.ground[0], SOUTH, EAST + AVATAR.ground[2], NORTH + AVATAR.behind[1] + AVATAR.ground[3]];
/** The ground of the saddle with the mist that rolls off it. */
const AROUND = [WEST - ROLLS[0], TOP + ROLLS[3], RIGHT - WEST + ROLLS[0] + ROLLS[2], TOP - SOUTH + ROLLS[1] + ROLLS[3]] as const;

/** The shaders that the praise of a sun takes, those that are only drawn half a minute into a visit, and for how many milliseconds each of these is rehearsed. */
const PRAISES = ['saddle', 'pilgrim', 'sunlit', 'daylight', 'shafts'] as const;
const [LATER, REHEARSED] = [['golden', 'stones', 'ashes'] as const, 450];
const ALL = [...PRAISES, ...LATER];
/** Every block into which the golden figure can break, by its column and row. */
const everyBlock = () => ({
  row: 'seed', data: Float32Array.from({ length: 4 * BLOCKS.columns * BLOCKS.rows }, (_, index) => {
    const block = Math.floor(index / 4);
    return [BLOCKS.from[0] + block % BLOCKS.columns, BLOCKS.from[1] + Math.floor(block / BLOCKS.columns), 0, 0][index % 4];
  }),
}) as const;

/** The pilgrim of 炎极仙域, who praises three suns. */
export function createSuns({ quad, mesh, surroundings, blank, show }: Palette, story: () => Story | undefined): Drawing {
  const gazes = SUNS_IN_ORDER.map(() => createEased());
  const { stone: STONE, ...AWAKE } = SUNS_PICTURES;
  const visible = latest((look: Look) => {
    const strength = smooth((look.scale - SEEN) / .2);
    if (!strength) return undefined;
    const near = overlap(look.ground, STAGE);
    const suns = THREE_SUNS.map(([east, north, radius]) => touches(look, look.on([east, north]), SUN_REACH * radius * look.scale));
    const fit = (picture: (typeof SUNS_PICTURES)[keyof typeof SUNS_PICTURES]) => fitted(picture, look.scale, 3);
    return { strength, near, suns, stone: near ? [fit(STONE)] : [], awake: Object.values(AWAKE).map(fit) };
  });
  let [flakes, blocks, stones]: (Mesh | undefined)[] = [];
  /** For how many milliseconds he has kept still in all, up to the last frame, and when that was. */
  let [rested, last] = [0, 0];
  /**
   * A driver only finishes a shader when something is drawn with it, and Safari holds the picture up for a fifth of a second for every new one. So no more of them are asked
   * for at the first touch than the praise of one sun takes. The others are drawn beyond the edge of the picture, one after the other, while he keeps still and a pause is not seen.
   */
  function rehearse(draw: Draw, look: Look, next: typeof LATER[number] | 'daylight') {
    const [origin, rows, none] = [[9 * look.width, 0], Array<number>(12).fill(0), [0, 0]];
    const [area, textures] = [[...origin, 1, 1], { ...surroundings, picture: blank, home: blank, curtain: blank, hand: blank }];
    const at = { opacity: 1, dusk: 0, since: AVATAR_TIME.flares };
    if (next === 'daylight') draw({ pipeline: next, mesh: quad, textures, numbers: { area, suns: rows, fire: none, east: 0, dusk: .1 } });
    if (next === 'golden') draw({ pipeline: next, mesh: quad, textures, numbers: { ...at, area, heaves: 0 } });
    if (next === 'stones') draw({ pipeline: next, mesh: blocks ??= mesh({ row: 'corner', data: QUAD }, everyBlock()), textures, numbers: { ...at, origin, lands: 0 } });
    if (next === 'ashes') draw({ pipeline: next, mesh: flakes ??= mesh({ row: 'corner', data: QUAD }, seedsOf(260, 71)), textures, numbers: { origin, since: AVATAR_TIME.flares, opacity: 1 } });
  }
  /** Whether the last view was close enough for him to be read. */
  let open = true;
  /** Whether night has fallen and the golden figure comes next. The story does not go on to that without it. */
  let night = false;

  return {
    get open() { return open; },
    get draws() { return night ? ALL : PRAISES; },
    asleep: (look) => visible(look)?.stone ?? [],
    needs({ look, awake: { suns: since } }, stays) {
      const seen = visible(look);
      open = look.scale >= READ;
      if (!seen?.near || (since === undefined && !stays)) return undefined;
      return { pictures: [...seen.stone, ...seen.awake], waits: true };
    },
    paint(draw, { look, now, pointed, pointer, awake: { suns: since } }) {
      const seen = visible(look);
      if (!seen) return;
      const told = since === undefined ? undefined : story();
      const scene = sunsAt(told, since ?? 0);
      const { avatar, dusk, parts, closes } = scene;
      night = avatar > AVATAR_TIME.cracks;
      if (since !== undefined && since < .1) rehearse(draw, look, 'daylight');
      const next = LATER[Math.floor(rested / REHEARSED)];
      if (scene.still && next) {
        rehearse(draw, look, next);
        rested += Math.min(50, now - last);
      }
      last = now;
      const over = pointed === 'suns' && pointer && avatar < 0 ? pointedAt(pointer, look.view.scale, 0, scene.east, !told) : -1;
      const [stone] = seen.stone.map((picture) => show(picture, now));

      const blaze = SUNS_IN_ORDER.map((sun) => {
        const { rays, flare, answered } = scene.suns[sun];
        return { amount: Math.max(.80 * rays, flare), gone: flare > 0 ? (avatar - AVATAR_TIME.flares) * SPREADS : answered * SPREADS };
      });
      if (dusk > .004 || blaze.some(({ amount }) => amount > .004) || scene.suns.some(({ sent }) => sent[1] > .004)) {
        draw({
          pipeline: 'daylight', mesh: quad, textures: surroundings,
          numbers: {
            area: [0, 0, look.width, look.height], dusk, fire: scene.fire, east: scene.east,
            suns: blaze.flatMap(({ amount, gone }, sun) => [84 + gone, amount, ...scene.suns[sun].sent]),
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
          numbers: { area: rectangleOf(look, east - SUN_REACH * radius, north + SUN_REACH * radius, 2 * SUN_REACH * radius), disc: disc ?? [0, 0], covers: Number(!!disc), lit, rays, flare, gaze, seed: .37 * sun },
        });
      });
      if (!seen.near || !stone) return;

      const opacity = seen.strength * paintOpacity(now - stone.since);
      const foot = look.on([EAST + scene.east, NORTH]);
      const him = { foot, light: scene.lights.map(({ shines }) => shines), gilt: scene.gilt, glow: scene.glow, heart: scene.heart, opacity, dusk, stone: scene.stone };
      const [sheet, saddle, light, form, giant, melt, arms] = told ? seen.awake.map((picture) => show(picture, now)) : [];
      if (!sheet || !saddle || !light || !form) {
        draw({ pipeline: 'pilgrim', mesh: quad, textures: { ...surroundings, picture: stone.texture, home: stone.texture }, numbers: { ...him, stone: 1, pose: 0, grid: [1, 1], warm: 0, mist: 1 } });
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
        draw({
          pipeline: 'golden', mesh: quad, textures: { ...surroundings, picture: giant.texture, home: melt.texture, curtain: arms?.texture ?? blank },
          numbers: { area: rectangleOf(look, EAST + AVATAR.behind[0] + west, NORTH + AVATAR.behind[1] + north, east - west, north - south), since: avatar, heaves: arms ? heavesAt(avatar) : AVATAR.arms.drawings, opacity: seen.strength, dusk },
        });
      }
      const breaks = rises && avatar > AVATAR_TIME.breaks;
      const behind = look.on([EAST + AVATAR.behind[0], NORTH + AVATAR.behind[1]]);
      if (breaks) {
        blocks ??= mesh({ row: 'corner', data: QUAD }, everyBlock());
        draw({ pipeline: 'stones', mesh: blocks, textures: { ...surroundings, picture: giant.texture }, numbers: { origin: behind, since: avatar, lands: 0, dusk, opacity: seen.strength } });
      }
      const [first] = told?.touches ?? [];
      const wind = first ? WAYS[first.sun].map((way) => -way) : [0, 0];
      draw({
        pipeline: 'saddle', mesh: quad, textures: { ...surroundings, picture: saddle.texture, home: sheet.texture, curtain: light.texture, hand: form.texture },
        numbers: {
          area: rectangleOf(look, ...AROUND), opacity, grid: SUNS_SHEET.grid, since: avatar, parts, closes, wind, dusk, east: scene.east,
          casts: scene.lights.flatMap(({ shines, cast }, sun) => [cast, shines, ...scene.suns[sun].sent]),
        },
      });
      // In front of the light mist behind him.
      if (!rises) shine();
      if (giant && avatar > AVATAR_TIME.breaks) {
        stones ??= mesh({ row: 'corner', data: QUAD }, seedsOf(BLOCKS.stones, 37));
        draw({ pipeline: 'stones', mesh: stones, textures: { ...surroundings, picture: giant.texture }, numbers: { origin: behind, since: avatar, lands: 1, dusk, opacity: seen.strength } });
      }
      draw({
        pipeline: 'pilgrim', mesh: quad, textures: { ...surroundings, picture: sheet.texture, home: stone.texture },
        numbers: { ...him, pose: scene.drawing, grid: SUNS_SHEET.grid, warm: closes > 0 || avatar > NEVER ? .25 : 1, mist: Math.max(1 - smooth(parts / 1.1), smooth((closes - .7) / 1.9)) },
      });
      if (rises) {
        flakes ??= mesh({ row: 'corner', data: QUAD }, seedsOf(260, 71));
        draw({
          pipeline: 'ashes', mesh: flakes, textures: surroundings,
          numbers: { origin: behind, since: avatar, opacity: seen.strength },
        });
      }
    },
  };
}
