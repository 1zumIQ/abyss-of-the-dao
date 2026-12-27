import source from './clouds.wgsl?raw';
import brushes from './brush.wgsl?raw';
import { FRAMES_A_SECOND, type Billow, type Plan, type Triple } from './plan';

declare global {
  interface Window {
    /** Lays dust over all frames of a film, or over some, and gives them finished, one after the other, as bytes in base 64. */
    bake: typeof bake;
    /** `hidden` is how much of the deer the dust hides in it. */
    take(picture: string, hidden: number): Promise<void>;
  }
}
window.bake = bake;

/** Cells of dust and of its light, and the ground lines from the farthest to the nearest. */
const CELLS: Triple = [960, 820, 96];
const LIGHTS: Triple = [480, 410, 96];
const [FARTHEST, NEAREST] = [880, 1580];
/** Pixels of the film in a tile, for which it is known what lies in it. */
const TILE = 32;
/** The brushes with which it is painted, in pixels. */
const BRUSHES = [3.6, 2.4];
/** So much of a step to the south, and of one upwards, shows on the picture. */
const [SIN, COS] = [Math.sin((35 / 180) * Math.PI), Math.cos((35 / 180) * Math.PI)];
/** So thick is a billow that is as dense as can be, for each pixel of its radius. The shader lets that much light through. */
const DEEP = 0.047;
/** Numbers of a billow, and the most of them that one picture has. */
const [NUMBERS, MOST] = [28, 8000];

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const mix = (from: number, to: number, share: number) => from + (to - from) * share;

/** A billow at a time as the shader has it, and what it covers at most: from the west, the north, to the east and the south. */
function billowAt({ born, lives, at, push, drift, held, size: [from, to, within], stretch, rolls, thick, uneven, soft, wisp, wet, luck }: Billow, time: number) {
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
  const [across, high] = [size * stretch[0] * reach, size * Math.hypot(stretch[1] * SIN, stretch[2] * COS) * reach];
  const y = south * SIN - up * COS;
  return { numbers, bounds: [east - across, y - high, east + across, y + high] as const };
}

/** What a picture is made of: all billows that are there, and for every tile which of them may show in it. */
function sceneAt({ billows, size: [width, height], corner: [left, top], fine }: Plan, time: number) {
  const [across, down] = [Math.ceil(width / TILE), Math.ceil(height / TILE)];
  const inTile: number[][] = Array.from({ length: across * down }, () => []);
  const numbers: number[] = [];
  for (const billow of billows) {
    const now = billowAt(billow, time);
    if (!now) continue;
    if (numbers.length >= MOST * NUMBERS) throw new Error(`There are more than ${MOST} billows after ${time} seconds`);
    const [west, north, east, south] = now.bounds.map((bound, side) => Math.floor((bound * fine + (side % 2 === 0 ? left : top)) / TILE));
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
type Given<Names extends string> = Partial<Record<Names, GPUTexture | GPUBuffer | GPUSampler>>;
type Groups = readonly [across: number, down: number, deep?: number];

async function openGpu() {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('There is no graphics card');
  const { maxBufferSize, maxStorageBufferBindingSize } = adapter.limits;
  const gpu = await adapter.requestDevice({
    requiredFeatures: ['texture-formats-tier1'] as unknown as GPUFeatureName[], requiredLimits: { maxBufferSize, maxStorageBufferBindingSize },
  });
  gpu.addEventListener('uncapturederror', ({ error }) => { throw new Error(error.message); });
  return gpu;
}

/** The kernels of a shader. Each is given what it reads and writes by name. */
function kernelsOf<Names extends string>(gpu: GPUDevice, code: string, bindings: Readonly<Record<Names, number>>) {
  const module = gpu.createShaderModule({ code });
  return (entryPoint: string, constants: Readonly<Record<string, number>> = {}) => {
    const pipeline = gpu.createComputePipeline({ layout: 'auto', compute: { module, entryPoint, constants } });
    return (pass: GPUComputePassEncoder, given: Given<Names>, [across, down, deep]: Groups) => {
      const entries = Object.entries(given).map(([name, resource]) => ({ binding: bindings[name as Names], resource: resource as GPUBindingResource }));
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, gpu.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }));
      pass.dispatchWorkgroups(across, down, deep);
    };
  };
}

