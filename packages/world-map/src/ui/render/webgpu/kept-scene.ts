import { MOST_FLASHES } from '../contract';
import { SCENERY } from '../shaders/scene';
import { headOf } from '../shaders/source';
import './globals';
import type { WhenMade } from './when-made';

/** Pixels along a side of a tile, which is worked out as a whole, and the level of the painting that has one pixel for it. */
const [SIDE, WHOLE_TILE] = [8, 3];
/** How far a colour may move while its tile is kept, in the 255 steps that the canvas has. */
const UNSEEN = 2;
/** Tiles in a row of the dispatch that works them out, which has no room for all of them in one. */
const ROW = 256;
/** Tiles that one workgroup looks at. */
const LOOKED_AT = 64;
const FORMAT = 'rgba8unorm';

const HEAD = `
${headOf('scene', 'north')}
/** The number of the frame, whether the scene was kept in the last one, and how many tiles the canvas has. */
struct Round { count: u32, kept: u32, tiles: vec2u }
/** For how many frames a tile is kept, and since which one; and the mean of the painting under it at that time. */
struct Pace { every: u32, since: u32, paint: u32 }
@group(3) @binding(0) var<uniform> round: Round;
fn paintUnder(tile: vec2u) -> u32 { return pack4x8unorm(textureLoad(scene, min(tile, textureDimensions(scene, ${WHOLE_TILE}) - 1u), ${WHOLE_TILE})); }
`;
/** The tiles that are due, after the size of the dispatch that works them out and how many they are. */
const dueOf = (count: string) => `struct Due { across: u32, up: ${count}, one: u32, many: ${count}, tiles: array<u32> }`;

/**
 * Picks the tiles that are worked out in this frame. For each of them it is known how many frames may go by until it has
 * changed enough to be seen. Where its neighbours change faster, something may be on its way to it. Tiles that wait take turns.
 */
const CHOICE = `
${HEAD}
${dueOf('atomic<u32>')}
@group(3) @binding(1) var<storage, read> paces: array<Pace>;
@group(3) @binding(2) var<storage, read_write> due: Due;
fn frames(tile: vec2i) -> u32 { let at = vec2u(clamp(tile, vec2i(0), vec2i(round.tiles) - 1)); return paces[at.y * round.tiles.x + at.x].every; }
@compute @workgroup_size(${LOOKED_AT}) fn choose(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= round.tiles.x * round.tiles.y) { return; }
  let at = vec2u(id.x % round.tiles.x, id.x / round.tiles.x); let tile = vec2i(at); let own = paces[id.x];
  let around = min(min(frames(tile + vec2i(1, 0)), frames(tile - vec2i(1, 0))), min(frames(tile + vec2i(0, 1)), frames(tile - vec2i(0, 1))));
  let every = min(own.every, around * 2u);
  // While a blast is up, all of the land goes with it.
  var now = round.kept == 0u || its.blast.w > 0. || ((round.count + at.x * 3u + at.y * 5u) & (every - 1u)) == 0u || own.paint != paintUnder(at);
  // A strike comes from one frame to the next.
  for (var i = 0; i < ${MOST_FLASHES} && !now; i++) { now = its.flash[i].w > 0. && distance((vec2f(tile) + .5) * ${SIDE}. * frame.grain, its.flash[i].xy) < its.flash[i].z * 1.6; }
  if (!now) { return; }
  let place = atomicAdd(&due.many, 1u);
  due.tiles[place] = id.x;
  atomicMax(&due.up, place / ${ROW}u + 1u);
}
`;

