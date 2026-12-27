import { bytesOf, compute, give, kernelsOf, openGpu } from '../../kit/gpu';
import source from './fire.wgsl?raw';
import { FINE, MOST_BEDS, PACE, STEPS, type Bed, type Fire, type Triple } from './fire';

/** Where the shader looks for what it is given. */
const BINDINGS = {
  fire: 0, clamped: 1, tiled: 2, noise: 3, velocity: 4, gas: 5, field: 6, carried: 7, returned: 8, spreads: 9, pressure: 10,
  out: 11, outSpreads: 12, pressureOut: 13, shown: 14,
} as const;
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

/** Works a fire out and gives its pictures, one after the other and layer after layer. */
export async function bake(fire: Fire) {
  const gpu = await openGpu();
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
  const [clamped, tiled] = [gpu.createSampler(linear), gpu.createSampler({ ...linear, ...around })];

  const kernel = kernelsOf(gpu, `const MOST_BEDS = ${MOST_BEDS};\n${source}`, BINDINGS);
  const everywhere = [Math.ceil(size[0] / 8), Math.ceil(size[1] / 8), Math.ceil(size[2] / 4)] as const;
  const [push, findSpreads, yieldTo, burn] = ['push', 'findSpreads', 'yieldTo', 'burn'].map((name) => kernel(name));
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
    there[border](pass, { fire: uniform, clamped, tiled, velocity: by, field: now, out: carried }, everywhere);
    back(pass, { fire: uniform, clamped, tiled, velocity: by, field: carried, out: returned }, everywhere);
    mend[border](pass, { fire: uniform, clamped, tiled, velocity: by, field: now, carried, returned, out }, everywhere);
  };

  let time = 0;
  for (let frame = 0; frame < fire.frames; frame += 1) {
    for (let step = 0; step < STEPS; step += 1) {
      time += 1 / (PACE * STEPS);
      gpu.queue.writeBuffer(uniform, 0, numbersOf(fire, time));
      compute(gpu, (pass) => {
        push(pass, { fire: uniform, tiled, noise, velocity: velocity[0], gas: gas[0], out: velocity[1] }, everywhere);
        findSpreads(pass, { fire: uniform, velocity: velocity[1], outSpreads: spreads }, everywhere);
        for (let round = 0; round < fire.rounds; round += 1) for (const half of relax) half(pass, { fire: uniform, spreads, pressureOut: pressure }, everywhere);
        yieldTo(pass, { fire: uniform, velocity: velocity[1], pressure, out: velocity[0] }, everywhere);
        carry(pass, gas, velocity[0], 'fading');
        burn(pass, { fire: uniform, tiled, noise, gas: gas[3], out: gas[0] }, everywhere);
        carry(pass, velocity, velocity[0], 'open');
      });
      velocity = [velocity[3], velocity[1], velocity[2], velocity[0]];
    }
    for (const layer of show) {
      compute(gpu, (pass) => { layer(pass, { fire: uniform, clamped, tiled, gas: gas[0], velocity: velocity[0], shown: seen }, [Math.ceil(width / 8), Math.ceil(height / 8)]); });
      await give(await bytesOf(gpu, seen));
    }
  }
}
