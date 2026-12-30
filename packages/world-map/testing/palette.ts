import { createCutouts } from '../src/ui/render/cutouts';
import type { Device, Mesh, Texture } from '../src/ui/render/device';
import type { Palette } from '../src/ui/render/painter';

export const texture: Texture = { release() {} };
export const mesh: Mesh = { kind: 'mesh' };

/** What a scene is mounted with where every picture has come and everything can be drawn with, but for what a test has of its own. */
export function createPalette(own: Partial<Palette> = {}): Palette {
  const device = { mesh: () => mesh, ready: () => true } as Partial<Device> as Device;
  const surroundings = { grainMap: texture, scene: texture, motion: texture, air: texture, things: texture, front: texture, haze: texture, heaves: texture };
  return {
    device, mesh: device.mesh, quad: mesh, rectangle: mesh, surroundings, blank: texture, show: () => ({ texture, since: 0, clock: 0 }), films: { show: () => undefined },
    cutouts: createCutouts(device, { grainMap: texture, blank: texture }), still: false, discover() {}, ...own,
  };
}
