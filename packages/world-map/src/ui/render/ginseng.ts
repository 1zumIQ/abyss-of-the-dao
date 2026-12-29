import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { CASTS, GINSENG, PROPS_SHEET, REST_SHEET, RINGS, ROOT_SHEET } from '../art/ginseng';
import { overlap } from '../art/ground';
import { GINSENG_PICTURES } from '../art/pictures';
import { BURSTS, dropOf, roomUnder, type Story } from '../life/ginseng';
import { LEAF, sceneAt, type Bird, type Pot, type Scene, type Shed } from '../life/ginseng-scene';
import { clamp, mix, smooth, TURN } from '../math';
import { createBrush, type Stroke } from './brush';
import { fitted } from './contents';
import type { Mesh, Texture } from './device';
import type { Drawing } from './encounter';
import { areaOf, latest, type Look } from './look';
import { gridOf, QUAD, seedsOf } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';
import type { Draw } from './recorder';

const { bank, land, stone } = GINSENG;
const [ALONG, ACROSS] = [14, 2];
/** Pixels to a map unit from which the shore takes the place of the trees that stand there from afar, from which one can make out who lives there, and from which the tiles around and the small picture of the shore are too soft. */
const [SHORE, FIGURES, LAND, BANK] = [.7, 3, 4.7, 5.6];
/** How much of its light the bank lacks from afar, and between how many pixels to a map unit the sun comes out on it. */
const [SHADE, DULL, BRIGHT] = [1, 7, 20];
/** A piece of the painted land by its north-west corner from the stone and its size, and whether the one lies within the other. */
const placed = ([west, south, east, north]: Extent) => [west - stone[0], north - stone[1], east - west, north - south];
const within = (a: Extent, b: Extent, room: number) => a[0] > b[0] + room && a[1] > b[1] + room && a[2] < b[2] - room && a[3] < b[3] - room;
const CLODS = 34;
/**
 * The puffs of dust: where at the rim of the stone each comes out, how far it goes, how wide it gets, its drawing by row and column, and how late it is. The first rise behind
 * the stone. Of the others the low rolls race away over the ground, full billows roll up after them, and little of it lies before the stone.
 */
const [BEHIND, BEFORE] = [
  [[-1.7, 1.15, -2.3, .25, 5.4, 2, 1, .03], [.15, 1.3, .2, .25, 5, 2, 3, .045], [1.8, 1.1, 2.5, .2, 5.6, 2, 0, .02]],
  [
    [-2.2, .3, -5.3, .25, 9.4, 1, 0, 0], [2.25, .25, 5.7, .15, 9.8, 1, 2, .01], [-2.4, -.2, -2.5, .1, 6.2, 0, 2, .035], [2.5, -.25, 2.7, .05, 6.5, 0, 1, .04],
    [-1.9, -1, -3.9, -.5, 7.2, 1, 1, .02], [1.95, -1.05, 4.2, -.55, 7.5, 1, 3, .025], [-.6, -1.85, -2.2, -.45, 4.4, 1, 0, .015], [.6, -1.9, 2.3, -.4, 4.6, 1, 2, .02], [0, -2, .1, -.35, 4.6, 3, 1, .05],
  ],
];
/** The same for the spray around something that falls into the pool, behind it and before it. */
const [FAR_SPRAY, NEAR_SPRAY] = [
  [[-1, .4, -.8, .5, 3.3, 2, 1, 0], [.2, .5, .1, .8, 3.5, 2, 3, .01], [1.2, .35, .9, .45, 3.2, 2, 0, .015]],
  [[-1.2, -.1, -1.8, .1, 4, 1, 0, 0], [1.25, -.15, 1.9, .05, 4.2, 1, 2, .01], [-.35, -.5, -.3, .05, 2.6, 2, 2, .02], [.5, -.5, .4, .05, 2.5, 2, 1, .025]],
];
/** What makes foam of the colour of dust. */
const FOAM = [1, 1.22, 1.42];
/** How many steps of half a turn there are of the pot. */
const { pot: { views: POTS } } = PROPS_SHEET;
/** Where the soil lies that was pushed up at the near edge of the burrow. It hides where whoever stands in there is cut off. */
const HEAP: Point = [0, -.42];

