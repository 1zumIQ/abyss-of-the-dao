/** What the programs share that work on the graphics card: they are WGSL and TypeScript on a page that `browser.ts` opens. */

/** Opens the graphics card with all the room that it has. */
export async function openGpu(...features: string[]) {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('There is no graphics card');
  const { maxBufferSize, maxStorageBufferBindingSize, maxStorageBuffersPerShaderStage } = adapter.limits;
  const gpu = await adapter.requestDevice({ requiredFeatures: features as GPUFeatureName[], requiredLimits: { maxBufferSize, maxStorageBufferBindingSize, maxStorageBuffersPerShaderStage } });
  gpu.addEventListener('uncapturederror', ({ error }) => { throw new Error(error.message); });
  return gpu;
}

/** What a kernel is given, by the names that its shader has for it. */
export type Given<Names extends string> = Partial<Record<Names, GPUTexture | GPUBuffer | GPUSampler>>;
export type Groups = readonly [across: number, down: number, deep?: number];

/** The kernels of a shader, which finds what it is given under these numbers. */
export function kernelsOf<Names extends string>(gpu: GPUDevice, code: string, bindings: Readonly<Record<Names, number>>) {
  const module = gpu.createShaderModule({ code });
  /** One of them, with what in it is settled once and for all. */
  return (entryPoint: string, constants: Readonly<Record<string, number>> = {}) => {
    const pipeline = gpu.createComputePipeline({ layout: 'auto', compute: { module, entryPoint, constants } });
    return (pass: GPUComputePassEncoder, given: Given<Names>, [across, down, deep]: Groups) => {
      const entries = Object.entries(given).map(([name, resource]) => ({ binding: bindings[name as Names], resource: resource as GPUBindingResource }));
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, gpu.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }));
      pass.dispatchWorkgroups(across, down, deep);
    };
  };
}

/** Records work for the graphics card, and has it done. */
export function compute(gpu: GPUDevice, record: (pass: GPUComputePassEncoder) => void) {
  const encoder = gpu.createCommandEncoder();
  const pass = encoder.beginComputePass();
  record(pass);
  pass.end();
  gpu.queue.submit([encoder.finish()]);
}

const BYTES: Readonly<Partial<Record<GPUTextureFormat, number>>> = { rgba8unorm: 4, rgba16float: 8 };
/** What a picture holds, row after row. */
export async function bytesOf(gpu: GPUDevice, picture: GPUTexture) {
  const { width, height, format } = picture;
  const row = width * (BYTES[format] ?? NaN);
  // The rows of a copy begin at multiples of 256 bytes.
  const stride = Math.ceil(row / 256) * 256;
  const copy = gpu.createBuffer({ size: stride * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = gpu.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture: picture }, { buffer: copy, bytesPerRow: stride }, [width, height]);
  gpu.queue.submit([encoder.finish()]);
  await copy.mapAsync(GPUMapMode.READ);
  const all = new Uint8Array(copy.getMappedRange());
  const bytes = new Uint8Array(row * height);
  for (let y = 0; y < height; y += 1) bytes.set(all.subarray(stride * y, stride * y + row), row * y);
  copy.destroy();
  return bytes;
}

/** Hands something in to the program that opened the page, and waits until that has taken it. */
export async function give(bytes: Uint8Array<ArrayBuffer>, note: unknown = null) {
  // Playwright copies plain bytes through its own connection to the browser, which takes twenty times as long as a blob.
  const { ok, statusText } = await fetch(`/given?${encodeURIComponent(JSON.stringify(note))}`, { method: 'POST', body: new Blob([bytes]) });
  if (!ok) throw new Error(`What the page has made was not taken: ${statusText}`);
}

/** Hands in what was drawn, as a PNG. */
export const giveDrawing = async (drawing: OffscreenCanvas, note?: unknown) => give(new Uint8Array(await (await drawing.convertToBlob()).arrayBuffer()), note);
