import type { Point } from '@daoyuan/world-map/atlas';
import { KUN_PICTURES } from '../art/index';
import { overlap } from '../art/ground';
import { WONDERS } from '../art/wonders';
import { BREACH, CLOSING, leapAt, SHOULDER, SOUND, SPINE, sprayOfKun, SUBMERGED, TIDES, WESTWARD, type Bank } from '../life/kun';
import { smooth } from '../math';
import type { kunIn } from './contents';
import { KUN_PARTS } from './contract';
import type { Device, Mesh, Texture } from './device';
import { createEased, EASE } from './eased';
import { touches, type Frame } from './look';
import { gridOf, QUAD } from './meshes';
import { lengthOf } from './pipelines';
import type { Pictures } from './pictures';
import type { Draw, Pass } from './recorder';

const PARTS = Float32Array.from(Object.values(KUN_PARTS));
const DRAIN_FROM = 1.5;
const [west, south, east, north] = WONDERS.kun.body;
const atRest: Point = [(west + east) / 2, (south + north) / 2];

/** Each row across a stream has the pose that shed that water. Neighbouring rows leave the fin a thirtieth of a second apart. */
function* trails(): Generator<undefined, Float32Array> {
  const { TRUNK, FAR_FIN, NEAR_FIN, FLUKES } = KUN_PARTS;
  // Point on the painting, width of the stream and how long this part keeps shedding water.
  const sources = [
    [TRUNK, .048, 0, 104, 6.9], [TRUNK, .141, 0, 197, 6.3], [TRUNK, .257, 0, 154, 6.8],
    [TRUNK, .51, 0, 226, 7.35], [TRUNK, .673, 0, 172, 7.82], [TRUNK, .865, 0, 138, 8.2],
    [FAR_FIN, .928, .65, 108, 8.3], [FAR_FIN, .962, .809, 136, 8.16],
    [NEAR_FIN, .548, .951, 82, 8.4], [NEAR_FIN, .739, .923, 102, 8.9],
    [NEAR_FIN, .932, .655, 79, 8.75], [NEAR_FIN, .954, .809, 145, 9.53],
    [FLUKES, .06, .14, 168, 10.3], [FLUKES, .195, .372, 114, 9.8],
    [FLUKES, .5, .539, 105, 9.6], [FLUKES, .887, .34, 122, 10.1], [FLUKES, .965, .08, 175, 10.4],
  ] as const;
  const rate = 30;
  const stride = lengthOf('runoff');
  let count = 0;
  const streams = sources.map(([part, u, v, width, end]) => {
    const along = part === TRUNK ? u * (SPINE - 1) : part === FLUKES ? SPINE - 1 : SHOULDER;
    const joint = Math.min(Math.floor(along), SPINE - 2);
    const last = Math.floor((end - DRAIN_FROM) * rate);
    const start = count;
    // Each sample has two edges. Two repeated vertices disconnect one strip from the next.
    count += 2 * (last + 1) + 2;
    return { start, part, u, v, width, end, last, axis: joint * 4, a: joint + 1 - along, b: along - joint };
  });
  const vertices = new Float32Array(count * stride);
  const last = Math.max(...streams.map((stream) => stream.last));
  // Keep only adjacent poses. All streams leaving at the same time share their speed and turns.
  let pose = leapAt(DRAIN_FROM);
  let scratch = new Float32Array(pose.spine.length);
  for (let i = 0; i <= last; i++) {
    const time = DRAIN_FROM + i / rate;
    const { at: [x, y], length, spine, turns } = pose;
    const next = leapAt(DRAIN_FROM + (i + 1) / rate, scratch);
    const speedX = (next.at[0] - x) * rate;
    const speedY = (next.at[1] - y) * rate;
    for (const stream of streams) {
      if (i > stream.last) continue;
      const { start, part, u, v, width, end, axis, a, b } = stream;
      const row = (start + i * 2 + 1) * stride;
      const half = width * (.41 + .59 * smooth((end - time) / 3.8)) * smooth((end - time) / .64);
      vertices[row] = x + length * (spine[axis] * a + spine[axis + 4] * b);
      vertices[row + 1] = y + length * (spine[axis + 1] * a + spine[axis + 5] * b);
      vertices[row + 2] = spine[axis + 2] * a + spine[axis + 6] * b;
      vertices[row + 3] = spine[axis + 3] * a + spine[axis + 7] * b;
      vertices.set(turns, row + 4);
      vertices[row + 8] = part;
      vertices[row + 9] = u;
      vertices[row + 10] = v;
      vertices[row + 11] = length;
      vertices[row + 12] = time;
      vertices[row + 13] = speedX;
      vertices[row + 14] = speedY;
      vertices[row + 15] = -half;
      vertices.copyWithin(row + stride, row, row + stride);
      vertices[row + 2 * stride - 1] = half;
      if (i === 0) vertices.copyWithin(row - stride, row, row + stride);
      if (i === stream.last) vertices.copyWithin(row + 2 * stride, row + stride, row + 2 * stride);
    }
    scratch = spine;
    pose = next;
    if (i % 48 === 47) yield;
  }
  return vertices;
}