/** A bird so far off that three strokes are enough for it: two wings and what is between them. */
function fly(mark: Stroke, { at: [x, y], wings, size, way }: Bird) {
  const on = (u: number, v: number): Point => [x + u * size * way, y + v * size];
  mark(on(.04, 0), on(.92, .1 + .62 * wings), .15 * size, .012, 0xb9c9c4, .92, .22 * size, .12);
  mark(on(-.3, -.05), on(.34, .03), .11 * size, .04 * size, 0xdfe6dc, .95, 0, .1);
  mark(on(-.02, 0), on(-.88, .06 + .62 * wings), .16 * size, .012, 0xeef1e6, .95, -.22 * size, .12);
}
/** How far the light of the charm has come up, from the moment in which it holds the stone until it has died away. */
const lightOf = (age: number) => age < 0 ? smooth(1 + age / BURSTS) : Math.exp(-7.5 * age);
/** How much lower the stone looks when it is tipped over to the back, and how far the middle of it lies above its belly in the picture. */
const [TIPPED, MIDDLE] = [.6, .3];
/** One dab for a leaf of the crown that rocks down through the air. */
function flutter(mark: Stroke, { at: [x, y], turn, wide, size }: Shed) {
  const [u, v] = [Math.cos(turn) * size * .8, Math.sin(turn) * size * .8];
  mark([x - u, y - v], [x + u, y + v], (.34 + .4 * wide) * size, .3 * size, wide > .62 ? 0x86a86a : 0x3f6a4a, .96, .2 * size, .2);
}

/** What is drawn for the first time in the middle of the scene, and how often each of it has its turn before that. */
const [LATER, TURNS] = [['root', 'clods', 'fruit', 'rootDust', 'strokes', 'charmFlare'], 60] as const;

