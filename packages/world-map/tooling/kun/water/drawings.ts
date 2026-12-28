import type { Given } from '../../kit/gpu';

/** The format of what tells how near something is that was drawn. */
export const DEPTH = 'depth32float';

/** The programs of a shader that draw. They find what they are given as its kernels do (`kernelsOf` in the kit). */
export function drawingsOf<Names extends string>(
  gpu: GPUDevice, code: string, bindings: Readonly<Record<Names, number>>,
) {
  const module = gpu.createShaderModule({ code });
  /** One of them, with what it is given once and for all. It draws strips onto such pictures and a depth, and they hide what is farther away. */
  return (vertex: string, fragment: string, onto: readonly GPUTexture[], given: Given<Names>) => {
    const pipeline = gpu.createRenderPipeline({
      layout: 'auto', vertex: { module, entryPoint: vertex }, primitive: { topology: 'triangle-strip' },
      fragment: { module, entryPoint: fragment, targets: onto.map(({ format }) => ({ format })) },
      depthStencil: { format: DEPTH, depthCompare: 'less-equal', depthWriteEnabled: true },
    });
    const group = gpu.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: Object.entries(given).map(([name, resource]) => (
        { binding: bindings[name as Names], resource: resource as GPUBindingResource })),
    });
    return (pass: GPURenderPassEncoder) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      return pass;
    };
  };
}
