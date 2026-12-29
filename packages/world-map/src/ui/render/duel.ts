import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { ARMS, BARE, DUEL, DUSK, HEAP } from '../art/duel';
import { overlap } from '../art/ground';
import { DUEL_PICTURES } from '../art/pictures';
import {
  AHEAD, beatenAt, BLAST, BURIED, CLASH_KINDS, CLASHES, DUEL_COURSE, DUEL_TIME, frontAt, glintAt, GOLD, goldAt, GOLDEN, HOLDS, isBare, isOut, landsAt, LANE, MOST_LIGHTS, NEAREST, quivers, RANK_TIME, ranksOf, RINGS, RUSHES, setsOutAt, shownAt, shudderAt, STANDS, STEEL, steelAt, STRUCK_OUT, sunkenAt, tearsAt, turnedAt, VOLLEYS, type Pose, type Rank, type SteelId,
} from '../life/duel';
import { chance, clamp, mix, smooth, TURN } from '../math';
import { fitted } from './contents';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf, latest, scaleOver, type Look } from './look';
import { gridOf, joined, QUAD, seedsOf } from './meshes';
import type { Palette } from './painter';
import { lengthOf } from './pipelines';

const FRAME = 1 / 60;
/** So long after a sword has hit it a ring is gone. */
const SNUFFED = .36;
/** How far the wind carries the sand before that stops, in 亿里. */
const CARRIED = 46;
const [SPARKS, GRAINS, WISPS, EXCHANGES, SETTLES] = [110, 1840, 34, 12, 15];

/** When the camera is nearest: on an upright phone as the two great weapons meet, on a wide stage as the last blade is sent home. */
const NEARS = [DUEL_TIME.meets, DUEL_TIME.swat] as const;
/** In so many directions from the sun it is worked out how much of its light gets through the gears. */
const RAYS = 512;

/** The ground on which the light on the great blade can fall. */
const BLADE: Extent = [HEAP[0] - 86, HEAP[1] - 12, HEAP[0] - 62, HEAP[1] + 24];
const headed = (angle: number): Point => [Math.cos(angle), Math.sin(angle)];
/** Where a sword enters the ground, and which way that is, in radians. */
function rootOf(id: SteelId) {
  const [east, up, tip, length, buried] = STANDS[id];
  const down = tip * TURN / 360;
  const [x, y] = headed(down);
  const far = AHEAD * length - buried;
  return { at: [east + x * far, up + y * far] as Point, down };
}
/** A strip from its middle, half its width and what is known of it at every spot. Its first and its last corner stand twice, which parts it from its neighbours. */
function stripOf(spots: readonly Readonly<{ at: Point; half: Point; rest: readonly number[] }>[]) {
  const corners = spots.flatMap(({ at, half, rest }) => [-1, 1].map((side) => [...at, ...half, side, ...rest]));
  return [corners[0], ...corners, corners[corners.length - 1]].flat();
}
/** The strips behind all weapons, each laid out along the way that it takes. */
function wakesOf() {
  // The rusty one leaps out of the sand and leaves only that behind it.
  const strips = RUSHES.filter(({ id }) => id !== 'rusty').map(({ id, gold, from, until, at }, index) => {
    const wide = id === 'king' ? 2.4 : id === 'great' ? 1.5 : gold ? 1.7 : 1.2;
    // Which of the strokes on the sheet it is. By day a broad one would look like glass, and fine strands do not.
    const stroke = id === 'late' || id === 'great' ? 3 : gold ? [1, 4, 2, 6][index % 4] : [5, 1, 3][index % 3];
    // Those that only defend leave less behind them than what they meet.
    const code = Number(gold) + .49 * (!gold && until < DUEL_TIME.counter ? .62 : 1);
    const times = Array.from({ length: 41 }, (_, i) => mix(from, until, i / 40));
    const way = times.map(at);
    let far = 0;
    const gone = way.map(({ east, up }, i) => { const last = way[Math.max(0, i - 1)]; return far += Math.hypot(east - last.east, up - last.up); });
    return stripOf(times.map((time, i) => {
      const [{ east, up, near }, last, next] = [way[i], way[Math.max(0, i - 1)], way[Math.min(40, i + 1)]];
      // It runs out in a point where the weapon comes to a stand.
      const half = wide * near * smooth((far - gone[i]) / 14) / (Math.hypot(next.east - last.east, next.up - last.up) || 1);
      return { at: [east, up], half: [(last.up - next.up) * half, (next.east - last.east) * half], rest: [time, 1000 * stroke + gone[i], code] };
    }));
  });
  // The rusty one swings twice, up to the blow and on after it. Its point draws the outer edge of each crescent.
  for (const [from, until] of [[DUEL_TIME.swat - .09, DUEL_TIME.swat], [DUEL_TIME.lets, DUEL_TIME.lets + .24]]) {
    let [swept, last] = [0, steelAt('rusty', from).tip];
    strips.push(stripOf(Array.from({ length: 49 }, (_, i) => {
      const time = mix(from, until - 1e-4, i / 48);
      const { east, up, tip, near } = steelAt('rusty', time);
      const [x, y] = headed(tip);
      const [inner, outer] = [.28, AHEAD].map((share) => share * STANDS.rusty[3] * near);
      swept += Math.abs(tip - last) * outer;
      last = tip;
      return { at: [east + x * (inner + outer) / 2, up + y * (inner + outer) / 2], half: [x * (outer - inner) / 2, y * (outer - inner) / 2], rest: [time, 1000 + swept, -.49] };
    })));
  }
  return joined(strips);
}