/** The flat stone by the forest pool, and who lives under it. */
export function createGinseng({ mesh, quad, show, surroundings: { grainMap } }: Palette, still: boolean, story: () => Story): Drawing {
  const visible = latest((look: Look) => {
    const shore = smooth((look.scale - SHORE) / SHORE);
    if (!shore || !overlap(look.ground, bank)) return undefined;
    const near = smooth((look.scale - FIGURES) / 2);
    const picture = (name: keyof typeof GINSENG_PICTURES) => fitted(GINSENG_PICTURES[name], look.scale, 3);
    return {
      shore, near, far: picture('far'), lie: picture('lie'), rest: picture('rest'), first: picture('first'), later: picture('later'), props: picture('props'), dust: picture('dust'),
      // Close up the middle covers all that is seen.
      ...(look.scale > LAND && !within(look.ground, bank, 7) && { land: picture('land') }), ...(look.scale > BANK && { bank: picture('bank') }),
    };
  });
  const meshes: { blades?: Mesh; clods?: Mesh } = {};
  const puffs = new Map<readonly (readonly number[])[], Mesh>();
  let brush: ReturnType<typeof createBrush> | undefined;
  const brushOf = () => brush ??= createBrush({ mesh }, 128);
  const clodsOf = () => meshes.clods ??= mesh({ row: 'corner', data: QUAD }, seedsOf(CLODS, 77));
  function puffsOf(some: readonly (readonly number[])[]) {
    const own = puffs.get(some) ?? mesh({ row: 'corner', data: QUAD }, { row: 'rootPuff', data: Float32Array.from(some.flat()) });
    puffs.set(some, own);
    return own;
  }
  let rehearsed = 0;
  /**
   * A driver only finishes a shader when something is drawn with it, and holds the picture up for that. So while a reader who has come close still looks around, what
   * comes later is drawn beyond the edge of the picture, one of it in every frame.
   */
  function rehearse(draw: Draw, foot: Point, picture: Texture) {
    const area = [...foot, 1, 1];
    const next = LATER[rehearsed++ % LATER.length];
    if (next === 'root') draw({ pipeline: next, mesh: quad, textures: { picture }, numbers: { foot, unit: 1, high: 0, edge: 1, pose: 0, dim: 0, glow: 0, opacity: 1 } });
    if (next === 'clods') draw({ pipeline: next, mesh: clodsOf(), textures: { picture }, numbers: { foot, age: 0, hard: 1, high: 0, thrown: 0, cell: REST_SHEET.clod.at, sheet: REST_SHEET.size, opacity: 1 } });
    if (next === 'fruit') draw({ pipeline: next, mesh: quad, textures: {}, numbers: { area, roll: 0, deep: 0, opacity: 1 } });
    if (next === 'rootDust') draw({ pipeline: next, mesh: puffsOf(BEFORE), textures: { picture }, numbers: { foot, age: .1, hard: 1, other: 0, lasts: 1, large: 1, tint: FOAM, opacity: 1 } });
    if (next === 'strokes') {
      brushOf().scaled(1)([0, 0], [1, 1], 1, 1, 0);
      draw({ pipeline: next, ...brushOf().take(), numbers: { origin: foot }, textures: { grainMap } });
    }
    if (next === 'charmFlare') draw({ pipeline: next, mesh: quad, textures: { grainMap }, numbers: { area, age: 0, opacity: 1 } });
  }
  /** How far the stone hangs over to the finger that holds it, in map units, and how far the spirit has noticed that somebody is there. */
  let [hangs, alert]: [Point, number] = [[0, 0], 0];

  return {
    draws: ['shore', 'root', 'rootLeaves', 'thing', 'fruit', 'rootDust', 'clods', 'charmFlare', 'strokes'],
    asleep(look) {
      const seen = visible(look);
      if (!seen) return [];
      const { far, lie, land: around, bank: middle, rest, props } = seen;
      return [far, lie, ...(seen.near ? [rest] : []), ...(middle ? [middle] : []), ...(around ? [around] : []), ...(seen.near && story().turn === 3 ? [props] : [])];
    },
    needs({ look, awake }, stays) {
      const seen = visible(look);
      if (!seen?.near || (!stays && awake.ginseng === undefined)) return undefined;
      const { turn, lifts } = story();
      const lift = lifts.at(-1);
      // What the next lift takes comes in the silence after the drop, for nobody notices if time waits there.
      const silent = lift?.let !== undefined && (awake.ginseng ?? 0) > lift.let + dropOf(lift).quiet - .15;
      const now = !lift || silent ? turn : lift.turn;
      return { pictures: [seen.far, seen.rest, seen.first, seen.dust, ...(now ? [seen.later] : []), ...(now > 1 || turn > 1 ? [seen.props] : [])], waits: true };
    },
    paint(draw, { look, now, clock, seconds, pointer, pointed, held, awake: { ginseng: since } }) {
      const seen = visible(look);
      const lie = seen && show(seen.lie, now);
      if (!lie) return;
      const [east, north] = look.on(stone);
      const { scale } = look;
      const on = ([x, y]: Point): Point => [east + x * scale, north + y * scale];
      const things = seen.near ? show(seen.rest, now) : undefined;
      const near = pointed === 'ginseng' || (held && pointer && Math.hypot(pointer[0] - stone[0], 1.6 * (pointer[1] - stone[1])) < 3.6);
      alert = mix(alert, Number(near), 1 - Math.exp(-seconds * (near ? 22 : 5)));
      const scene: Scene = sceneAt(since === undefined ? { turn: story().turn, lifts: [] } : story(), since ?? 0, still ? 0 : clock, still ? 0 : alert);
      const { root, leaves, pot, charm, hands, berries } = scene;
      // A finger that trembles or wanders takes it along a little, and it is back over its place before it comes down.
      const grips = held && pointer && scene.slab?.held;
      const [aside, up] = grips ? [clamp((pointer[0] - stone[0]) * .13, -.55, .55), clamp((pointer[1] - stone[1]) * .05, -.2, .3)] : [0, 0];
      const follows = 1 - Math.exp(-seconds * 13);
      hangs = [mix(hangs[0], aside, follows), mix(hangs[1], up, follows)];
      const slab = scene.slab && { ...scene.slab, at: [scene.slab.at[0] + hangs[0], scene.slab.at[1] + hangs[1]] as const, lean: scene.slab.lean + .09 * hangs[0] };

      const casts = new Float32Array(CASTS * 4);
      if (things) {
        const high = slab ? slab.at[1] : 40;
        // The higher it hangs the softer its shadow, and the farther from it to the right. The leaves under it have the one of the root.
        const all = [
          [(slab?.at[0] ?? 0) + .14 * high + .12, -.1 - .055 * high, 2.75 + .1 * high, clamp(.62 - .036 * high, 0)],
          root ? [root.at[0] + .28, root.at[1] - .04, 1.15, .55 * smooth(1 + root.high / 1.4) * smooth(1 - root.high / 2.6)] : [3.3, -.72, 1.35, .22 * leaves.reduce((sum, { out = 0 }) => sum + out, 0)],
          pot && pot.at[0] < -2 ? [pot.at[0] + .2, -.45, 1.5, .5 * smooth(1.6 - pot.at[1] / 2)] : [0, 0, 1, 0],
          ...scene.loose.map(({ at: [x, y], ground: low }) => [x + .05 + .3 * (y - low), low - .02 - .05 * (y - low), .34 + .1 * (y - low), .62 * smooth(1.4 - (y - low) / 1.6)]),
          ...berries.slice(-2).map(({ at, ground: low, deep }) => [at[0] + .3 * (at[1] - low), low - .1, .34, .5 * smooth(1.6 - (at[1] - low) / 2) * (1 - clamp(deep * 5))]),
        ];
        all.forEach((one, i) => { casts.set(one, i * 4); });
      }
      const rings = new Float32Array(RINGS * 4);
      scene.rings.slice(-RINGS).forEach(({ at, hard, age }, i) => { rings.set([...at, age, hard], i * 4); });
      const shade = SHADE * smooth((BRIGHT - scale) / (BRIGHT - DULL));
      let opacity = 0;
      // From the small one to the finest, each over the one before as soon as it is there.
      for (const [picture, ground, soft] of [[seen.far, bank, 10], [seen.land, land, 5], [seen.bank, bank, 6]] as const) {
        const paint = picture && show(picture, now);
        if (!paint) continue;
        const shown = seen.shore * paintOpacity(now - Math.max(paint.since, lie.since));
        opacity = Math.max(opacity, shown);
        draw({
          pipeline: 'shore', mesh: quad, textures: { picture: paint.texture, home: lie.texture, grainMap },
          numbers: {
            area: areaOf(look, ground), opacity: shown, land: placed(ground), soft, only: Number(picture === seen.far), shade, casts, rings, shiver: scene.shiver, crown: scene.crown, thud: scene.thud ? [scene.thud.age, scene.thud.hard] : [-1, 0], flash: scene.flash ? [...scene.flash.at, lightOf(scene.flash.age)] : [0, 0, 0],
          },
        });
      }
      if (!opacity) return;
      if (!things) return;

      if (rehearsed < TURNS * LATER.length && (seen.near === 1 || since !== undefined)) rehearse(draw, [9 * look.width, 0], things.texture);
      const shown = seen.near * opacity * paintOpacity(now - things.since);
      const light = scene.flash ? lightOf(scene.flash.age) : 0;
      const thing = (from: 'rest' | 'props', cell: readonly number[], held: readonly number[], at: Point, turn: number, { fine = 1, cover = 1, ...more }: Partial<Record<'fine' | 'cover' | 'tall' | 'burnt' | 'bow' | 'glow' | 'sunk', number>> = {}) => {
        const picture = from === 'rest' ? things : show(seen.props, now);
        const { size, scale: sheet } = from === 'rest' ? REST_SHEET : PROPS_SHEET;
        if (!picture) return;
        draw({
          pipeline: 'thing', mesh: quad, textures: { picture: picture.texture },
          numbers: { at: on(at), unit: scale / sheet / fine, cell, sheet: size, held, turn: [Math.cos(turn), Math.sin(turn)], shade, tall: 1, burnt: 0, bow: 0, glow: 0, sunk: 0, ...more, opacity: shown * cover },
        });
      };
      const foliage = () => {
        if (!leaves.length) return;
        meshes.blades ??= mesh({ row: 'corner', data: gridOf(ALONG, ACROSS) }, { row: 'rootLeaf' });
        const stream = Float32Array.from(leaves.flatMap(({ base, angle, bend, wide, long }, i) => [...on(base), angle, bend, long * LEAF * scale, .7 * wide * long * scale, i, shown]));
        draw({ pipeline: 'rootLeaves', mesh: meshes.blades, stream, textures: { picture: things.texture }, numbers: { cell: REST_SHEET.leaf.at, sheet: REST_SHEET.size } });
      };
      const kettle = ({ at, turn, sunk = 0 }: Pot) => {
        const { at: [left, top, wide, high], held } = PROPS_SHEET.pot;
        const step = TURN / 2 / (POTS - 1);
        const view = Math.round(clamp(turn / step, 0, POTS - 1));
        thing('props', [left + view * wide, top, wide, high], held, at, turn - view * step, { sunk, glow: -.9 * light });
      };
      const clods = () => {
        for (const { at: [, high], hard, age } of scene.crumbs) {
          draw({
            pipeline: 'clods', mesh: clodsOf(), textures: { picture: things.texture },
            numbers: { foot: [east, north], age, hard, high, thrown: Number(high === 0), cell: REST_SHEET.clod.at, sheet: REST_SHEET.size, opacity: shown },
          });
        }
      };
      const billows = (some: readonly (readonly number[])[], [x, y]: Point, more: Readonly<Record<'age' | 'hard' | 'lasts' | 'large', number>> & Readonly<{ tint?: readonly number[] }>) => {
        const picture = show(seen.dust, now);
        if (!picture) return;
        draw({ pipeline: 'rootDust', mesh: puffsOf(some), textures: { picture: picture.texture }, numbers: { foot: on([x, y]), other: story().turn, tint: [1, 1, 1], ...more, opacity: shown } });
      };
      const dust = (some: readonly (readonly number[])[]) => { for (const { at, hard, age } of scene.dust) billows(some, at, { age, hard, lasts: .62 + .72 * hard, large: 1 }); };
      const spray = (some: readonly (readonly number[])[]) => { for (const { at, hard, age } of scene.spray) billows(some, at, { age, hard: 1, lasts: .34 + .12 * hard, large: .52 * hard ** 1.3, tint: FOAM }); };
      const heap = () => { if (isUp) thing('rest', REST_SHEET.heap.at, REST_SHEET.heap.held, HEAP, 0); };
      const figure = () => {
        if (!root) return;
        const most = ROOT_SHEET.grid[0] * ROOT_SHEET.grid[1];
        const sheet = show(root.drawing < most ? seen.first : seen.later, now);
        if (!sheet) return;
        // The lower the stone hangs over it the darker it gets.
        const dim = .28 * smooth((7.4 - roomUnder(slab, -root.at[1])) / 5);
        draw({
          pipeline: 'root', mesh: quad, textures: { picture: sheet.texture },
          numbers: { foot: on(root.at), unit: scale / ROOT_SHEET.scale, high: root.high * ROOT_SHEET.scale, edge: clamp(1 + root.at[1]), pose: root.drawing % most, dim, glow: light, opacity: shown },
        });
      };
      const flat = () => {
        if (!slab) return;
        const { at: [x, y], lean, view, tipped = 0 } = slab;
        if (view !== undefined) {
          const { at: [left, top, wide, high], held, columns } = PROPS_SHEET.slab;
          thing('props', [left + view % columns * wide, top + Math.floor(view / columns) * high, wide, high], held, slab.at, 0, { glow: light });
          return;
        }
        // Between lying flat and being tipped over one drawing of it is pressed into the outline of the other, and that comes over it.
        const { slab: flat_, lid } = REST_SHEET;
        const middle = y + MIDDLE * (1 - tipped);
        if (tipped < 1) thing('rest', flat_.at, flat_.held, [x, middle - MIDDLE * mix(1, TIPPED, tipped)], -lean, { tall: mix(1, TIPPED, tipped), glow: light });
        if (tipped > 0) thing('rest', lid.at, lid.held, [x, middle], -lean, { tall: mix(1 / TIPPED, 1, tipped), cover: smooth(1.3 * tipped - .1), glow: light });
      };

      const strokes = (paint: (mark: Stroke) => void) => {
        paint(brushOf().scaled(1, shown));
        draw({ pipeline: 'strokes', ...brushOf().take(), numbers: { origin: [east, north] }, textures: { grainMap } });
      };
      if (scene.birds.length) strokes((mark) => { for (const bird of scene.birds) fly(mark, bird); });

      const fruit = ({ at, roll, deep, size = 1, painted }: Scene['berries'][number]) => {
        if (painted) return;
        const [x, y] = on(at);
        const half = .27 * 1.25 * size * scale;
        draw({ pipeline: 'fruit', mesh: quad, textures: {}, numbers: { area: [x - half, y - half, 2 * half, 2 * half], roll, deep, opacity: shown } });
      };
      const paper = () => { if (charm) thing('props', PROPS_SHEET.charm.at, PROPS_SHEET.charm.held, charm.at, -charm.lean, { fine: 1.7, burnt: charm.burnt, bow: charm.bow }); };
      const isUp = !slab || slab.at[1] > .3;
      const elsewhere = pot && Math.abs(pot.at[0]) > 2;
      scene.loose.forEach(({ at, turn }, i) => {
        const { at: [left, top, wide, high], held } = REST_SHEET.loose;
        thing('rest', [left + i * wide, top, wide, high], held, at, turn, { fine: 2 });
      });
      spray(FAR_SPRAY);
      if (pot && elsewhere) kettle(pot);
      dust(BEHIND);
      if (!isUp) foliage();
      clods();
      // Who stands in the burrow is behind the soil at its edge, and who has stepped out of it before that.
      const inside = root && root.at[1] > -.5;
      if (charm?.behind) paper();
      for (const berry of berries) if (berry.behind) fruit(berry);
      if (!inside) heap();
      figure();
      if (isUp) foliage();
      if (scene.bump) thing('rest', REST_SHEET.bump.at, REST_SHEET.bump.held, scene.bump.at, -scene.bump.lean, { fine: 1.75 });
      if (inside) heap();
      if (pot && !elsewhere) kettle(pot);
      if (!charm?.behind) paper();
      if (hands) {
        const { at: [left, top, wide, high], held, columns } = PROPS_SHEET.hands;
        thing('props', [left + hands.cell % columns * wide, top + Math.floor(hands.cell / columns) * high, wide, high], held, hands.at, 0);
      }
      flat();
      for (const berry of berries) if (!berry.behind) fruit(berry);
      spray(NEAR_SPRAY);
      if (scene.drips.length) strokes((mark) => { for (const { from, to, wide } of scene.drips) mark(from, to, .4 * wide, wide, 0xe9f7f0, .92, 0, .45); });
      if (scene.shed.length) strokes((mark) => { for (const leaf of scene.shed) flutter(mark, leaf); });
      if (scene.sparks.length) strokes((mark) => { for (const { at: [x, y], size, heat } of scene.sparks) mark([x, y], [x + .3 * size, y + size], .5 * size, .1 * size, heat > .5 ? 0xffc65a : heat > .2 ? 0xd9602a : 0x2c2622, Math.min(1, heat * 3 + .3)); });
      if (scene.flash) {
        const { at: [x, y], age } = scene.flash;
        const [wide, high] = [26 * scale, 16 * scale];
        draw({ pipeline: 'charmFlare', mesh: quad, textures: { grainMap }, numbers: { area: [east + x * scale - wide * .5, north + y * scale - high * .5, wide, high], age, opacity: shown } });
      }
      dust(BEFORE);
    },
  };
}
