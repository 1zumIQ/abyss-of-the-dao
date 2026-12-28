import type { Keeping } from '../../art/index';
import { packingOf, type Way } from '../shaders/packing';
import './globals';
import type { WhenMade } from './when-made';

/** Blocks along a side of a workgroup, pixels along a side of a block, and bytes of which the rows of a copy have to be a multiple. */
const [SIDE, BLOCK, ROW] = [8, 4, 256];
/** How a block lies in memory, and how many of the channels stand side by side, each packed by itself. */
type Packed = Readonly<{ way: Way; format: GPUTextureFormat; bytes: number; channels: number }>;
const tableOf = (colours: Pick<Packed, 'way' | 'format'>, channel: Pick<Packed, 'way' | 'format'>): Readonly<Record<Exclude<Keeping, 'exact'>, Packed>> => ({
  packed: { ...colours, bytes: 16, channels: 1 }, apart: { ...channel, bytes: 8, channels: 3 }, grey: { ...channel, bytes: 8, channels: 1 },
});
/** Every card that WebGPU runs on reads one of these families. */
const [DESKTOP, MOBILE] = [
  tableOf({ way: 'bc7', format: 'bc7-rgba-unorm' }, { way: 'bc4', format: 'bc4-r-unorm' }),
  tableOf({ way: 'astc', format: 'astc-4x4-unorm' }, { way: 'eac', format: 'eac-r11unorm' }),
];

const shaderOf = ({ way, bytes, channels }: Packed) => `
@group(0) @binding(0) var plain: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> blocks: array<vec${bytes / 4}u>;
${packingOf(way)}
@compute @workgroup_size(${SIDE}, ${SIDE}) fn pack(@builtin(global_invocation_id) id: vec3u) {
  let size = (textureDimensions(plain) + ${BLOCK - 1}u) / ${BLOCK}u; let across = size.x * ${channels}u;
  if (id.x >= across || id.y >= size.y) { return; }
  let row = (across + ${ROW / bytes - 1}u) / ${ROW / bytes}u * ${ROW / bytes}u;
  blocks[id.y * row + id.x] = blockOf(vec2i(vec2u(id.x % size.x, id.y)), id.x / size.x).${bytes === 16 ? 'xyzw' : 'xy'};
}
`;

/** Every channel must end on a whole block at every mip, including non-power-of-two sheets. */
export function channelLevels(width: number) {
  let count = 1;
  for (let pixels = width / 2; pixels >= BLOCK && pixels % BLOCK === 0; pixels /= 2) count++;
  return count;
}

/** Packs pictures on the graphics card itself, into a quarter of their memory at most, from which it also reads them faster. */
export function createPacking(gpu: GPUDevice, whenMade: WhenMade) {
  const table = gpu.features.has('texture-compression-bc') ? DESKTOP : MOBILE;
  const pipelines = new Map<string, GPUComputePipeline>();
  for (const [keeping, packed] of Object.entries(table)) {
    const module = gpu.createShaderModule({ label: 'packing', code: shaderOf(packed) });
    whenMade(gpu.createComputePipelineAsync({ label: 'packing', layout: 'auto', compute: { module } }), (pipeline) => { pipelines.set(keeping, pipeline); });
  }

  return {
    get ready() { return pipelines.size === Object.keys(table).length; },
    /** Gives a packed copy of a picture with all its levels, made step by step. */
    *pack(plain: GPUTexture, keeping: keyof typeof table): Generator<undefined, GPUTexture, undefined> {
      const [{ width, height }, { format, bytes, channels }, pipeline] = [plain, table[keeping], pipelines.get(keeping)];
      if (!pipeline) throw new Error('The map took a picture before it could pack one');
      const mipLevelCount = channels > 1 ? channelLevels(width) : plain.mipLevelCount;
      let size = 0;
      const levels = Array.from({ length: mipLevelCount }, (_, mipLevel) => {
        const [own, up] = [width, height].map((side) => Math.ceil(Math.max(side >> mipLevel, 1) / BLOCK));
        const [across, offset] = [own * channels, size];
        const bytesPerRow = Math.ceil((across * bytes) / ROW) * ROW;
        size += bytesPerRow * up;
        return { mipLevel, across, up, bytesPerRow, offset };
      });
      const picture = gpu.createTexture({ label: keeping, size: [width * channels, height], format, mipLevelCount, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      const blocks = gpu.createBuffer({ label: 'packing', size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
      const layout = pipeline.getBindGroupLayout(0);
      // The finest level is three quarters of the work, so all others go together.
      for (const together of [levels.slice(0, 1), levels.slice(1)]) {
        const encoder = gpu.createCommandEncoder({ label: 'packing' });
        const pass = encoder.beginComputePass({ label: 'packing' });
        pass.setPipeline(pipeline);
        for (const { mipLevel, across, up, bytesPerRow, offset } of together) {
          pass.setBindGroup(0, gpu.createBindGroup({ layout, entries: [
            { binding: 0, resource: plain.createView({ baseMipLevel: mipLevel, mipLevelCount: 1 }) }, { binding: 1, resource: { buffer: blocks, offset, size: bytesPerRow * up } },
          ] }));
          pass.dispatchWorkgroups(Math.ceil(across / SIDE), Math.ceil(up / SIDE));
        }
        pass.end();
        for (const { mipLevel, across, up, bytesPerRow, offset } of together) encoder.copyBufferToTexture({ buffer: blocks, offset, bytesPerRow }, { texture: picture, mipLevel }, [across * BLOCK, up * BLOCK]);
        gpu.queue.submit([encoder.finish()]);
        yield;
      }
      blocks.destroy();
      return picture;
    },
  };
}
