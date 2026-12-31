import { BLOCK, blocksIn, FAMILIES, packersFor, type Packed, type Packing, type Way } from '../packing';
import { packingOf } from '../shaders/packing';
import './globals';
import type { WhenMade } from './when-made';

/** Blocks along a side of a workgroup, and bytes of which the rows of a copy have to be a multiple. */
const [SIDE, ROW] = [8, 256];
const FORMATS = { bc7: 'bc7-rgba-unorm', bc4: 'bc4-r-unorm', astc: 'astc-4x4-unorm', eac: 'eac-r11unorm' } as const satisfies Record<Way, GPUTextureFormat>;

const shaderOf = ({ way, bytes, channels }: Packing) => `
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

function layoutOf(plain: GPUTexture, packing: Packing) {
  let size = 0;
  const levels = blocksIn(plain, plain.mipLevelCount, packing).map(({ level: mipLevel, across, up }) => {
    const [offset, bytesPerRow] = [size, Math.ceil((across * packing.bytes) / ROW) * ROW];
    size += bytesPerRow * up;
    return { mipLevel, across, up, bytesPerRow, offset };
  });
  return { size, levels };
}

/** Only an explicit check in an isolated worker requests readable textures. */
export type BlockLevels = ReturnType<typeof layoutOf>['levels'];
type Inspect = (buffer: GPUBuffer, texture: GPUTexture, levels: BlockLevels) => void;

/** Packs pictures on the graphics card itself, into a quarter of their memory at most, from which it also reads them faster. */
export function createPacking(gpu: GPUDevice, whenMade: WhenMade, only?: Packed) {
  // Every card that WebGPU runs on reads one of the families.
  const table = FAMILIES[gpu.features.has('texture-compression-bc') ? 'desktop' : 'mobile'];
  const pipelines = new Map<string, GPUComputePipeline>();
  const entries = packersFor<Packing>(table, only);
  for (const [keeping, packed] of entries) {
    const module = gpu.createShaderModule({ label: 'packing', code: shaderOf(packed) });
    whenMade('packing', gpu.createComputePipelineAsync({ label: 'packing', layout: 'auto', compute: { module } }), (pipeline) => { pipelines.set(keeping, pipeline); });
  }

  return {
    format: FORMATS[table.packed.way],
    get ready() { return pipelines.size === entries.length; },
    /** Gives a packed copy of a picture with all its levels, made step by step. */
    *pack(plain: GPUTexture, keeping: Packed, inspect?: Inspect): Generator<undefined, GPUTexture, undefined> {
      const [{ width, height }, packing, pipeline] = [plain, table[keeping], pipelines.get(keeping)];
      if (!pipeline) throw new Error('The map took a picture before it could pack one');
      const { size, levels } = layoutOf(plain, packing);
      const picture = gpu.createTexture({ label: keeping, size: [width * packing.channels, height], format: FORMATS[packing.way], mipLevelCount: levels.length, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | (inspect ? GPUTextureUsage.COPY_SRC : 0) });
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
      inspect?.(blocks, picture, levels);
      blocks.destroy();
      return picture;
    },
  };
}
