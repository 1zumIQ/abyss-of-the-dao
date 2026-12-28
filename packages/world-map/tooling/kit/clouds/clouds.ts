import { FRAMES_A_SECOND, mix, smooth } from '@daoyuan/world-map/ui/tooling';
import { bytesOf, give, kernelsOf, openGpu, type Groups } from '../gpu';
import source from './clouds.wgsl?raw';
import brushes from './brush.wgsl?raw';
import type { Billow, Plan, Triple } from './plan';

/** Pixels of the film in a cell, and such cells in one of light and in a tile, for which it is known what lies in it. */
const [CELL, LIGHT_CELL, TILE] = [2, 2, 16];
/** The brushes with which it is painted, in pixels. */
const BRUSHES = [3.6, 2.4];
/** By this the `thick` of a billow holds for all of it, however large that is: about so much light is lost in the shader for each pixel of its way through it. */
const DEEP = 0.047;
/** Numbers of a billow, and the most of them that one picture has. */
const [NUMBERS, MOST] = [28, 8000];

/** What the shader has to know as well. It stands before its source. **The tilt has the seven digits with which the films were made**, for with more of them single pixels come out otherwise. */
const constantsFor = ({ tilt: [south, up], lines, sun, forms, near, light: [darkest, lightest], tones, shadow }: Plan) => `
const SIN = ${south.toFixed(7)};
const COS = ${up.toFixed(7)};
const LINES = ${lines};
const CELL = ${CELL};
const LIGHT_CELL = ${LIGHT_CELL};
const TILE = ${TILE};
const SUN = vec3f(${sun.join(', ')});
const FORMS = ${forms.toFixed(1)};
const NEAR = ${near};
const DARKEST = ${darkest};
const LIGHTEST = ${lightest};
const SHADOW = vec3f(${shadow.join(', ')});
${Object.entries(tones).flatMap(([kind, colours]) => colours.map((colour, which) => `const ${kind.toUpperCase()}_${['SHADE', 'BETWEEN', 'LIGHT'][which]} = vec3f(${colour.join(', ')});`)).join('\n')}
`;

/** A billow at a time as the shader has it, and what it covers at most: from the west, the north, to the east and the south. */
function billowAt({ born, lives, at, push, drift, held, size: [from, to, within], stretch, rolls, thick, uneven, soft, wisp, wet, luck }: Billow, time: number, tilt: Plan['tilt']) {
  const age = time - born;
  if (age <= 0 || age >= lives) return undefined;
  const way = held * (1 - Math.exp(-age / held));
  const [east, south, up] = at.map((start, axis) => start + push[axis] * way + drift[axis] * (age - way));
  const share = age / lives;
  const size = mix(from, to, 1 - Math.exp(-age / within)) + 0.10 * to * age;
  const gone = mix(-0.10, 1.25, share ** 1.6);
  // Streaks lie the way it moves just then.
  const speed = push.map((start, axis) => start * Math.exp(-age / held) + drift[axis] * (1 - Math.exp(-age / held)));
  const fast = Math.hypot(...speed) + 1e-3;
  const reach = 1 - gone + (0.42 + 0.35 * Math.min(1, wisp + share)) * uneven;
  // It rolls the way it goes: up in front, and back over the top.
  const heading = Math.atan2(push[1], push[0]) + (luck - 0.5) * 0.9;
  const [cosine, sine] = [Math.cos(heading), Math.sin(heading)];
  const turn = luck * 6.28 + rolls * (1 - Math.exp(-age / 0.9)) + age * 0.12;
  const [level, lifted] = [Math.cos(turn), Math.sin(turn)];
  const numbers = [
    east, south, up, reach ** 2,
    ...stretch.map((longer) => 1 / (size * longer)), (thick / (DEEP * size)) * smooth(age / 0.08) * mix(1, 0.40, share),
    cosine * level, sine * level, lifted, gone,
    -sine, cosine, 0, soft + 0.5 * share,
    -cosine * lifted, -sine * lifted, level, uneven,
    luck * 7.13 + age * 0.020, luck * 3.71 - age * 0.026, luck * 5.39 + age * 0.014, wet,
    ...speed.map((part) => part / fast), Math.min(1, wisp + 0.95 * smooth((share - 0.38) / 0.60)),
  ];
  const [across, high] = [size * stretch[0] * reach, size * Math.hypot(stretch[1] * tilt[0], stretch[2] * tilt[1]) * reach];
  const y = south * tilt[0] - up * tilt[1];
  return { numbers, bounds: [east - across, y - high, east + across, y + high] as const };
}