/** Pixels of which one number remembers what is needed to tell how far they have moved. */
const REMEMBERED = 2;
/** Works out the tiles that are due, and how much they have changed since the last time. */
const WORK = `
${HEAD}
${dueOf('u32')}
${SCENERY}
@group(3) @binding(1) var<storage, read_write> paces: array<Pace>;
@group(3) @binding(2) var<storage, read> due: Due;
@group(3) @binding(3) var<storage, read_write> before: array<u32>;
@group(3) @binding(4) var kept: texture_storage_2d<${FORMAT}, write>;
/** A bit for each of the steps that some pixel has moved by, up to fifteen, and above them those of how long the pixels can wait. */
var<workgroup> found: atomic<u32>;
/** How bright each pixel is, and how much redder than blue. The eye sees by how much a colour gets lighter or darker far better than how its hue moves. */
var<workgroup> fresh: array<u32, ${SIDE * SIDE}>;
@compute @workgroup_size(${SIDE}, ${SIDE}) fn work(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_id) spot: vec3u, @builtin(local_invocation_index) index: u32) {
  let place = group.y * ${ROW}u + group.x;
  if (place >= due.many) { return; }
  let tile = due.tiles[place]; let at = vec2u(tile % round.tiles.x, tile / round.tiles.x); let pixel = at * ${SIDE}u + spot.xy;
  let color = scenery((vec2f(pixel) + .5) * frame.grain / frame.pixels); let seen = vec2f(dot(color, LUMA), .5 + (color.r - color.b) * .5);
  let known = tile * ${(SIDE * SIDE) / REMEMBERED}u; let last_ = unpack4x8unorm(before[known + index / ${REMEMBERED}u]);
  let moved = abs(seen - select(last_.xy, last_.zw, index % ${REMEMBERED}u == 1u)) * 255.;
  atomicOr(&found, (1u << min(u32(max(moved.x, moved.y) + .5), 15u)) | (waits << 16u));
  fresh[index] = pack4x8unorm(vec4f(seen, 0., 0.));
  textureStore(kept, pixel, vec4f(color, 1.));
  workgroupBarrier();
  if (index < ${(SIDE * SIDE) / REMEMBERED}u) { before[known + index] = fresh[index * ${REMEMBERED}u] | (fresh[index * ${REMEMBERED}u + 1u] << 16u); }
  if (index > 0u) { return; }
  let last = paces[tile]; let all = atomicLoad(&found); let steps = firstLeadingBit(all & 0xffffu);
  var every = 1u;
  if (round.kept == 1u) {
    // The least patient of its pixels counts, which is the lowest of the bits.
    every = min(last.every * 2u, 1u << firstTrailingBit(all >> 16u));
    if (steps > 0u) { every = min(every, 1u << firstLeadingBit(max(${UNSEEN}u * (round.count - last.since) / steps, 1u))); }
  }
  paces[tile] = Pace(every, round.count, paintUnder(at));
}
`;

const SHOWN = `
${HEAD}
@group(3) @binding(1) var kept: texture_2d<f32>;
@vertex fn vertex(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f { return vec4f(vec2f(vec2u((index << 1u) & 2u, index & 2u)) * 2. - 1., 0., 1.); }
@fragment fn fragment(@builtin(position) position: vec4f) -> @location(0) vec4f { return textureLoad(kept, vec2u(pixelOf(position) / frame.grain), 0); }
`;

/**
 * The scene, kept from one frame to the next. Most of it stands still or moves so slowly that the canvas cannot show it, so
 * only the tiles whose colours have moved by a step or two are worked out anew. That pays while the view rests.
 */
