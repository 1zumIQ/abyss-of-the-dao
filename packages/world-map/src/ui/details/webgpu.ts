import * as Effect from 'effect/Effect';
import { atOnce } from '../render/device';
import { BLOCK } from '../render/packing';
import { WHOLE } from '../render/shaders/whole';
import { createPacking, type BlockLevels } from '../render/webgpu/packing';
import { createResizing, FORMATS, LINEAR } from '../render/webgpu/resizing';
import type { Tile } from './contract';
import { side } from './inputs';
import { mips, type Check, type Send } from './pixels';

const bytes = side * side * 4;
const buffer = (gpu: GPUDevice, size: number) => gpu.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

// Keep the view valid until this tile's measurements finish. Never clone the full readback into JS.
const read = (result: GPUBuffer) => Effect.gen(function* () {
  yield* Effect.addFinalizer(() => Effect.sync(() => { result.destroy(); }));
  yield* Effect.tryPromise(() => result.mapAsync(GPUMapMode.READ));
  return result.getMappedRange();
});

/** Compare every encoded color block with the texture bytes, skipping alignment padding. */
function capture(gpu: GPUDevice, tile: Tile, send: Send, blocks: GPUBuffer, texture: GPUTexture, levels: BlockLevels) {
  const copy = buffer(gpu, blocks.size * 2);
  const encoder = gpu.createCommandEncoder();
  encoder.copyBufferToBuffer(blocks, 0, copy, 0, blocks.size);
  for (const { mipLevel, across, up, offset, bytesPerRow } of levels) {
    encoder.copyTextureToBuffer({ texture, mipLevel }, { buffer: copy, offset: offset + blocks.size, bytesPerRow }, [across * BLOCK, up * BLOCK]);
  }
  gpu.queue.submit([encoder.finish()]);
  return Effect.gen(function* () {
    const data = new Uint32Array(yield* read(copy));
    const half = data.length / 2;
    let total = 0, different = 0, empty = 0;
    for (const { offset, bytesPerRow, across, up } of levels) {
      for (let y = 0; y < up; y++) {
        const row = (offset + y * bytesPerRow) / 4;
        for (let i = row; i < row + across * 4; i += 4) {
          total++;
          if (data[i] !== data[i + half] || data[i + 1] !== data[i + half + 1] || data[i + 2] !== data[i + half + 2] || data[i + 3] !== data[i + half + 3]) different++;
          // The map's ASTC block begins with a fixed 17-bit header, then six eight-bit RGB endpoints.
          if (texture.format === 'astc-4x4-unorm' && ((data[i] >>> 17) | data[i + 1] | (data[i + 2] & 1)) === 0) empty++;
        }
      }
    }
    send({ kind: 'blocks', tile, total, different, empty, first: Array.from(data.subarray(0, 4)) });
  });
}

/** Read exact texels at three mip levels and the filtered picture as the map sees it. */
function reader(gpu: GPUDevice, sampler: GPUSampler) {
  const module = gpu.createShaderModule({ code: WHOLE + `
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var linear: sampler;
@fragment fn texel(in: Between) -> @location(0) vec4f {
  return textureLoad(picture, vec2i(in.at * vec2f(textureDimensions(picture, 0))), 0);
}
@fragment fn filtered(in: Between) -> @location(0) vec4f { return textureSample(picture, linear, in.at); }
` });
  const pipeline = (entryPoint: string) => gpu.createRenderPipeline({ layout: 'auto', vertex: { module }, fragment: { module, entryPoint, targets: [{ format: FORMATS.colour }] } });
  const exact = pipeline('texel'), sample = pipeline('filtered');
  const output = gpu.createTexture({ size: [side, side], format: FORMATS.colour, usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.RENDER_ATTACHMENT });
  return (texture: GPUTexture) => Effect.gen(function* () {
    const result = buffer(gpu, (mips.length + 1) * bytes);
    const encoder = gpu.createCommandEncoder();
    for (let i = 0; i <= mips.length; i++) {
      const filtered = i === mips.length;
      const program = filtered ? sample : exact;
      const view = texture.createView(filtered ? {} : { baseMipLevel: mips[i], mipLevelCount: 1 });
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: output.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
      pass.setPipeline(program);
      pass.setBindGroup(0, gpu.createBindGroup({ layout: program.getBindGroupLayout(0), entries: [
        { binding: 0, resource: view }, ...(filtered ? [{ binding: 1, resource: sampler }] : []),
      ] }));
      pass.draw(3);
      pass.end();
      encoder.copyTextureToBuffer({ texture: output }, { buffer: result, offset: i * bytes, bytesPerRow: side * 4 }, [side, side]);
    }
    gpu.queue.submit([encoder.finish()]);
    const all = new Uint8Array(yield* read(result));
    return { levels: mips.map((_, i) => all.subarray(i * bytes, (i + 1) * bytes)), filtered: [all.subarray(mips.length * bytes)] };
  });
}

export const webgpu = Effect.fn('map.checkWebGPU')(function* (gpu: GPUDevice, send: Send) {
  const sampler = gpu.createSampler(LINEAR);
  const resizing = createResizing(gpu, sampler);
  let ready: Effect.Effect<void, Error> = Effect.void;
  const packing = createPacking(gpu, (_, promise, take) => {
    ready = Effect.tryPromise(() => promise).pipe(Effect.map(take));
  }, 'packed');
  send({ kind: 'device', api: 'WebGPU', format: packing.format });
  const sample = reader(gpu, sampler);
  yield* ready;
  const check: Check = (bitmap, tile, show) => Effect.gen(function* () {
    const plain = atOnce(resizing.upload(bitmap, 'packed'));
    const before = yield* sample(plain);
    show('uploaded', before.levels);
    let compare: ReturnType<typeof capture> = Effect.void;
    const packed = atOnce(packing.pack(plain, 'packed', (blocks, texture, levels) => {
      plain.destroy();
      compare = capture(gpu, tile, send, blocks, texture, levels);
    }));
    const after = yield* sample(packed);
    yield* compare;
    show('compressed', after.levels, before.levels);
    show('sampled', after.filtered, before.filtered);
    packed.destroy();
  });
  return check;
});