/** The far strokes of gold and silver and the glints where they meet, three rows for each time that they do. */
function exchangesOf() {
  const [x, y] = headed(38 * TURN / 360);
  // Some of the silver ones strike out a ring.
  const hits = STRUCK_OUT.map((ring) => {
    const [east, up, , , , shuts] = RINGS[ring];
    return [east - 62 * x, up - 62 * y, east, up, shuts - SNUFFED, .32, 1, 2.6, 0, 0, east, up, shuts - SNUFFED, 0, 2, 2.2];
  });
  return joined([...hits, ...Array.from({ length: EXCHANGES }, (_, i) => {
    const luck = (key: number) => chance(i, key, 47);
    const at = mix(7.35, 8.8, (i + luck(1)) / EXCHANGES);
    const [far, aside] = [frontAt(at) + 9 * (luck(2) - .5), (luck(3) - .5) * mix(70, 96, luck(4))];
    const meets: Point = [far * x - aside * y + 4, far * y + aside * x + 6];
    const [east, up] = RINGS[Math.floor(luck(5) * (RINGS.length - 1))];
    const size = mix(.7, 1.5, luck(6) ** 2);
    const from: Point = [meets[0] - x * mix(46, 80, luck(7)), meets[1] - y * mix(46, 80, luck(7))];
    return [east, up, ...meets, at, .30, 0, size, ...from, ...meets, at, .24, 1, size, ...from, ...meets, at, 0, 2, size];
  })]);
}

/** The painted forms of dust: bursts, jets of sand and pieces of a rolling front, by the first of four. Two of the bursts and of the jets lean to one side. */
const FORMS = { burst: 0, jet: 4, front: 8 } as const;

/** Few large masses carry the eruption of the field, from the west to the east, with some high jets before them: where each foot stands, half its width, how long after the first it comes, how long it lasts and to which side it leans. */
const ERUPTION: readonly (readonly [sort: keyof typeof FORMS, east: number, up: number, half: number, after: number, lasts: number, leans: number])[] = [
  ['burst', -113, -16, 21, 0, 1.32, 1], ['burst', -96, -5, 17, .1, 1.12, 0], ['burst', -112, -47, 27, .04, 1.39, 1], ['burst', -86, -36, 22, .13, 1.25, 1], ['front', -88, -66, 30, .1, 1.45, 0],
  ['burst', -60, -52, 27, .2, 1.32, 1], ['front', -38, -66, 25, .28, 1.32, 0], ['burst', -2, -68, 20, .36, 1.19, 0], ['front', 36, -66, 18, .46, 1.12, 0],
  ['jet', -104, -20, 11, .03, .79, 1], ['jet', -88, -8, 9, .12, .73, 1], ['jet', -100, -52, 14, .06, .86, 1], ['jet', -78, -44, 12, .15, .79, 1], ['jet', -72, -66, 14, .16, .86, 0], ['jet', -50, -50, 12, .22, .79, 1],
  ['jet', -30, -64, 12, .3, .79, 1], ['jet', -14, -66, 9, .35, .73, 0], ['jet', 18, -66, 9, .42, .73, 1], ['jet', 52, -64, 8, .5, .66, 1],
];