/** `folder` is where the server has the frames of the film and the plan for its dust. */
async function bake(folder: string, only: readonly number[]) {
  const [gpu, plan] = await Promise.all([openGpu(), fetch(`${folder}/dust.json`).then((answer) => answer.json() as Promise<Plan>)]);
  const frames = only.length > 0 ? only : Array.from({ length: plan.frames }, (_, frame) => frame);
  const [width, height] = plan.size;
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING;
  const cells = (format: string, size: Triple) => gpu.createTexture({ size: [...size], dimension: '3d', format: format as GPUTextureFormat, usage });
  const picture = (format: GPUTextureFormat, more = usage) => gpu.createTexture({ size: [width, height], format, usage: more });
  const storage = (size: number) => gpu.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });

  // ---- What there is
  const grain = cells('rgba8unorm', [128, 128, 128]);
  const [dust, light] = [cells('rg16float', CELLS), cells('rg16float', LIGHTS)];
  const sight = gpu.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const tileCount = Math.ceil(width / TILE) * Math.ceil(height / TILE);
  const [billows, tiles, lists] = [MOST * NUMBERS * 4, tileCount * 8, 4_000_000].map(storage);
  const counts = gpu.createBuffer({ size: 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
  const counted = gpu.createBuffer({ size: 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const linear = { magFilter: 'linear', minFilter: 'linear' } as const;
  const clamped = gpu.createSampler(linear);
  const tiled = gpu.createSampler({ ...linear, addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' });
  const given = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
  const [body, lines] = [picture('rgba8unorm', given), picture('rgba16float', given)];
  const [front, behind, deer, ground, edges, softer, once, frontPainted, behindPainted] = Array.from({ length: 9 }, () => picture('rgba16float'));
  const finished = picture('rgba8unorm', usage | GPUTextureUsage.COPY_SRC);

  // ---- What is done with it
  const kernel = kernelsOf(gpu, source, BINDINGS);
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
      width, height, FARTHEST, (NEAREST - FARTHEST) / CELLS[2], ...plan.corner, plan.fine, scene.across,
    ]));
    for (const [buffer, numbers] of [[billows, scene.numbers], [tiles, scene.tiles], [lists, scene.lists]] as const) gpu.queue.writeBuffer(buffer, 0, numbers);

    const encoder = gpu.createCommandEncoder();
    encoder.clearBuffer(counts);
    const pass = encoder.beginComputePass();
    fill(pass, { sight, billows, tiles, lists, grain, tiled, outDust: dust }, inCells(CELLS));
    shine(pass, { sight, clamped, dust, outLight: light }, inCells(LIGHTS));
    show(pass, { sight, tiles, clamped, dust, light, body, lines, outFront: front, outBehind: behind, outBody: deer, outGround: ground, counts }, onPicture);
    paint(pass, front, frontPainted);
    paint(pass, behind, behindPainted);
    join(pass, { picture: frontPainted, behind: behindPainted, body: deer, film: finished }, onPicture);
    pass.end();
    encoder.copyBufferToBuffer(counts, counted);
    gpu.queue.submit([encoder.finish()]);
    const picture_ = await bytesOf(gpu, finished);
    await counted.mapAsync(GPUMapMode.READ);
    const [all, hidden] = new Uint32Array(counted.getMappedRange());
    counted.unmap();
    await window.take(picture_, all > 0 ? hidden / 256 / all : 0);
  }
}

/** What a picture of bytes holds, row after row, in base 64. */
async function bytesOf(gpu: GPUDevice, picture: GPUTexture) {
  const { width, height } = picture;
  // The rows of a copy begin at multiples of 256 bytes.
  const [row, stride] = [width * 4, Math.ceil((width * 4) / 256) * 256];
  const copy = gpu.createBuffer({ size: stride * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = gpu.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture: picture }, { buffer: copy, bytesPerRow: stride }, [width, height]);
  gpu.queue.submit([encoder.finish()]);
  await copy.mapAsync(GPUMapMode.READ);
  const all = new Uint8Array(copy.getMappedRange());
  const bytes = new Uint8Array(row * height);
  for (let y = 0; y < height; y += 1) bytes.set(all.subarray(stride * y, stride * y + row), row * y);
  copy.destroy();
  let text = '';
  for (let at = 0; at < bytes.length; at += 32_768) text += String.fromCharCode(...bytes.subarray(at, at + 32_768));
  return btoa(text);
}