/** What a picture is made of: all billows that are there, and for every tile which of them may show in it. */
function sceneAt({ billows, size: [width, height], corner: [left, top], fine, tilt }: Plan, time: number) {
  const tile = TILE * CELL;
  const [across, down] = [Math.ceil(width / tile), Math.ceil(height / tile)];
  const inTile: number[][] = Array.from({ length: across * down }, () => []);
  const numbers: number[] = [];
  for (const billow of billows) {
    const now = billowAt(billow, time, tilt);
    if (!now) continue;
    if (numbers.length >= MOST * NUMBERS) throw new Error(`There are more than ${MOST} billows after ${time} seconds`);
    const [west, north, east, south] = now.bounds.map((bound, side) => Math.floor((bound * fine + (side % 2 === 0 ? left : top)) / tile));
    const number = numbers.length / NUMBERS;
    for (let row = Math.max(0, north); row <= Math.min(down - 1, south); row += 1) {
      for (let column = Math.max(0, west); column <= Math.min(across - 1, east); column += 1) inTile[row * across + column].push(number);
    }
    numbers.push(...now.numbers);
  }
  let first = 0;
  const tiles = inTile.flatMap((list) => { first += list.length; return [first - list.length, list.length]; });
  return { across, numbers: new Float32Array(numbers), tiles: new Uint32Array(tiles), lists: new Uint32Array(inTile.flat()) };
}

/** Where the shaders look for what they are given. */
const BINDINGS = {
  sight: 0, billows: 1, tiles: 2, lists: 3, grain: 4, tiled: 5, clamped: 6, outGrain: 7, outDust: 8, dust: 9, outLight: 10, light: 11,
  body: 12, lines: 13, outFront: 14, outBehind: 15, outBody: 16, counts: 17, outGround: 18,
} as const;
const BRUSH_BINDINGS = { picture: 0, edges: 1, clamped: 2, out: 3, behind: 4, body: 5, film: 6, ground: 7 } as const;