/** All dust of the scene, in the order in which it comes up. */
function dustOf(ranks: readonly Rank[]) {
  const all: number[][] = [];
  /** `leans` is below 0 to the left, above 0 to the right, and 0 to both sides, and `thick` how much of it hides what is behind. */
  const rise = (sort: keyof typeof FORMS, at: Point, half: number, begins: number, lasts: number, leans = 0, thick = 1) => {
    const luck = (key: number) => chance(all.length, key);
    // One after the other, or two of the same form would stand side by side.
    const next = all.length % 4;
    const second = next % 2 === 1;
    const leaning = sort !== 'front' && leans !== 0;
    const form = FORMS[sort] + (sort === 'front' ? next : Number(second) + (leaning ? 0 : 2));
    const turned = leaning ? second === leans < 0 : luck(29) < .5;
    all.push([...at, half, begins, lasts, luck(19), form, turned ? -thick : thick]);
  };
  for (const [index, id] of STEEL.entries()) {
    const { at: [east, up], down } = rootOf(id);
    const luck = (i: number, key: number) => chance(i, index, key);
    const size = STANDS[id][3] / 7;
    const [tears, lands] = [tearsAt(id), landsAt(id)];
    const leans = -Math.cos(down);
    // It stirs in the shaken ground, and then the blade is out.
    if (id !== 'rusty') for (let i = 0; i < 3; i += 1) rise('burst', [east + (luck(i, 3) - .5) * size * 1.6, up - .6], size * mix(.8, 1.2, luck(i, 4)), mix(tears - .62, tears - .12, i / 3), .7);
    if (id === 'rusty') rise('jet', [east - 1, up - 2], 11, tears + .05, 1.2, 1);
    rise('burst', [east, up - 1.2], size * 3, tears - .01, 1.5, leans);
    rise('burst', [east, up - 1], size * 2.4, tears + .05, 1.2);
    rise('burst', [east, up - .8], size * 2.5, lands - .02, 1.4);
  }
  // The spear drives into the top of the heap.
  rise('burst', [2.5, 1], 6.5, 6.84, 1.2);
  rise('jet', [2.5, 1], 5, 6.84, .8);
  for (const { sticks } of Object.values(VOLLEYS)) {
    if (!sticks) continue;
    const { at: [east, up], from, until } = sticks;
    rise('burst', [east - 1, up - 2], 14, from - .02, 1.6, -1);
    rise('jet', [east, up - 1], 8, from - .02, 1, -1);
    rise('burst', [east, up - 2], 11, until, 1.4, 1);
  }
  for (const [sort, east, up, half, after, lasts, leans] of ERUPTION) rise(sort, [east, up], half, DUEL_TIME.counter + after, lasts, leans);
  for (const { from: [east, up], long, goes } of ranks.filter(({ long }) => long > 17)) rise('burst', [east, up - 1], long * .5, goes + RANK_TIME.falls - .02, .9, 0, .8);
  // As the ranks come down, dust rolls over the field in one wave from the back to the front.
  for (let i = 0; i < SETTLES; i += 1) {
    const luck = (key: number) => chance(i, key, 71);
    const deep = (i + .5) / SETTLES;
    const [east, up] = [mix(mix(-112, -122, deep), mix(-34, 60, deep), (i * .618) % 1), mix(-14, -66, deep)];
    rise('front', [east, up], mix(15, 27, deep) * mix(.85, 1.15, luck(1)), mix(DUEL_TIME.homeward, DUEL_TIME.home, deep * .8 + .1) + RANK_TIME.falls + .2, mix(1.3, 1.7, luck(2)), 0, .5);
  }
  return joined(all.sort((a, b) => a[3] - b[3]));
}

