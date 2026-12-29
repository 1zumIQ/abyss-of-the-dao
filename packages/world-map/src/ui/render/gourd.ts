import type { Point } from '@daoyuan/world-map/atlas';
import { boxOf } from '../art/cut';
import { CALABASH, GOURD, GOURD_SHEET, SLEEPER, STRANDS, TILT } from '../art/gourd';
import { PLAY_CELS } from '../art/gourd-cels';
import { overlap } from '../art/ground';
import { GOURD_PICTURES } from '../art/pictures';
import { FINEST_LEVEL, scaleOf } from '../art/scroll';
import { gourdSceneAt } from '../life/gourd';
import { DUCKS, type Figure } from '../life/gourd-beast';
import { mouthAt, unitOf, type Cord, type Solid, type Vector } from '../life/gourd-things';
import { poseOf } from '../life/movement';
import { depthOf, REEDS, standsAt, type Depth } from '../life/silver-grass';
import { chance, smooth } from '../math';
import { layBeds } from './beds';
import { createBrush } from './brush';
import { fitted } from './contents';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf, latest, rectangleOf, type Look } from './look';
import { gridOf, QUAD } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

const { cell: [WIDE, HIGH], foot, quiet: { grid: [COLUMNS, ROWS] } } = GOURD_SHEET;
/** Where a drawing lies on the sheet of a quiet map, which has them in a grid, and on that of the scene. */
const quietly = (drawing: number) => ({ box: [drawing % COLUMNS * WIDE, Math.floor(drawing / COLUMNS) * HIGH, WIDE, HIGH], sole: foot, sheet: [COLUMNS * WIDE, ROWS * HIGH] });
const playing = (drawing: number) => ({ ...boxOf(PLAY_CELS, drawing, foot), sheet: PLAY_CELS.size });
/** Half the width of the red cord, in map units. */
const CORD = .027;
/** From here on to the right the clump stands, over which nothing that hangs in the air throws a shadow. */
const SHADY = 3;
/** A height on the canvas below which there is nothing. */
const NOWHERE = -1e6;
/** The finer ground, the wide one first, and pixels to a map unit from which each is worth having, as is the finer dragon behind it. */
const BEDS = [['wide', 13], ['near', 8]] as const;
const DRAGON_FROM = 22;
/** The level of the finer dragon that is as coarse as its cutout. */
const COARSE = Math.log2(GOURD.dragon.scale / scaleOf(FINEST_LEVEL));
const KINDS = { blade: 0, plume: 1, turf: 2 } as const;
/** Towards the reader, as the map looks down on the ground. */
const HERE: Vector = [0, -Math.cos(TILT), Math.sin(TILT)];

/** The side of a turned thing that it shows us, once it has rolled so far about its axis. */
function frontOf({ axis: [x, y, z], rolled }: Pick<Solid, 'axis' | 'rolled'>): Vector {
  const along = x * HERE[0] + y * HERE[1] + z * HERE[2];
  const [a, b, c] = unitOf([HERE[0] - along * x, HERE[1] - along * y, HERE[2] - along * z]);
  const [cos, sin] = [Math.cos(rolled), Math.sin(rolled)];
  return [a * cos + (y * c - z * b) * sin, b * cos + (z * a - x * c) * sin, c * cos + (x * b - y * a) * sin];
}

/** The strands into which the light draws a drawing out, side by side across the pull, no two as wide. */
const TORN = (() => {
  const { count, across } = STRANDS;
  const border = (i: number) => (i + (i % count ? .7 * (chance(i, 70) - .5) : 0)) / count * across - across / 2;
  return { row: 'seed', data: Float32Array.from(Array.from({ length: count }, (_, i) => [(border(i) + border(i + 1)) / 2, (border(i + 1) - border(i)) / 2, chance(i, 71), chance(i, 72)]).flat()) } as const;
})();
const WIDTHS = [.19, .17, .15, .13, .115, .10, .085, .07, .06, .05, .04, .03];
const BANDS = { row: 'seed', data: Float32Array.from(WIDTHS.flatMap((wide, i) => [(((i * 5) % 12) + .5 * chance(i, 73)) / 12, chance(i, 74), chance(i, 75), wide])) } as const;

