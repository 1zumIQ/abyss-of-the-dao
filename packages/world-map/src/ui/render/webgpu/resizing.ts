import { levelsOf, STRIP, type Device } from '../device';
import type { Plane } from '../pipelines';
import { WHOLE } from '../shaders/whole';
import './globals';

export const FORMATS = { colour: 'rgba8unorm', grey: 'r8unorm', fine: 'rgba16float' } as const satisfies Record<Plane['format'], GPUTextureFormat>;
export const LINEAR = { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' } as const;

const SHADER = `${WHOLE}
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var clamped: sampler;
/** In the middle of four finer pixels the sampler gives their mean. */
@fragment fn fragment(in: Between) -> @location(0) vec4f { return textureSampleLevel(picture, clamped, in.at, 0.); }
`;

/** Draws pictures in another size: a painting that has fewer pixels than the canvas, and the coarser levels of a picture, which WebGPU leaves to its users. */
export function createResizing(gpu: GPUDevice, clamped: GPUSampler) {
  const module = gpu.createShaderModule({ label: 'resizing', code: SHADER });
  const layout = gpu.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} }, { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} }] });
  const pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  const pipelineOf = (format: GPUTextureFormat) => {
    const pipeline = pipelines.get(format) ?? gpu.createRenderPipeline({
      label: `resizing ${format}`, layout: gpu.createPipelineLayout({ bindGroupLayouts: [layout] }), vertex: { module }, fragment: { module, targets: [{ format }] },
    });
    pipelines.set(format, pipeline);
    return pipeline;
  };
  /** Prepares a level of a picture, and gives what draws it over all that a pass paints on, which has the same format. */
  const resized = (texture: GPUTexture, baseMipLevel = 0) => {
    const pipeline = pipelineOf(texture.format);
    const group = gpu.createBindGroup({ layout, entries: [{ binding: 0, resource: texture.createView({ baseMipLevel, mipLevelCount: 1 }) }, { binding: 1, resource: clamped }] });
    return (pass: GPURenderPassEncoder) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
    };
  };

  return {
    resized,
    *upload(source: Parameters<Device['texture']>[0], keeping: Parameters<Device['texture']>[1]) {
      const format = keeping === 'pairs' ? 'rg8unorm' : FORMATS[keeping === 'grey' ? 'grey' : 'colour'];
      const { width, height } = source;
      const plain = gpu.createTexture({
        size: [width, height], format, mipLevelCount: keeping === 'pairs' ? 1 : levelsOf(width, height),
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      if ('data' in source) gpu.queue.writeTexture({ texture: plain }, source.data, { bytesPerRow: source.data.byteLength / height }, [width, height]);
      else {
        for (let y = 0; y < height; y += STRIP) {
          gpu.queue.copyExternalImageToTexture({ source, origin: [0, y] }, { texture: plain, origin: [0, y], premultipliedAlpha: true }, [width, Math.min(STRIP, height - y)]);
          yield;
        }
      }
      if (keeping === 'pairs') return plain;
      const encoder = gpu.createCommandEncoder({ label: 'levels of a picture' });
      for (let level = 1; level < plain.mipLevelCount; level += 1) {
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: plain.createView({ baseMipLevel: level, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }] });
        resized(plain, level - 1)(pass);
        pass.end();
      }
      gpu.queue.submit([encoder.finish()]);
      return plain;
    },
  };
}
