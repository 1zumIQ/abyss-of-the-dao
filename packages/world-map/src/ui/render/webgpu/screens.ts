import type { Screen } from '../device';
import './globals';

/** Every pixel of a film goes to the pixel of the texture that is its own. */
const SHADER = `
@group(0) @binding(0) var film: texture_external;
@vertex fn vertex(@builtin(vertex_index) corner: u32) -> @builtin(position) vec4f { return vec4f(f32(corner & 1u) * 4. - 1., f32(corner >> 1u) * 4. - 1., 0., 1.); }
@fragment fn fragment(@builtin(position) at: vec4f) -> @location(0) vec4f { return textureLoad(film, vec2u(at.xy)); }
`;

/**
 * Makes textures that show one picture of a film after another. A picture is read as its decoder left it: Firefox copies none into a texture, and Safari does that only slowly. Gives nothing where a browser
 * does not know this way, as Firefox on some systems.
 */
export function createScreens(gpu: GPUDevice, format: GPUTextureFormat) {
  if (!('importExternalTexture' in gpu)) return undefined;
  let pipeline: GPURenderPipeline | undefined;
  /** Only few readers ever see a film, so what lays it down is made for the first of them. */
  const made = () => {
    const module = gpu.createShaderModule({ label: 'films', code: SHADER });
    return gpu.createRenderPipeline({ label: 'films', layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format }] } });
  };
  return (width: number, height: number): Readonly<{ screen: Screen; view: GPUTextureView }> => {
    const texture = gpu.createTexture({ label: 'film', size: [width, height], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    const view = texture.createView();
    const screen: Screen = {
      release() { texture.destroy(); },
      show(frame) {
        pipeline ??= made();
        const encoder = gpu.createCommandEncoder({ label: 'a picture of a film' });
        const pass = encoder.beginRenderPass({ label: 'a picture of a film', colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, gpu.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: gpu.importExternalTexture({ source: frame }) }] }));
        pass.draw(3);
        pass.end();
        gpu.queue.submit([encoder.finish()]);
      },
    };
    return { screen, view };
  };
}
