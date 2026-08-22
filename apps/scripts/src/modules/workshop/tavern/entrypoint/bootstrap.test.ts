import { describe, expect, it, vi } from 'vitest';

import {
  controllerUrlForBootstrap,
  runWorkshopTavernBootstrap,
} from './bootstrap';

describe('Workshop Tavern bootstrap URL', () => {
  it.each([
    [
      'https://cdn.example.com/scripts/prod/latest/daoyuan-workshop.js',
      'https://cdn.example.com/scripts/prod/latest/daoyuan-workshop-controller.js',
    ],
    [
      'https://cdn.example.com/scripts/preview/latest/daoyuan-workshop.min.js',
      'https://cdn.example.com/scripts/preview/latest/daoyuan-workshop-controller.min.js',
    ],
    [
      'https://cdn.example.com/scripts/prod/releases/release-1/daoyuan-workshop.min.js',
      'https://cdn.example.com/scripts/prod/releases/release-1/daoyuan-workshop-controller.min.js',
    ],
  ])('keeps bootstrap and controller on the same channel/release', (input, expected) => {
    expect(controllerUrlForBootstrap(input)).toBe(expected);
  });

  it('rejects a non-Workshop bootstrap URL', () => {
    expect(() => controllerUrlForBootstrap(
      'https://cdn.example.com/scripts/prod/latest/other.js',
    )).toThrow('not canonical');
  });

  it('reports a rejected bootstrap promise at the entrypoint owner', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);

    runWorkshopTavernBootstrap({
      sourceWindow: window,
      moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
      registration: {
        releaseId: 'release-1',
        channel: 'preview',
        workshopOrigin: 'https://workshop.example.com',
      },
    });

    await vi.waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining('bootstrap'),
        expect.any(TypeError),
      );
    });
  });
});