/** Sand in the air, in the streaks in which the wind left it: where each grain hangs, half its width and a number of its own. Whole wisps of it come first, with half their length below 0 instead. */
function sandOf() {
  const each = GRAINS / 46;
  const wisps = Array.from({ length: WISPS }, (_, i) => { const luck = (key: number) => chance(i, key, 61); return [mix(-122, 118, luck(1)), mix(-58, 84, luck(2)), -mix(13, 34, luck(3)), luck(4)]; });
  const grains = Float32Array.from({ length: GRAINS * 4 }, (_, index) => {
    const [i, part] = [Math.floor(index / 4), index % 4];
    const streak = Math.floor(i / each);
    const [of, own] = [(key: number) => chance(streak, key, 53), (key: number) => chance(i, key, 59)];
    if (part === 2) return .05 + .15 * own(3) ** 3 + (own(4) < .035 ? .09 : 0);
    if (part === 3) return own(5);
    const [along, long, wave] = [own(1) - .5, mix(24, 78, of(3)), mix(.6, 3.6, of(4))];
    const aside = (own(2) + own(6) + own(7) - 1.5) * mix(1.2, 5.5, of(5)) + wave * Math.sin(along * mix(4, 9, of(6)) + TURN * of(7));
    // The wind came from the west and sank a little.
    return part === 0 ? mix(-128, 128, of(1)) + long * along * .988 + aside * .156 : mix(-64, 88, of(2)) - long * along * .156 + aside * .988;
  });
  return Float32Array.from([...wisps.flat(), ...grains]);
}

