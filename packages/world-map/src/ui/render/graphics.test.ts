import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Graphics } from './device';
import { openGraphics } from './graphics';

const { opened } = vi.hoisted(() => ({ opened: vi.fn<(api: string, card?: unknown) => void>() }));
vi.mock('./webgpu/device', () => ({ openWebgpu: (card: unknown): Graphics => () => { opened('webgpu', card); } }));
vi.mock('./webgl/device', () => ({ openWebgl: () => { opened('webgl'); } }));

describe('openGraphics', () => {
  const life = { current: createLifetime(liveRunner) };
  const open = (gpu?: unknown, takesFilms = true) => {
    vi.stubGlobal('navigator', gpu ? { gpu } : {});
    vi.stubGlobal('GPUDevice', takesFilms ? class { importExternalTexture() {} } : class {});
    openGraphics({} as HTMLCanvasElement, life.current, () => {});
  };

  beforeEach(() => { life.current = createLifetime(liveRunner); });
  afterEach(() => {
    life.current.close();
    opened.mockClear();
    vi.unstubAllGlobals();
  });

  it('opens WebGPU with the card that it was given', async () => {
    const card = {};
    const requestDevice = vi.fn(() => Promise.resolve(card));
    open({ requestAdapter: () => Promise.resolve({ features: new Set(['texture-compression-bc', 'timestamp-query']), requestDevice }) });
    await vi.waitFor(() => { expect(opened).toHaveBeenCalledWith('webgpu', card); });
    expect(requestDevice).toHaveBeenCalledWith({ requiredFeatures: ['texture-compression-bc'] });
  });

  it.each([
    ['the browser has no WebGPU', undefined],
    ['there is no card for it', { requestAdapter: () => Promise.resolve(null) }],
    ['the processor would stand in for a card', { requestAdapter: () => Promise.resolve({ info: { isFallbackAdapter: true }, requestDevice: () => Promise.resolve({}) }) }],
    ['the card is refused', { requestAdapter: () => Promise.resolve({ features: new Set(), requestDevice: () => Promise.reject(new Error('refused')) }) }],
  ])('opens WebGL where %s', async (_, gpu) => {
    open(gpu);
    await vi.waitFor(() => { expect(opened).toHaveBeenCalledWith('webgl'); });
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('opens WebGL, and asks for no card, where a film cannot be brought into WebGPU', async () => {
    const requestAdapter = vi.fn();
    open({ requestAdapter }, false);
    await vi.waitFor(() => { expect(opened).toHaveBeenCalledWith('webgl'); });
    expect(requestAdapter).not.toHaveBeenCalled();
  });
});
