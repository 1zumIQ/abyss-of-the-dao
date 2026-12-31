import { SQUARE } from '../recorder';
import './globals';

/** Levels that one dispatch makes at once: as many textures as a shader may write to. A workgroup reaches from the finest of them to a single pixel of the coarsest. */
const [AT_ONCE, SIDE] = [4, 8];

const shaderOf = (format: GPUTextureFormat, levels: number) => {
  const each = Array.from({ length: levels }, (_, index) => index);
  return `
@group(0) @binding(0) var finer: texture_2d<f32>;
@group(0) @binding(1) var clamped: sampler;
${each.map((index) => `@group(0) @binding(${index + 2}) var level${index}: texture_storage_2d<${format}, write>;`).join('\n')}
/** Where the finest level has changed, as shares of it. */
@group(1) @binding(0) var<storage, read> areas: array<vec4f>;
var<workgroup> found: array<array<vec4f, ${SIDE}>, ${SIDE}>;
@compute @workgroup_size(${SIDE}, ${SIDE}) fn shrink(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_id) spot: vec3u) {
  let size = vec2f(max(textureDimensions(finer) / 2u, vec2u(1u)));
  // A pixel at the edge of a square has a share in the one beside it.
  let block = vec2u(max(areas[group.z].xy * size - 1., vec2f(0.)) / ${SIDE}.) + group.xy;
  if (any(vec2f(block * ${SIDE}u) > areas[group.z].zw * size)) { return; }
  let at = block * ${SIDE}u + spot.xy;
  // In the middle of four finer pixels the sampler gives their mean.
  let own = textureSampleLevel(finer, clamped, (vec2f(at) + .5) / size, 0.);
  textureStore(level0, at, own);
  found[spot.y][spot.x] = own;
${each.slice(1).map((index) => `  workgroupBarrier();
  if (all(spot.xy % ${2 ** index}u == vec2u(0u))) {
    let mean = (found[spot.y][spot.x] + found[spot.y][spot.x + ${2 ** (index - 1)}u] + found[spot.y + ${2 ** (index - 1)}u][spot.x] + found[spot.y + ${2 ** (index - 1)}u][spot.x + ${2 ** (index - 1)}u]) * .25;
    textureStore(level${index}, at / ${2 ** index}u, mean);
    found[spot.y][spot.x] = mean;
  }`).join('\n')}
}
`;
};

/** The dispatches that make so many levels. Four pixels make one only where the sides of the finer level are even; elsewhere the sampler has to find their mean, which it does at the beginning of a dispatch. */
function stepsOf(sidesOf: (level: number) => readonly number[], count: number) {
  const steps: { finer: number; levels: number }[] = [];
  for (let level = 0; level < count; level += 1) {
    const last = steps.at(-1);
    if (last && last.levels < AT_ONCE && sidesOf(level).every((side) => side % 2 === 0)) last.levels += 1;
    else steps.push({ finer: level, levels: 1 });
  }
  return steps;
}

/** So many squares of a picture. */
export type Squares = Readonly<{ areas: GPUBindGroup; count: number }>;
/** Workgroups along a side that surely cover a square in the first of the coarser levels. */
const ACROSS = SQUARE / 2 / SIDE + 2;
/** The level from which on all of a picture is made anew. */
const COARSE = 3;

/** Makes the coarser levels of what the passes paint, in a few steps, because every render pass has a cost of its own. */
export function createLevels(gpu: GPUDevice, clamped: GPUSampler) {
  const areasLayout = gpu.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } }] });
  const pipelines = new Map<string, Readonly<{ layout: GPUBindGroupLayout; pipeline: GPUComputePipeline }>>();
  const pipelineOf = (format: GPUTextureFormat, levels: number) => {
    const key = `${format} ${levels}`;
    const known = pipelines.get(key);
    if (known) return known;
    const layout = gpu.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: {} }, { binding: 1, visibility: GPUShaderStage.COMPUTE, sampler: {} },
      ...Array.from({ length: levels }, (_, index) => ({ binding: index + 2, visibility: GPUShaderStage.COMPUTE, storageTexture: { format } })),
    ] });
    const made = { layout, pipeline: gpu.createComputePipeline({
      label: `levels ${key}`, layout: gpu.createPipelineLayout({ bindGroupLayouts: [layout, areasLayout] }), compute: { module: gpu.createShaderModule({ label: `levels ${key}`, code: shaderOf(format, levels) }) },
    }) };
    pipelines.set(key, made);
    return made;
  };
  const areasOf = (buffer: GPUBuffer) => gpu.createBindGroup({ layout: areasLayout, entries: [{ binding: 0, resource: { buffer } }] });
  const everything = gpu.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  gpu.queue.writeBuffer(everything, 0, Float32Array.of(0, 0, 1, 1));
  const whole = areasOf(everything);

  return {
    /** The areas that lie at the beginning of a buffer. */
    areasOf,
    /** Prepares a picture, and gives what makes its levels whenever its finest one has changed. */
    of(texture: GPUTexture) {
      const sidesOf = (level: number) => [texture.width, texture.height].map((side) => Math.max(side >> level, 1));
      const viewOf = (baseMipLevel: number) => texture.createView({ baseMipLevel, mipLevelCount: 1 });
      const steps = stepsOf(sidesOf, texture.mipLevelCount - 1).map(({ finer, levels }) => {
        const { layout, pipeline } = pipelineOf(texture.format, levels);
        return {
          finer, pipeline, groups: sidesOf(finer + 1).map((side) => Math.ceil(side / SIDE)),
          pictures: gpu.createBindGroup({ layout, entries: [
            { binding: 0, resource: viewOf(finer) }, { binding: 1, resource: clamped },
            ...Array.from({ length: levels }, (_, index) => ({ binding: index + 2, resource: viewOf(finer + 1 + index) })),
          ] }),
        };
      });
      return (pass: GPUComputePassEncoder, changed?: Squares) => {
        for (const { finer, pipeline, pictures, groups } of steps) {
          // The coarser levels are so small that it does not pay to look for what has changed in them.
          const squares = finer < COARSE ? changed : undefined;
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, pictures);
          pass.setBindGroup(1, squares?.areas ?? whole);
          if (squares) pass.dispatchWorkgroups(ACROSS, ACROSS, squares.count);
          else pass.dispatchWorkgroups(groups[0], groups[1]);
        }
      };
    },
  };
}
