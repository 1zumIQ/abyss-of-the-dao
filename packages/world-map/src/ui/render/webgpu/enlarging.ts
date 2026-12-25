import './globals';

const SHADER = `
@group(0) @binding(0) var painting: texture_2d<f32>;
@group(0) @binding(1) var clamped: sampler;
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@builtin(vertex_index) index: u32) -> Between {
  let at = vec2f(vec2u((index << 1u) & 2u, index & 2u));
  return Between(vec4f(at.x * 2. - 1., 1. - at.y * 2., 0., 1.), at);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f { return textureSampleLevel(painting, clamped, in.at, 0.); }
`;

/** Brings a painting that has fewer pixels than the canvas onto all of it. */
export function createEnlarging(gpu: GPUDevice, clamped: GPUSampler, format: GPUTextureFormat) {
  const module = gpu.createShaderModule({ label: 'enlarging', code: SHADER });
  const pipeline = gpu.createRenderPipeline({ label: 'enlarging', layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format }] } });

  /** Prepares a painting, and gives what draws it. */
  return (painting: GPUTexture) => {
    const group = gpu.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: painting.createView() }, { binding: 1, resource: clamped }] });
    return (pass: GPURenderPassEncoder) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
    };
  };
}