/** The beast below the bridge of 灵墟宗, the gourd, and the tamer of whom one never sees more than a hat and a sleeve. */
export function createGourd({ quad, rectangle, mesh, show, surroundings: { grainMap, scene: ground } }: Palette, still: boolean): Drawing {
  const visible = latest((look: Look) => {
    const strength = smooth((look.view.scale - 3) / 2);
    const beds = BEDS.flatMap(([name, from]) => look.scale > from && overlap(look.ground, GOURD.beds[name].ground) ? [{ picture: fitted(GOURD_PICTURES[name], look.scale, 2), ground: GOURD.beds[name].ground, shown: smooth((look.scale - from) / 6) }] : []);
    return strength && overlap(look.ground, GOURD.beds.wide.ground) ? { strength, beds, dragon: look.scale > DRAGON_FROM && overlap(look.ground, GOURD.dragon.ground) ? GOURD_PICTURES.dragon : undefined, small: fitted(GOURD_PICTURES.quiet, look.scale, 2), action: fitted(GOURD_PICTURES.play, look.scale, 2) } : undefined;
  });
  let made: ReturnType<typeof make> | undefined;
  const make = () => ({
    torn: mesh({ row: 'corner', data: gridOf(44, 1) }, TORN), coils: mesh({ row: 'corner', data: gridOf(56, 1) }, BANDS), reeds: mesh({ row: 'corner', data: gridOf(12, 1) }, { row: 'reed' }), cord: mesh({ row: 'corner', data: gridOf(6, 1) }, { row: 'cord' }),
    stars: mesh({ row: 'corner', data: QUAD }, { row: 'coin' }), brush: createBrush({ mesh }, 3),
  });
  /** When the beast began its round of waiting, so that this goes on where the scene leaves it. */
  let began = 0;
  let [pointedFrom, wokenUntil]: (number | undefined)[] = [];
  const attention = createEased();
  return {
    draws: ['gate', 'fineShade', 'fineLight', 'reeds', 'calabash', 'cord', 'beast', 'shine', 'coils', 'unravel', 'strokes', 'goldStars', 'glimpse'],
    asleep: (look) => { const seen = visible(look); return seen ? [seen.small, ...seen.beds.map(({ picture }) => picture), ...seen.dragon ? [seen.dragon] : []] : []; },
    needs({ look, awake }, stays) {
      const seen = visible(look);
      return seen && (stays || awake.gourd !== undefined) ? { pictures: [seen.action, seen.small, ...seen.beds.map(({ picture }) => picture)], waits: true } : undefined;
    },
    ground(draw, frame) { layBeds(draw, frame, { rectangle, show }, visible(frame.look)?.beds ?? []); },
    paint(draw, { look, now, clock: running, pointed, awake: { gourd: since } }, laid) {
      const seen = visible(look);
      // Without motion the clock stands wherever it began.
      const clock = still ? 0 : running;
      const dragon = seen?.dragon && show(seen.dragon, now);
      if (dragon) {
        const { ground: [west, south, tail, top] } = GOURD.dragon;
        const { hinge, end } = SLEEPER;
        const [wide, high] = [tail - west, top - south];
        const rise = end[1] - hinge[1];
        // It begins to breathe together with its cutout.
        const settled = laid.find(({ sheet }) => sheet.pieces.includes(SLEEPER))?.settled ?? 0;
        const numbers = {
          area: areaOf(look, GOURD.dragon.ground), hinge: [(hinge[0] - west) / wide, (top - hinge[1]) / high], reach: [rise / wide, rise / high], swell: settled * poseOf(SLEEPER, clock, 0).swell / high,
          coarse: COARSE, opacity: paintOpacity(now - dragon.since) * smooth((look.scale - DRAGON_FROM) / 14),
        };
        for (const pipeline of ['fineShade', 'fineLight'] as const) draw({ pipeline, mesh: quad, textures: { picture: dragon.texture }, numbers });
      }
      const small = seen && show(seen.small, now);
      if (!small) return;
      // Until the drawings of the scene have come, everything stays as it was.
      const action = since === undefined ? undefined : show(seen.action, now);
      const [resting, sheet, lies] = action ? [false, action, playing] : [true, small, quietly];
      if (since !== undefined) wokenUntil = clock;
      else if (wokenUntil !== undefined) [began, wokenUntil] = [clock, undefined];
      if (pointed === 'gourd' && !still) pointedFrom ??= clock;
      else if (pointedFrom !== undefined) [began, pointedFrom] = [clock, undefined];

      const opacity = seen.strength * paintOpacity(now - small.since);
      const [east, north] = look.on(GOURD.spot);
      const on = (x: number, y: number) => [east + x * look.scale, north + y * look.scale];
      const scene = gourdSceneAt(resting ? undefined : since, clock, { idle: clock - began, heeded: pointedFrom === undefined ? undefined : clock - pointedFrom, ducked: attention(Number(resting && pointedFrom !== undefined), now, [340, EASE.out]) });
      // Whatever ducks into the grass does not come out again below its roots.
      const least = scene.beast && scene.beast.high < 0 ? on(0, scene.beast.y)[1] : NOWHERE;
      const solid = (thing: Solid, kind: number, { swell = 0, ...more }: Partial<Record<'shut' | 'hatted' | 'droop' | 'glow' | 'lamp' | 'hidden' | 'lift' | 'least' | 'swell' | 'casts', number>> = {}) => draw({
        pipeline: 'calabash', mesh: quad, textures: { grainMap },
        numbers: { foot: on(thing.x, thing.y), unit: look.scale * (1 + swell), high: thing.high, axis: thing.axis, front_: frontOf(thing), kind, shut: 0, hatted: 0, droop: 0, glow: 0, lamp: 0, hidden: 0, lift: 0, casts: 1, least: NOWHERE, opacity, ...more },
      });
      const { gourd, hat, beast: figure, coils, sleeve, stopper } = scene;
      const { torn: torn_, coils: bands, reeds, cord, stars, brush } = made ??= make();
      const mouth = mouthAt(scene.beat);
      const opening = mouth?.on ?? [0, 0];
      const drawn = ({ drawing, x, y, high, turn, torn }: Figure, round = 1, front = 0, brim: Vector = [0, 0, 0]) => {
        const shared = { foot: on(x, y), ...lies(drawing), turn: [Math.cos(turn), Math.sin(turn)], high, opacity };
        const whole = (casts: number) => draw({
          pipeline: 'beast', mesh: quad, textures: { picture: sheet.texture, grainMap },
          // What the hat covers lights nobody.
          numbers: { ...shared, casts, lit: [opening[0] - x, y - opening[1], gourd && !gourd.hatted ? gourd.glow : 0], round, front_: front, brim },
        });
        if (torn >= 1) return;
        if (!torn) return whole(Number(x < SHADY || high < .3));
        if (x < SHADY) whole(-((1 - torn) ** 2));
        draw({ pipeline: 'unravel', mesh: torn_, textures: { picture: sheet.texture, grainMap }, numbers: { ...shared, mouth: [opening[0] - x, opening[1] - y], gone: torn } });
      };
      const wound = (behind: number) => {
        if (coils && coils.out[1] > coils.out[0]) draw({
          pipeline: 'coils', mesh: bands, textures: { grainMap },
          numbers: { mouth: on(...opening), reach: [coils.to[0] - opening[0], coils.to[1] - opening[1]], out: coils.out, wide: coils.wide, winds: coils.winds, before: coils.before, turned: coils.turned, flow: coils.flow, tint: coils.tint, pale: coils.pale, behind, opacity },
        });
      };
      const grass = (depth: Depth) => {
        const stream = REEDS.flatMap((blade) => {
          if (depthOf(blade) !== depth) return [];
          const stand = standsAt(blade, scene.beat, clock, coils);
          return stand ? [...on(stand.x, stand.y), stand.long, blade.wide * stand.long / blade.long, stand.lean, stand.bend, blade.seed, KINDS[blade.kind], stand.light, blade.deep, stand.against, stand.hot] : [];
        });
        // Bits of grass fly up behind whoever has come down there.
        if (depth === 'behind') stream.push(...scene.snips.flatMap(({ x, y, long, wide, lean, bend, seed }) => [...on(x, y), long, wide, lean, bend, seed, KINDS.turf, 0, 0, 0, 0]));
        draw({ pipeline: 'reeds', mesh: reeds, stream: Float32Array.from(stream), textures: { scene: ground, grainMap }, numbers: { opacity } });
      };
      const shine = () => {
        const mark = brush.scaled(1);
        for (const { at, was, trail } of scene.stars) if (trail) mark(was, at, 0, .05, 0xe9b957, trail * opacity);
        draw({ pipeline: 'strokes', ...brush.take(), numbers: { origin: [east, north] }, textures: { grainMap } });
        draw({
          pipeline: 'goldStars', mesh: stars, textures: { grainMap }, numbers: {},
          stream: Float32Array.from(scene.stars.flatMap(({ at, size, own, turn, crumbles }) => [...on(...at), size * look.scale, 0, own, turn, crumbles, opacity])),
        });
      };
      const tie = (cords: readonly Cord[], least: number) => {
        const lengths = (wide: number, shadow: number, [aside, down]: Point) => cords.flatMap(({ path, lies, sinks }) => {
          let along = 0;
          return shadow && !lies ? [] : path.slice(1).flatMap((to, i) => {
            // It leaves each of its spots as the two beside that lie to each other.
            const [before, from, after] = [path[Math.max(0, i - 1)], path[i], path[Math.min(path.length - 1, i + 2)]];
            const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
            along += long;
            return [from[0] + aside, from[1] - down, (to[0] - before[0]) / 6, (to[1] - before[1]) / 6, to[0] + aside, to[1] - down, (after[0] - from[0]) / 6, (after[1] - from[1]) / 6, along - long, long, wide * (shadow ? lies : 1), sinks ? -1 : shadow];
          });
        });
        draw({ pipeline: 'cord', mesh: cord, stream: Float32Array.from([...lengths(CORD * 2.2, 1, [.02, .03]), ...lengths(CORD, 0, [0, 0])]), textures: { grainMap }, numbers: { origin: [east, north], least, opacity } });
      };

      if (coils) draw({
        pipeline: 'shine', mesh: quad, textures: { scene: ground, grainMap },
        numbers: {
          area: rectangleOf(look, GOURD.spot[0] - 5.5, GOURD.spot[1] + 2.2, 16, 4.6), from_: on(...coils.from), reach: [(coils.over[0] - coils.from[0]) * look.scale, (coils.over[1] - coils.from[1]) * look.scale],
          amount: .62 * coils.shines * opacity,
        },
      });
      grass('behind');
      if (scene.glimpse) draw({ pipeline: 'glimpse', mesh: quad, textures: { grainMap }, numbers: { foot: on(DUCKS[0] - .2, 1.45), half_: [3.1 * look.scale, 2. * look.scale], opens: scene.glimpse, opacity } });
      wound(1);
      if (hat?.on === 'tamer') solid(hat, 2, { droop: hat.droop, hidden: hat.hidden });
      if (sleeve && !sleeve.near) drawn(sleeve, 0);
      if (scene.cords.length) tie(scene.cords, NOWHERE);
      if (figure) drawn(figure);
      if (scene.collar.length) tie(scene.collar, least);
      if (scene.stars.length) shine();
      if (gourd) solid(gourd, 0, { shut: Number(gourd.shut), hatted: Number(gourd.hatted), glow: gourd.glow, lamp: gourd.lamp, lift: gourd.lift, swell: gourd.swell, casts: Number(!gourd.hung), least });
      if (figure && gourd?.hung) drawn(figure, 1, 3, [gourd.x - figure.x + gourd.axis[0] * CALABASH.waist[0], figure.high + figure.y - gourd.y - (gourd.high + gourd.axis[2] * CALABASH.waist[0]) * Math.cos(TILT), Math.atan2(gourd.axis[0], gourd.axis[2])]);
      if (figure && gourd && !figure.torn && figure.y > gourd.y + .2) drawn(figure, 1, 1);
      solid(scene.berry, 3, { lamp: coils ? coils.shines * Math.exp(-Math.abs(scene.berry.x - coils.from[0]) * .7) : 0 });
      if (stopper) solid(stopper, 1);
      if (hat?.on === 'tail' || hat?.on === 'beast') solid(hat, 2, { hidden: hat.hidden, casts: 0, least });
      if (figure && (hat?.on === 'tail' || hat?.on === 'beast')) drawn(figure, 1, 2, [hat.x - figure.x, figure.high - hat.high * Math.cos(TILT), Math.atan2(hat.axis[0], hat.axis[2])]);
      grass('before');
      if (sleeve?.near) drawn(sleeve, 0);
      grass('nearest');
      if (hat?.on === 'air') solid(hat, 2);
      wound(0);
    },
  };
}
