import type { Given } from '../../kit/gpu';

/** What is drawn lies over what is there by as much as it covers. Its colours are times that already. */
const LAID = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } as const;
/** The format of what tells how near something is that was drawn. */
export const DEPTH = 'depth32float';

/** The programs of a shader that draw. They find what they are given as its kernels do (`kernelsOf` in the kit). */
export function drawingsOf<Names extends string>(
  gpu: GPUDevice, code: string, bindings: Readonly<Record<Names, number>>,
) {
  const module = gpu.createShaderModule({ code });
  /**
   * One of them, with what it is given once and for all. It draws strips onto such pictures and a depth. They hide what
   * is farther away, unless they `lie` on what is there: then that shows through, and they hide nothing.
   */
  return (vertex: string, fragment: string, onto: readonly GPUTexture[], given: Given<Names>, lie = false) => {
    const pipeline = gpu.createRenderPipeline({
      layout: 'auto', vertex: { module, entryPoint: vertex }, primitive: { topology: 'triangle-strip' },
      fragment: {
        module, entryPoint: fragment,
        targets: onto.map(({ format }) => (lie ? { format, blend: { color: LAID, alpha: LAID } } : { format })),
      },
      depthStencil: { format: DEPTH, depthCompare: 'less-equal', depthWriteEnabled: !lie },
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

/** What a buffer holds. */
export async function heldBy(gpu: GPUDevice, buffer: GPUBuffer) {
  const copy = gpu.createBuffer({ size: buffer.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = gpu.createCommandEncoder();
  encoder.copyBufferToBuffer(buffer, copy);
  gpu.queue.submit([encoder.finish()]);
  await copy.mapAsync(GPUMapMode.READ);
  const held = copy.getMappedRange().slice(0);
  copy.destroy();
  return held;
}
