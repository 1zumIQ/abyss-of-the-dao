import source from './fire.wgsl?raw';
import { FINE, MOST_BEDS, PACE, STEPS, type Bed, type Fire, type Triple } from './fire';

declare global {
  interface Window {
    /** Works a fire out and gives its pictures, one after the other and layer after layer, as bytes in base 64. */
    bake: typeof bake;
    take(picture: string): Promise<void>;
  }
}
window.bake = bake;

/** Where the shader looks for what it is given. */
const BINDINGS = {
  fire: 0, clamped: 1, tiled: 2, noise: 3, velocity: 4, gas: 5, field: 6, carried: 7, returned: 8, spreads: 9, pressure: 10,
  out: 11, outSpreads: 12, pressureOut: 13, shown: 14,
} as const;
type Given = Partial<Record<keyof typeof BINDINGS, GPUTexture>>;
/** What each kernel reads besides the fire and the textures that it is given. */
const SAMPLERS: Readonly<Record<string, readonly ('clamped' | 'tiled' | 'noise')[]>> = {
  carry: ['clamped', 'tiled'], mend: ['clamped', 'tiled'], push: ['tiled', 'noise'], burn: ['tiled', 'noise'], show: ['clamped', 'tiled'],
};

const cells = ([x, y, z]: Triple): Triple => [x * FINE, y * FINE, z * FINE];
/** A bed as the shader has it, field after field. */
const numbersOfBed = (bed: Bed) => [
  ...cells(bed.at), bed.turn, ...cells(bed.half), bed.grain * FINE, ...cells(bed.throws), bed.hold,
  bed.fuel, bed.heat, bed.uneven, bed.changes,
];
const numbersOf = (fire: Fire, time: number) => new Float32Array([
  ...cells(fire.size), FINE,
  time, 1 / (PACE * STEPS), fire.seed * .37, fire.beds.length,
  ...cells(fire.wind.speed), fire.wind.hold,
  fire.lift * FINE, fire.cools, fire.coolsHot, fire.burns,
  fire.stir.strength * FINE, fire.stir.wide * FINE, fire.stir.rises * FINE, fire.stir.inWind,
  fire.sheet, fire.sheetWide, fire.core, fire.fades,
  fire.glow / FINE, fire.cover, fire.dark, fire.threads,
  ...(fire.lee ?? [0, 0, 0, 0]).map((v) => v * FINE),
  ...fire.view.map((v) => v * FINE),
  ...fire.picture, fire.lull * FINE, fire.round ? 1 : 0,
  fire.smooths, 0, 0, 0,
  ...fire.beds.flatMap(numbersOfBed),
]);
/** The bytes of a fire with the most beds. */
const ROOM = (44 + MOST_BEDS * 16) * 4;

/** Clouds of no size of their own. The same seed always gives the same. */
function noiseOf(seed: number) {
  let state = seed * 7919 + 1;
  return Uint8Array.from({ length: 64 ** 3 * 4 }, () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state / 0x7fffffff) * 256;
  });
}