/** Lays clouds over all frames of a film, or over some, and gives them finished, one after the other, each with how much of the body they hide. `folder` is where the server has the frames of the film and the plan for its clouds. */
export async function bake(folder: string, only: readonly number[]) {
  const [gpu, plan] = await Promise.all([openGpu('texture-formats-tier1'), fetch(`${folder}/clouds.json`).then((answer) => answer.json() as Promise<Plan>)]);
  const frames = only.length > 0 ? only : Array.from({ length: plan.frames }, (_, frame) => frame);
  const [width, height] = plan.size;
  const [across, down] = [width / CELL, height / CELL];
  const [layers, farthest, nearest] = plan.deep;
  const [ofDust, ofLight]: Triple[] = [[across, down, layers], [across / LIGHT_CELL, down / LIGHT_CELL, layers]];
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING;
  const cells = (format: string, size: Triple) => gpu.createTexture({ size: [...size], dimension: '3d', format: format as GPUTextureFormat, usage });
  const picture = (format: GPUTextureFormat, more = usage) => gpu.createTexture({ size: [width, height], format, usage: more });
  const storage = (size: number) => gpu.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });

  // ---- What there is
  const grain = cells('rgba8unorm', [128, 128, 128]);
  const [dust, light] = [cells('rg16float', ofDust), cells('rg16float', ofLight)];
  const sight = gpu.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const tileCount = Math.ceil(across / TILE) * Math.ceil(down / TILE);
  const [billows, tiles, lists] = [MOST * NUMBERS * 4, tileCount * 8, 4_000_000].map(storage);
  const counts = gpu.createBuffer({ size: 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
  const counted = gpu.createBuffer({ size: 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const linear = { magFilter: 'linear', minFilter: 'linear' } as const;
  const clamped = gpu.createSampler(linear);
  const tiled = gpu.createSampler({ ...linear, addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' });
  const given = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
  const [body, lines] = [picture('rgba8unorm', given), picture('rgba16float', given)];
  const [front, behind, shaded, ground, edges, softer, once, frontPainted, behindPainted] = Array.from({ length: 9 }, () => picture('rgba16float'));
  const finished = picture('rgba8unorm', usage | GPUTextureUsage.COPY_SRC);

  // ---- What is done with it
  const kernel = kernelsOf(gpu, constantsFor(plan) + source, BINDINGS);
  const [makeGrain, fill, shine, show] = ['makeGrain', 'fill', 'shine', 'show'].map((name) => kernel(name));
  const brush = kernelsOf(gpu, brushes, BRUSH_BINDINGS);
  const [findEdges, soften, softenDown, join] = [brush('findEdges'), brush('soften'), brush('soften', { down: 1 }), brush('join')];
  const strokes = BRUSHES.map((wide) => brush('stroke', { wide }));
  const onPicture: Groups = [Math.ceil(width / 8), Math.ceil(height / 8)];
  const inCells = ([x, y, z]: Triple): Groups => [Math.ceil(x / 8), Math.ceil(y / 8), Math.ceil(z / 4)];

  /** Paints a picture along its edges, with one brush after the other. */
  const paint = (pass: GPUComputePassEncoder, from: GPUTexture, to: GPUTexture) => {
    for (const [stroke, picture_, out] of [[strokes[0], from, once], [strokes[1], once, to]] as const) {
      findEdges(pass, { picture: picture_, out: edges }, onPicture);
      soften(pass, { picture: edges, out: softer }, onPicture);
      softenDown(pass, { picture: softer, out: edges }, onPicture);
      stroke(pass, { picture: picture_, edges, ground, clamped, out }, onPicture);
    }
  };
  const first = gpu.createCommandEncoder();
  const making = first.beginComputePass();
  makeGrain(making, { outGrain: grain }, [32, 32, 32]);
  making.end();
  gpu.queue.submit([first.finish()]);

  /** One picture out of a file that holds all of them. */
  const pictureOf = async (file: string, frame: number, bytesInPixel: number) => {
    const long = width * height * bytesInPixel;
    const answer = await fetch(`${folder}/${file}`, { headers: { Range: `bytes=${frame * long}-${(frame + 1) * long - 1}` }, cache: 'no-store' });
    if (answer.status !== 206) throw new Error(`${file} does not hold frame ${frame}`);
    return answer.arrayBuffer();
  };
  for (const frame of frames) {
    const [colours, grounds] = await Promise.all([pictureOf('body.rgba8', frame, 4), pictureOf('lines.f16', frame, 8)]);
    gpu.queue.writeTexture({ texture: body }, colours, { bytesPerRow: width * 4 }, [width, height]);
    gpu.queue.writeTexture({ texture: lines }, grounds, { bytesPerRow: width * 8 }, [width, height]);
    const time = frame / FRAMES_A_SECOND;
    const scene = sceneAt(plan, time);
    gpu.queue.writeBuffer(sight, 0, new Float32Array([
      width, height, farthest, (nearest - farthest) / layers, ...plan.corner, plan.fine, scene.across,
    ]));
    for (const [buffer, numbers] of [[billows, scene.numbers], [tiles, scene.tiles], [lists, scene.lists]] as const) gpu.queue.writeBuffer(buffer, 0, numbers);

    const encoder = gpu.createCommandEncoder();
    encoder.clearBuffer(counts);
    const pass = encoder.beginComputePass();
    fill(pass, { sight, billows, tiles, lists, grain, tiled, outDust: dust }, inCells(ofDust));
    shine(pass, { sight, clamped, dust, outLight: light }, inCells(ofLight));
    show(pass, { sight, tiles, clamped, dust, light, body, lines, outFront: front, outBehind: behind, outBody: shaded, outGround: ground, counts }, onPicture);
    paint(pass, front, frontPainted);
    paint(pass, behind, behindPainted);
    join(pass, { picture: frontPainted, behind: behindPainted, body: shaded, film: finished }, onPicture);
    pass.end();
    encoder.copyBufferToBuffer(counts, counted);
    gpu.queue.submit([encoder.finish()]);
    const picture_ = await bytesOf(gpu, finished);
    await counted.mapAsync(GPUMapMode.READ);
    const [all, hidden] = new Uint32Array(counted.getMappedRange());
    counted.unmap();
    await give(picture_, all > 0 ? hidden / 256 / all : 0);
  }
}