export function createDuel(palette: Palette): Drawing {
  const { mesh, quad, rectangle, surroundings, show } = palette;
  /** All of them as fine as they show at the nearest that the camera and the weapons come, or some would be loaded once more in the middle of the fight. */
  const pictures = latest((look: Look) => {
    const { dusk, shafts, clouds, strokes, arms, relief, dust, bare } = DUEL_PICTURES;
    const scale = Math.max(look.scale, ...NEARS.map((since) => scaleOver(look, DUEL_COURSE.shot.view(since, look.width / look.height).bounds)));
    return [fitted(dusk, scale, 2), shafts, fitted(clouds, scale, 2), strokes, fitted(arms, scale * NEAREST, 1), fitted(relief, scale * NEAREST, 1), fitted(dust, scale, 1), bare] as const;
  });
  const attention = createEased();
  const corner = { row: 'corner', data: QUAD } as const;
  const [armory, gates, sparks] = [mesh(corner, { row: 'arm' }), mesh(corner, { row: 'gate' }), mesh(corner, seedsOf(SPARKS, 67))];
  const rows = new Float32Array((STEEL.length + GOLD.length) * lengthOf('arm'));
  const rings = new Float32Array(RINGS.length * lengthOf('gate'));
  /** What is laid out once for the whole scene. A map on which nobody wakes it does without. */
  const made = latest((_: typeof palette) => {
    const ranks = ranksOf();
    return {
      wakes: mesh({ row: 'ribbon', data: wakesOf() }), ranks: mesh(corner, { row: 'rank', data: joined(ranks.map(({ from, to, long, far, comes, goes, luck, bends }) => [...from, long, far, comes, goes, ...to, ...luck, bends])) }),
      rays: mesh({ row: 'corner', data: gridOf(RAYS, 2) }), dust: mesh(corner, { row: 'billow', data: dustOf(ranks) }), exchanges: mesh(corner, { row: 'exchange', data: exchangesOf() }), grains: mesh(corner, { row: 'seed', data: sandOf() }),
    };
  });

  /** What shines over the canyon at a moment besides the red light: whatever has just been struck, and the rings. */
  function lightsAt(since: number) {
    const [lights, hues] = [new Float32Array(MOST_LIGHTS * 4), new Float32Array(MOST_LIGHTS * 4)];
    let end = 0;
    const shine = (row: readonly number[], hue: readonly number[]) => { lights.set(row, end); hues.set(hue, end); end += 4; };
    for (const [, at, east, up, , hard, [slides, dx, dy] = [0, 0, 0]] of CLASHES) {
      const age = since - at;
      const slid = slides ? clamp((age - HOLDS.slides) / slides) : 0;
      if (age <= 0 || age > 1.1 + slides) continue;
      const strong = smooth(age / .07) * Math.exp(-4.2 * Math.max(0, age - .14 - slides));
      shine([east + dx * slid, up + dy * slid, 14 * hard, 1.25 * hard * strong], [1, .80, .56, .10]);
      // The blow of the two great ones is seen on every edge of the canyon.
      if (at === DUEL_TIME.meets) shine([east, up, 62, .85 * smooth(age / .07) * Math.exp(-4.2 * Math.max(0, since - DUEL_TIME.parts))], [1, .76, .48, 0]);
    }
    for (const [i, [east, up, across, far]] of RINGS.entries()) {
      const { open, shot } = ringAt(i, since);
      if (open > 0) shine([east, up, across * 2.1, (.42 + .30 * Math.exp(-3 * shot)) * Math.min(1, open) * (1 - .5 * far)], [1, .62, .22, 1]);
    }
    return { lights, hues };
  }

  /** How a ring stands at a moment: how far open, how far something bulges it out, how long ago it let something go, and how far all that has shaken it so far has driven its ripples on. */
  function ringAt(index: number, since: number) {
    const [, , , , opens, shuts] = RINGS[index];
    const grown = clamp((since - opens) / .62);
    // It opens a little too far and swings back, and shuts faster than it came.
    const open = (1 - (1 - grown) ** 3 + .16 * Math.sin(Math.PI * grown) * grown) * (1 - smooth((since - shuts + .34) / .34)) * (index === RINGS.length - 1 ? mix(1, .72, smooth((since - 10.7) / .8)) : 1);
    let [shot, bulge, driven] = [9, 0, 0];
    const drives = (age: number) => { if (age >= 0) { shot = Math.min(shot, age); driven += 1.8 * (1 - Math.exp(-1.6 * age)); } };
    // The blast of the two great weapons shakes all of them as it comes by.
    const [east, up] = RINGS[index];
    drives(since - DUEL_TIME.parts - Math.hypot(east - LANE.through[0], up - LANE.through[1]) / 190);
    if (STRUCK_OUT.includes(index)) drives(since - shuts + SNUFFED);
    for (const { ring, shows, shoots } of Object.values(VOLLEYS)) {
      if (ring !== index || since < shows) continue;
      drives(since - shoots);
      bulge = Math.max(bulge, smooth((since - shows) / .35) * (1 - smooth((since - shoots - .12) / .4)));
    }
    // The last one swallows what falls into it.
    const swallows = since - DUEL_TIME.falls;
    if (index === RINGS.length - 1 && swallows >= 0) { drives(swallows); bulge = -.9 * smooth(swallows / .08) * (1 - smooth((swallows - .1) / .2)); }
    return { open, shot, bulge, driven };
  }
  function ringsAt(since: number) {
    let end = 0;
    for (const [i, [east, up, across, far, , , faces]] of RINGS.entries()) {
      const { open, shot, bulge, driven } = ringAt(i, since);
      if (open <= 0) continue;
      rings.set([east, up, across, far, faces * TURN / 360, open, bulge, shot, chance(i, 23), driven], end);
      end += lengthOf('gate');
    }
    return rings.subarray(0, end);
  }

  /** One that sticks in the ground swings about the spot where it enters that, so far below its middle. */
  const swung = (pose: Pose, below: number, by: number): Pose => { const [x, y] = headed(pose.tip); return { ...pose, east: pose.east + y * below * by, up: pose.up - x * below * by, tip: pose.tip + by }; };

  /** The weapons that are out of the ground or out of their rings, one after the other. */
  function armsAt(since: number) {
    let end = 0;
    const lay = ({ east, up, tip, roll, lean, near }: Pose, length: number, cell: readonly number[], ring: readonly number[], far: number, shown: number, gold: number) => {
      rows.set([east, up, tip, roll, lean, ARMS.rim + (1 - AHEAD) * length, far, shown, ...cell, ...ring, gold, near], end);
      end += lengthOf('arm');
    };
    for (const id of GOLD) {
      if (!isOut(id, since)) continue;
      const { like, ring, flight, shows, sticks } = VOLLEYS[id];
      const [east, up, , , , , faces] = RINGS[ring];
      const heat = clamp(1.05 - Math.max(0, since - shows) * .2, .3);
      const pose = goldAt(id, since);
      const stuck = sticks !== undefined && since > sticks.from - FRAME && since < sticks.until;
      const beaten = beatenAt(id, since);
      // It loses its glow as it sticks there, and once more when it is beaten. Then it comes down behind the heap.
      const where = stuck ? [...sticks.at, sticks.down + TURN / 2, .001 + .08 * smooth((since - sticks.from) / 1.2)] : beaten > 0 ? [0, 0, 0, beaten > .5 ? -1 : -.5 * smooth(beaten / .12)] : [east, up, (id === 'late' ? flight[0][3] : faces) * TURN / 360, heat];
      lay(stuck ? swung(pose, (AHEAD - BURIED) * GOLDEN[like], quivers(since - sticks.from)) : pose, GOLDEN[like], ARMS.cells[like], where, 0, 1, 1);
    }
    for (const id of STEEL) {
      const shown = shownAt(id, since);
      if (shown === 0) continue;
      const shakes = shudderAt(id, since);
      // It only takes on the light of the open air once it has left the ground.
      const free = smooth((since - tearsAt(id)) / .45) * smooth((landsAt(id) + .1 - since) / .3);
      const pose = steelAt(id, since);
      const { at, down } = rootOf(id);
      const [x, y] = headed(down);
      const reach = AHEAD * STANDS[id][3];
      const [px, py] = headed(pose.tip);
      // As long as its point is in the ground, what is below that is not seen.
      const rooted = (pose.east + px * reach - at[0]) * x + (pose.up + py * reach - at[1]) * y > 0 && Math.cos(pose.tip - down) > .96;
      const [aside, turn] = [Math.sin(since * 97 + 9 * chance(STANDS[id][0], 1)) * .34 * shakes, Math.sin(since * 83 + 9 * chance(STANDS[id][1], 2)) * .045 * shakes];
      const swings = swung(pose, reach - STANDS[id][4], quivers(since - landsAt(id)));
      // While it waits in the air it breathes.
      const waits = smooth((since - tearsAt(id) - .7) / .5) * smooth((setsOutAt(id) - since) / .3);
      const [bobs, nods] = [waits * .9 * Math.sin(1.9 * since + STANDS[id][0]), waits * .03 * Math.sin(1.3 * since + STANDS[id][1])];
      lay({ ...swings, east: swings.east + aside, up: swings.up + bobs, tip: swings.tip + turn + nods }, STANDS[id][3], ARMS.cells[id], rooted ? [...at, down + TURN / 2, .001] : [0, 0, 0, 0], -free, shown, 0);
    }
    return rows.subarray(0, end);
  }

  return {
    draws: ['afterglow', 'sundown', 'hanging', 'billows', 'wakes', 'gates', 'arms', 'bared', 'strike', 'scatter', 'ranks', 'exchanges', 'rolling'],
    needs: ({ look, awake }, stays) => (awake.duel === undefined && !stays ? undefined : { pictures: pictures(look), waits: true }),
    /** The bare ground where a sword has gone. */
    ground(draw, { look, now, awake: { duel: since } }) {
      if (since === undefined) return;
      const bare = show(DUEL_PICTURES.bare, now);
      if (!bare) return;
      for (const id of STEEL) {
        const ground: Extent = [...BARE.grounds[id]];
        if (!isBare(id, since) || !overlap(look.ground, ground)) continue;
        const [[left, top], [wide, high]] = [BARE.corners[id], BARE.size];
        draw({ pipeline: 'bared', mesh: rectangle, textures: { picture: bare.texture }, numbers: { area: areaOf(look, ground), opacity: 1, cell: [left / wide, top / high, (ground[2] - ground[0]) * BARE.fine / wide, (ground[3] - ground[1]) * BARE.fine / high] } });
      }
    },
    paint(draw, { look, now, clock, pointed, awake: { duel: since } }) {
      const origin = look.on(HEAP);
      const across = (DUEL.bounds[3] - DUEL.bounds[1]) * look.view.scale;
      const gaze = attention(Number(pointed === 'duel' && since === undefined), now, [300, EASE.soft]);
      if (across > DUEL.meantFrom && overlap(look.ground, BLADE) && (since === undefined || since < 1.6)) {
        const { up, bright, stays, rings } = glintAt(clock, gaze, since);
        if (bright > .004 || rings > .004) draw({ pipeline: 'gleaming', mesh: quad, textures: surroundings, numbers: { area: areaOf(look, BLADE), origin, opacity: smooth((across - DUEL.meantFrom) / 30), runs: [up, bright, stays], rings } });
      }
      if (since === undefined || !overlap(look.ground, DUSK)) return;
      const [known, spreads, clouds, strokes, paint, relief, dusts] = pictures(look).map((picture) => show(picture, now)?.texture);
      if (!known || !spreads || !clouds || !strokes || !paint || !relief || !dusts) return;
      const { rays, wakes, ranks, dust, exchanges, grains } = made(palette);
      const lights = lightsAt(since);
      const land = { area: areaOf(look, DUSK), origin, since };
      const { grainMap } = surroundings;
      const flown = { textures: { picture: strokes, grainMap }, numbers: { origin, since } };
      draw({ pipeline: 'afterglow', mesh: quad, textures: { ...surroundings, picture: known }, numbers: land });
      draw({ pipeline: 'sundown', mesh: rays, textures: { ...surroundings, picture: known, home: spreads, curtain: clouds }, numbers: { ...land, gears: [turnedAt(since), sunkenAt(since)], ...lights } });
      const stops = DUEL_TIME.stills;
      const still = clamp(since / stops);
      const blast = since - DUEL_TIME.parts;
      draw({ pipeline: 'hanging', mesh: grains, textures: flown.textures, numbers: { origin, since, blows: CARRIED * (1 - still) ** 2, speed: 2 * CARRIED / stops * (1 - still), blast: blast > 0 ? 98 * (1 - Math.exp(-BLAST.slows * blast)) : 0 } });
      if (since > DUEL_TIME.counter && since < DUEL_TIME.home + RANK_TIME.falls + RANK_TIME.stands + RANK_TIME.sinks) draw({ pipeline: 'ranks', mesh: ranks, textures: { picture: paint, grainMap }, numbers: { ...flown.numbers, least: 11 * look.ratio } });
      const open = ringsAt(since);
      if (open.length > 0) draw({ pipeline: 'gates', mesh: gates, stream: open, ...flown });
      if (since > DUEL_TIME.counter && since < DUEL_TIME.parts) draw({ pipeline: 'exchanges', mesh: exchanges, textures: { picture: strokes }, numbers: flown.numbers });
      const sands = { picture: dusts, grainMap };
      draw({ pipeline: 'billows', mesh: dust, textures: sands, numbers: flown.numbers });
      if (blast > 0 && blast < 1.75) draw({ pipeline: 'rolling', mesh: quad, textures: sands, numbers: { ...flown.numbers, area: areaOf(look, [HEAP[0] - 135, HEAP[1] - 80, HEAP[0] + 159, HEAP[1] + 100]), blast } });
      draw({ pipeline: 'wakes', mesh: wakes, ...flown });
      const out = armsAt(since);
      if (out.length > 0) draw({ pipeline: 'arms', mesh: armory, stream: out, textures: { ...surroundings, picture: paint, home: relief }, numbers: { origin, since, ...lights } });
      for (const [kind, at, east, up, along, hard, [slides, dx, dy] = [0, 0, 0]] of CLASHES) {
        const age = since - at;
        if (age < -.012 || age > 2 + slides) continue;
        const numbers = { origin, strike: [east, up, along * TURN / 360, hard], goes: [age, slides, dx, dy], kind: CLASH_KINDS.indexOf(kind) };
        draw({ pipeline: 'strike', mesh: quad, textures: { picture: strokes }, numbers });
        draw({ pipeline: 'scatter', mesh: sparks, textures: {}, numbers });
      }
      // Gold splashes out of the last ring as the late blade falls into it.
      const splashes = since - DUEL_TIME.falls;
      if (splashes > 0 && splashes < 2) {
        const [east, up, , , , , faces] = RINGS[RINGS.length - 1];
        draw({ pipeline: 'scatter', mesh: sparks, count: SPARKS / 2, textures: {}, numbers: { origin, strike: [east, up, (faces + 90) * TURN / 360, .22], goes: [splashes + .1, 0, 0, 0], kind: 0 } });
      }
    },
  };
}