async function bake(fire: Fire) {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('There is no graphics card');
  const { maxBufferSize, maxStorageBufferBindingSize } = adapter.limits;
  const gpu = await adapter.requestDevice({ requiredLimits: { maxBufferSize, maxStorageBufferBindingSize } });
  gpu.addEventListener('uncapturederror', ({ error }) => { throw new Error(error.message); });

  const size = cells(fire.size);
  const [width, height] = fire.picture;
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC;
  const field = (format: GPUTextureFormat = 'rgba16float') => gpu.createTexture({ size: [...size], dimension: '3d', format, usage });
  const [spreads, pressure] = [field('r32float'), field('r32float')];
  const seen = gpu.createTexture({ size: [width, height], format: 'rgba16float', usage });
  const noise = gpu.createTexture({
    size: [64, 64, 64], dimension: '3d', format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  gpu.queue.writeTexture({ texture: noise }, noiseOf(fire.seed), { bytesPerRow: 256, rowsPerImage: 64 }, [64, 64, 64]);
  const uniform = gpu.createBuffer({ size: ROOM, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const linear = { magFilter: 'linear', minFilter: 'linear' } as const;
  const around = { addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' } as const;
  const shared = { clamped: gpu.createSampler(linear), tiled: gpu.createSampler({ ...linear, ...around }), noise };

  const module = gpu.createShaderModule({ code: source });
  /** A kernel, with what in it is settled once and for all. */
  const kernel = (entryPoint: string, constants: Readonly<Record<string, number>> = {}) => {
    const pipeline = gpu.createComputePipeline({ layout: 'auto', compute: { module, entryPoint, constants } });
    return (pass: GPUComputePassEncoder, given: Given) => {
      const resources = { fire: { buffer: uniform }, ...Object.fromEntries((SAMPLERS[entryPoint] ?? []).map((name) => [name, shared[name]])), ...given };
      const entries = Object.entries(resources).map(([name, resource]) => ({ binding: BINDINGS[name as keyof typeof BINDINGS], resource }));
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, gpu.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }));
      if (entryPoint === 'show') pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8));
      else pass.dispatchWorkgroups(Math.ceil(size[0] / 8), Math.ceil(size[1] / 8), Math.ceil(size[2] / 4));
    };
  };
  const [push, findSpreads, yieldTo, burn] = [kernel('push'), kernel('findSpreads'), kernel('yieldTo'), kernel('burn')];
  const relax = [kernel('relax', { colour: 0 }), kernel('relax', { colour: 1 })];
  const there = { open: kernel('carry'), fading: kernel('carry', { fades: 1 }) };
  const back = kernel('carry', { backwards: 1 });
  const mend = { open: kernel('mend'), fading: kernel('mend', { fades: 1 }) };
  const show = fire.layers.map(([far, near]) => kernel('show', { back: far, front: near }));

  /** The first of the three holds what is, the others what is on its way. */
  let velocity = [field(), field(), field(), field()];
  const gas = [field(), field(), field(), field()];
  const carry = (pass: GPUComputePassEncoder, of: GPUTexture[], by: GPUTexture, border: 'open' | 'fading') => {
    const [now, carried, returned, out] = of;
    there[border](pass, { velocity: by, field: now, out: carried });
    back(pass, { velocity: by, field: carried, out: returned });
    mend[border](pass, { velocity: by, field: now, carried, returned, out });
  };
  const work = (record: (pass: GPUComputePassEncoder) => void) => {
    const encoder = gpu.createCommandEncoder();
    const pass = encoder.beginComputePass();
    record(pass);
    pass.end();
    gpu.queue.submit([encoder.finish()]);
  };

  let time = 0;
  for (let frame = 0; frame < fire.frames; frame += 1) {
    for (let step = 0; step < STEPS; step += 1) {
      time += 1 / (PACE * STEPS);
      gpu.queue.writeBuffer(uniform, 0, numbersOf(fire, time));
      work((pass) => {
        push(pass, { velocity: velocity[0], gas: gas[0], out: velocity[1] });
        findSpreads(pass, { velocity: velocity[1], outSpreads: spreads });
        for (let round = 0; round < fire.rounds; round += 1) for (const half of relax) half(pass, { spreads, pressureOut: pressure });
        yieldTo(pass, { velocity: velocity[1], pressure, out: velocity[0] });
        carry(pass, gas, velocity[0], 'fading');
        burn(pass, { gas: gas[3], out: gas[0] });
        carry(pass, velocity, velocity[0], 'open');
      });
      velocity = [velocity[3], velocity[1], velocity[2], velocity[0]];
    }
    for (const layer of show) {
      work((pass) => { layer(pass, { gas: gas[0], velocity: velocity[0], shown: seen }); });
      await window.take(await bytesOf(gpu, seen));
    }
  }
}

/** What a picture of half floats holds, row after row, in base 64. */
async function bytesOf(gpu: GPUDevice, picture: GPUTexture) {
  const { width, height } = picture;
  // The rows of a copy begin at multiples of 256 bytes.
  const [row, stride] = [width * 8, Math.ceil((width * 8) / 256) * 256];
  const copy = gpu.createBuffer({ size: stride * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = gpu.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture: picture }, { buffer: copy, bytesPerRow: stride }, [width, height]);
  gpu.queue.submit([encoder.finish()]);
  await copy.mapAsync(GPUMapMode.READ);
  const all = new Uint8Array(copy.getMappedRange());
  const bytes = new Uint8Array(row * height);
  for (let y = 0; y < height; y += 1) bytes.set(all.subarray(stride * y, stride * y + row), row * y);
  copy.destroy();
  let text = '';
  for (let at = 0; at < bytes.length; at += 32_768) text += String.fromCharCode(...bytes.subarray(at, at + 32_768));
  return btoa(text);
}