export function createKeptScene(gpu: GPUDevice, layouts: readonly GPUBindGroupLayout[], canvasFormat: GPUTextureFormat, whenMade: WhenMade) {
  const { COMPUTE, FRAGMENT } = GPUShaderStage;
  const layoutOf = (visibility: number, ...entries: readonly Omit<GPUBindGroupLayoutEntry, 'binding' | 'visibility'>[]) => gpu.createBindGroupLayout({ entries: entries.map((entry, binding) => ({ ...entry, binding, visibility })) });
  const [uniform, storage, reading] = [{ buffer: {} }, { buffer: { type: 'storage' } }, { buffer: { type: 'read-only-storage' } }] as const;
  const own = {
    choice: layoutOf(COMPUTE, uniform, reading, storage),
    work: layoutOf(COMPUTE, uniform, storage, reading, storage, { storageTexture: { format: FORMAT } }),
    shown: layoutOf(FRAGMENT, uniform, { texture: {} }),
  };
  const partsOf = (label: string, code: string, last: GPUBindGroupLayout) => ({ label, layout: gpu.createPipelineLayout({ bindGroupLayouts: [...layouts, last] }), stage: { module: gpu.createShaderModule({ label, code }) } });
  const computing = (...parts: Parameters<typeof partsOf>) => {
    const { stage, ...rest } = partsOf(...parts);
    return gpu.createComputePipelineAsync({ ...rest, compute: stage });
  };
  const { stage: shown, ...showing } = partsOf('kept scene', SHOWN, own.shown);
  let pipelines: Readonly<{ choice: GPUComputePipeline; work: GPUComputePipeline; shown: GPURenderPipeline }> | undefined;
  whenMade(Promise.all([
    computing('choice of tiles', CHOICE, own.choice), computing('scene', WORK, own.work),
    gpu.createRenderPipelineAsync({ ...showing, vertex: shown, fragment: { ...shown, targets: [{ format: canvasFormat }] } }),
  ]), ([choice, work, show]) => { pipelines = { choice, work, shown: show }; });

  const round = gpu.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let held: Readonly<{ paces: GPUBuffer; due: GPUBuffer; before: GPUBuffer; kept: GPUTexture }> | undefined;
  let groups: Readonly<Record<keyof typeof own, GPUBindGroup>> | undefined;
  let tiles: readonly [across: number, up: number] = [0, 0];
  let count = 0;
  /** The pictures from which it was kept in the last frame, or nothing if it was not. */
  let from: GPUBindGroup | undefined;

  return {
    get ready() { return pipelines !== undefined; },
    resize(width: number, height: number) {
      for (const each of Object.values(held ?? {})) each.destroy();
      tiles = [Math.ceil(width / SIDE), Math.ceil(height / SIDE)];
      const many = tiles[0] * tiles[1];
      const { STORAGE, INDIRECT, COPY_DST } = GPUBufferUsage;
      const bufferOf = (words: number, more = 0) => gpu.createBuffer({ size: words * 4, usage: STORAGE | more });
      const { paces, due, before, kept } = held = {
        paces: bufferOf(many * 3), due: bufferOf(many + 4, INDIRECT | COPY_DST), before: bufferOf((many * SIDE * SIDE) / REMEMBERED),
        kept: gpu.createTexture({ label: 'kept scene', size: [width, height], format: FORMAT, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING }),
      };
      const groupOf = (layout: GPUBindGroupLayout, ...resources: readonly GPUBindingResource[]) => gpu.createBindGroup({ layout, entries: resources.map((resource, binding) => ({ binding, resource })) });
      groups = {
        choice: groupOf(own.choice, { buffer: round }, { buffer: paces }, { buffer: due }),
        work: groupOf(own.work, { buffer: round }, { buffer: paces }, { buffer: due }, { buffer: before }, kept.createView()),
        shown: groupOf(own.shown, { buffer: round }, kept.createView()),
      };
    },
    /** A frame was painted without it. */
    skip() { from = undefined; },
    /** Works out what is due of a frame, which is all of it unless it was kept from the same pictures in the last one. The bind groups that it shares with all that is drawn have to be set. */
    work(pass: GPUComputePassEncoder, pictures: GPUBindGroup) {
      if (!pipelines || !held || !groups) return;
      count += 1;
      gpu.queue.writeBuffer(round, 0, Uint32Array.of(count, from === pictures ? 1 : 0, ...tiles));
      gpu.queue.writeBuffer(held.due, 0, Uint32Array.of(ROW, 0, 1, 0));
      from = pictures;
      pass.setPipeline(pipelines.choice);
      pass.setBindGroup(3, groups.choice);
      pass.dispatchWorkgroups(Math.ceil((tiles[0] * tiles[1]) / LOOKED_AT));
      pass.setPipeline(pipelines.work);
      pass.setBindGroup(3, groups.work);
      pass.dispatchWorkgroupsIndirect(held.due, 0);
    },
    /** Puts it on the canvas. */
    show(pass: GPURenderPassEncoder) {
      if (!pipelines || !groups) return;
      pass.setPipeline(pipelines.shown);
      pass.setBindGroup(3, groups.shown);
      pass.draw(3);
    },
  };
}
