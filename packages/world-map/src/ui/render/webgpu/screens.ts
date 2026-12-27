import type { Screen } from '../device';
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

/** Makes the textures on which films show. A picture is read right where its decoder left it: copied from there it takes Safari seven times as long, and Firefox copies none at all. */
export function createScreens(gpu: GPUDevice, clamped: GPUSampler, format: GPUTextureFormat) {
  let pipeline: GPURenderPipeline | undefined;
  /** Few readers ever see a film, so what lays it down is made for the first of them. */
  const made = () => {
    const module = gpu.createShaderModule({ label: 'films', code: SHADER });
    return gpu.createRenderPipeline({ label: 'films', layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format }] } });
  };
  return (width: number, height: number): Readonly<{ screen: Screen; view: GPUTextureView }> => {
    const texture = gpu.createTexture({ label: 'film', size: [width, height], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    const view = texture.createView();
    return { view, screen: {
      release() { texture.destroy(); },
      show(picture) {
        pipeline ??= made();
        const encoder = gpu.createCommandEncoder({ label: 'a picture of a film' });
        const pass = encoder.beginRenderPass({ label: 'a picture of a film', colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, gpu.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: gpu.importExternalTexture({ source: picture }) }, { binding: 1, resource: clamped }] }));
        pass.draw(3);
        pass.end();
        gpu.queue.submit([encoder.finish()]);
      },
    } };
  };
}