type Crossing = NonNullable<ReturnType<typeof kunIn>>;
const FLAT = [0, 0, 0, 0] as const;

export function createKun(device: Device, quad: Mesh, grainMap: Texture, { show }: Pick<Pictures, 'show'>) {
  const gaze = createEased();
  const spine = new Float32Array(SPINE * 4);
  let body: Mesh | undefined;
  let water: { surface: Mesh; jets: Record<Bank, { first: number; mesh: Mesh }> } | undefined;
  let streams: { runoff: Mesh; flecks: Mesh } | undefined;

  function* prepare() {
    body = device.mesh({ row: 'corner', data: gridOf(96, 48) }, { row: 'fin', data: PARTS });
    yield;
    const surface = device.mesh({ row: 'corner', data: gridOf(TIDES.width, TIDES.height) });
    yield;
    const ribbon = { row: 'corner', data: gridOf(22, 1) } as const;
    const jets = (bank: Bank) => {
      const { first, data } = sprayOfKun(bank);
      return { first, mesh: device.mesh(ribbon, { row: 'jet', data }) };
    };
    water = { surface, jets: { east: jets('east'), west: jets('west') } };
    yield;
    const rows = { row: 'runoff', data: yield* trails() } as const;
    streams = { runoff: device.mesh(rows), flecks: device.mesh({ row: 'corner', data: QUAD }, rows) };
  }

  const preparing = prepare();

  function waves(pass: Pass, { look, now }: Pick<Frame, 'look' | 'now'>, sea: Texture, since: number, { swell, film }: Crossing) {
    if (!swell.strength || !water) return;
    const { bank, at, frame: index, strength } = swell;
    const [x, y] = look.on(at);
    const half = TIDES.across * look.scale * .52;
    if (!touches(look, [x, y], half)) return;
    const home = show(film, now)?.texture;
    if (!home) return;
    const tide = [...at, index, strength];
    const depth = TIDES.depth * TIDES.tilt * look.scale;
    const area = [x - half, y - depth * .56, 2 * half, depth * 1.56];
    const { surface, jets } = water;
    const { first, mesh } = jets[bank];
    const sprays = since >= first && since < CLOSING[1];
    const textures = { home, grainMap, sea };
    pass('spindrift', { moves: (draw) => {
      draw({ pipeline: 'whitewater', mesh: surface, numbers: { tide }, textures });
      if (sprays) draw({ pipeline: 'crown', mesh, numbers: { since, tide }, textures });
    } });
    return { tide, area, surface, textures, sprays };
  }

  /** Resolve the pictures once and gather the airborne water before compositing the fish. */
  function lay(pass: Pass, frame: Frame, sea: Texture, crossing?: Crossing) {
    const since = frame.awake.kun;
    if (since === undefined || !crossing) return;
    // A direct tap has the whole underwater stroke to prepare the leap.
    if (!streams) preparing.next();
    const skin = crossing.skin && show(crossing.skin, frame.now);
    const fish = body && skin && { mesh: body, picture: skin.texture, pose: leapAt(since, spine) };
    return { fish, swell: waves(pass, frame, sea, since, crossing) };
  }

  function paint(draw: Draw, { look, now, pointed, awake: { kun: since } }: Frame, sea: Texture, flight: ReturnType<typeof lay>) {
    const watching = pointed === 'kun';
    const attention = gaze(Number(watching), now, [watching ? 930 : 1450, EASE.soft]);
    if (since === undefined && !overlap(look.ground, WONDERS.kun.body)) return;
    const deep = show(KUN_PICTURES.deep, now);
    const { scale, on } = look;
    const shadow = (at: Point, width: number, height: number, amount: number, shade: number) => {
      const [x, y] = on(at);
      if (!deep || !touches(look, [x, y], Math.max(width, height) * scale / 2)) return;
      const area = [x - width * scale / 2, y + height * scale / 2, width * scale, -height * scale];
      draw({ pipeline: 'tide', mesh: quad, numbers: { area, age: since ?? -1, amount, shade }, textures: { picture: deep.texture, grainMap, sea } });
    };
    if (since === undefined || since < 2 || since > SUBMERGED) shadow(atRest, east - west, north - south, attention, 0);
    if (!flight || since === undefined) return;

    const { fish, swell } = flight;
    const textures = { grainMap, sea };
    const tide = swell?.tide ?? FLAT;
    const numbers = { since, tide };
    const plume = (near: number) => {
      if (swell) draw({ pipeline: 'spray', mesh: quad, numbers: { ...numbers, area: swell.area, near }, textures: { ...textures, spume: device.planes.spume } });
    };
    const paintFish = (mirror: number) => {
      if (!fish) return;
      const { at, length, spine, turns } = fish.pose;
      const height = since > WESTWARD ? SOUND[1] : BREACH[1];
      draw({
        pipeline: 'kun', mesh: fish.mesh, numbers: { ...numbers, origin: on(at), span: length * scale, surface: (height - at[1]) / length, spine, turns, mirror },
        textures: { picture: fish.picture, ...textures, home: swell?.textures.home ?? grainMap },
      });
    };
    const reflection = smooth((since - 1.62) / .64) * smooth((4.98 - since) / 1.37) + smooth((since - 8.23) / .92) * smooth((11.4 - since) / .96);
    if (reflection > 0) paintFish(reflection * .61);
    if (swell) draw({ pipeline: 'breakers', mesh: swell.surface, numbers: { tide }, textures: { ...swell.textures, scene: device.planes.scene } });
    plume(0);
    if (fish) {
      const { at: [x, y], length } = fish.pose;
      const air = smooth((since - 2.4) / 2.2) * smooth((10 - since) / 2);
      if (air > 0) shadow([x + 650, 3750], length * 1.42, length * .57, .34 * air, 1);
      // On a tall screen the bright immortal realm comes into view above the arc. Let it recede behind the fish.
      const ceiling = look.ground[3];
      const margin = Math.min(y - look.ground[1], ceiling - y, x - look.ground[0], look.ground[2] - x);
      const dim = .92 * smooth((since - .6) / 1.2) * smooth((SUBMERGED - since) / 1.6) * smooth((ceiling - 6640) / 1400) * smooth(margin / (length * .45));
      if (dim > 0) {
        draw({ pipeline: 'scrim', mesh: quad, numbers: { area: [0, look.height, look.width, (6010 - ceiling) * scale], amount: dim, up: 1 }, textures: {} });
      }
      if (streams && since >= DRAIN_FROM) {
        draw({ pipeline: 'runoff', mesh: streams.runoff, numbers, textures });
        const airborne = smooth((since - 4.83) / 1.12) * smooth((9.5 - since) / 1.19);
        if (airborne > 0) draw({ pipeline: 'flecks', mesh: streams.flecks, numbers: { ...numbers, airborne }, textures });
      }
      paintFish(0);
    }
    // Only spray can contribute to the near channel. The far channel also carries foam.
    if (swell?.sprays) plume(1);
  }
  return { lay, paint };
}
