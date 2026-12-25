import './globals';

const shaderOf = (planes: number) => {
  const each = Array.from({ length: planes }, (_, index) => index);
  return `
${each.map((index) => `@group(0) @binding(${index}) var plane${index}: texture_2d<f32>;`).join('\n')}
struct Planes { ${each.map((index) => `@location(${index}) plane${index}: vec4f`).join(', ')} }
@vertex fn vertex(@builtin(vertex_index) index: u32, @location(0) area: vec4f) -> @builtin(position) vec4f {
  let at = select(area.xy, area.zw, vec2<bool>((index & 1u) == 1u, index > 1u));
  return vec4f(at.x * 2. - 1., 1. - at.y * 2., 0., 1.);
}
@fragment fn fragment(@builtin(position) position: vec4f) -> Planes { let at = vec2i(position.xy); return Planes(${each.map((index) => `textureLoad(plane${index}, at, 0)`).join(', ')}); }
`;
};

/** Gives what lays areas of some pictures on others of the same kinds. The areas are rows of a vertex buffer. */
export function copiesOf(gpu: GPUDevice, textures: readonly GPUTexture[]) {
  const module = gpu.createShaderModule({ label: 'copy', code: shaderOf(textures.length) });
  const pipeline = gpu.createRenderPipeline({
    label: 'copy', layout: 'auto', fragment: { module, targets: textures.map(({ format }) => ({ format })) }, primitive: { topology: 'triangle-strip' },
    vertex: { module, buffers: [{ arrayStride: 16, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }] }] },
  });
  const group = gpu.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: textures.map((texture, binding) => ({ binding, resource: texture.createView() })) });
  return (pass: GPURenderPassEncoder, areas: GPUBuffer, count: number) => {
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.setVertexBuffer(0, areas);
    pass.draw(4, count);
  };
}
