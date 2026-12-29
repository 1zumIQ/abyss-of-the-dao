import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createKeptScene } from './kept-scene';

const pictures = {} as GPUBindGroup;
let worked: number;
/** What a pass gets to do: working the scene out ends with the one dispatch whose size the graphics card finds itself. */
const pass = { setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, dispatchWorkgroupsIndirect() { worked += 1; } } as unknown as GPUComputePassEncoder;

beforeEach(() => {
  worked = 0;
  for (const name of ['GPUShaderStage', 'GPUBufferUsage', 'GPUTextureUsage']) vi.stubGlobal(name, {});
});
afterEach(() => { vi.unstubAllGlobals(); });

function setup(most = 2 ** 27) {
  const gpu = new Proxy({}, { get: (_, name) => (name === 'limits' ? { maxStorageBufferBindingSize: most } : name === 'queue' ? { writeBuffer() {} } : () => ({ destroy() {} })) }) as GPUDevice;
  const scene = createKeptScene(gpu, [], 'bgra8unorm', (_, __, take) => { take([{}, {}, {}] as never); });
  scene.resize(1024, 512);
  /** Works out a frame for each of these times, in seconds, and says how often the scene was among it. */
  const follow = (times: readonly number[], watched = false) => {
    worked = 0;
    for (const time of times) scene.work(pass, pictures, { time, watched });
    return worked;
  };
  return { scene, follow };
}
const second = (frames: number) => Array.from({ length: frames }, (_, frame) => 1 + frame / frames);

it.each([[60, 60], [90, 90], [120, 60], [240, 80]])('works a resting scene out on a screen with %i frames a second %i times', (frames, times) => {
  expect(setup().follow(second(frames))).toBe(times);
});

it('works it out in every frame while a reader watches what they have woken', () => {
  expect(setup().follow(second(120), true)).toBe(120);
});

it('works it out at once after a frame that was painted without it, and where time stands still', () => {
  const { scene, follow } = setup();
  expect(follow([1])).toBe(1);
  scene.skip();
  expect(follow([1.001])).toBe(1);
  expect(follow([1.001, 1.001])).toBe(2);
});

it('is not used for a canvas with more pixels than a shader can read, nor before it has a size again', () => {
  expect(setup(1024 * 512 * 4).scene.ready).toBe(true);
  expect(setup(1024 * 512 * 4 - 1).scene.ready).toBe(false);
  const { scene } = setup();
  scene.strip();
  expect(scene.ready).toBe(false);
});
