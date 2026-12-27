import { frameSizeOf } from '../device';
import './globals';
import { WHOLE } from './whole';

const SHADER = `${WHOLE}
@group(0) @binding(0) var film: texture_external;
@group(0) @binding(1) var clamped: sampler;
/** A pixel may be up to twice as wide as one of the film. Then it takes the mean of four places in it, which come together where both are of a size. */
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let apart = (fwidth(in.at) - 1. / vec2f(textureDimensions(film))) / 2.;
  var sum = vec4f(0.);
  for (var place = 0u; place < 4u; place++) { sum += textureSampleBaseClampToEdge(film, clamped, in.at + apart * (vec2f(vec2u(place & 1u, place >> 1u)) * 2. - 1.)); }
  return sum / 4.;
}
`;

/** Takes the frames of a film from their decoder. */
export function createFrames(gpu: GPUDevice, clamped: GPUSampler, format: GPUTextureFormat) {
  const module = gpu.createShaderModule({ label: 'frames', code: SHADER });
  const pipeline = gpu.createRenderPipeline({ label: 'frames', layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format }] } });

  return (source: VideoFrame, width: number) => {
    const picture = gpu.createTexture({ label: 'frame', size: [...frameSizeOf(source, width)], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    const encoder = gpu.createCommandEncoder({ label: 'frame of a film' });
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: picture.createView(), loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, gpu.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: gpu.importExternalTexture({ source }) }, { binding: 1, resource: clamped }] }));
    pass.draw(3);
    pass.end();
    gpu.queue.submit([encoder.finish()]);
    return picture;
  };
}
