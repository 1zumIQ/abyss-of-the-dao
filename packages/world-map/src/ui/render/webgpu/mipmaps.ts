import './globals';
import { WHOLE } from './whole';

const SHADER = `${WHOLE}
@group(0) @binding(0) var finer: texture_2d<f32>;
@group(0) @binding(1) var clamped: sampler;
/** In the middle of four finer pixels the sampler gives their mean. */
@fragment fn fragment(in: Between) -> @location(0) vec4f { return textureSampleLevel(finer, clamped, in.at, 0.); }
`;

/** Makes coarser levels of pictures, each from the one before, which WebGPU leaves to its users. */
export function createMipmaps(gpu: GPUDevice, clamped: GPUSampler) {
  const module = gpu.createShaderModule({ label: 'mipmaps', code: SHADER });
  const layout = gpu.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} }, { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} }] });
  const pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  const pipelineOf = (format: GPUTextureFormat) => {
    const pipeline = pipelines.get(format) ?? gpu.createRenderPipeline({
      label: `mipmaps ${format}`, layout: gpu.createPipelineLayout({ bindGroupLayouts: [layout] }), vertex: { module }, fragment: { module, targets: [{ format }] },
    });
    pipelines.set(format, pipeline);
    return pipeline;
  };

  /** Prepares a picture, and gives what fills its levels whenever its finest one has changed. */
  return (texture: GPUTexture) => {
    const pipeline = pipelineOf(texture.format);
    const steps = Array.from({ length: texture.mipLevelCount - 1 }, (_, level) => ({
      group: gpu.createBindGroup({ layout, entries: [{ binding: 0, resource: texture.createView({ baseMipLevel: level, mipLevelCount: 1 }) }, { binding: 1, resource: clamped }] }),
      attachment: { view: texture.createView({ baseMipLevel: level + 1, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' } satisfies GPURenderPassColorAttachment,
    }));
    return (encoder: GPUCommandEncoder) => {
      for (const { group, attachment } of steps) {
        const pass = encoder.beginRenderPass({ colorAttachments: [attachment] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.draw(3);
        pass.end();
      }
    };
  };
}
