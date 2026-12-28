import { overlap } from '../art/ground';
import { GROVE, MIST, unfurl, visibleTails } from '../life/tails';
import type { Device, Mesh } from './device';
import type { Frame } from './look';
import { gridOf, joined } from './meshes';
import type { Draw, DrawCall } from './recorder';

/** The same strip carries the nine tails behind the trees and the one the hand draws out of the mist. */
export function createTails(device: Pick<Device, 'mesh' | 'ready'>, textures: DrawCall<'tails'>['textures']) {
  let mesh: Mesh | undefined;
  let began: number | undefined;
  return (draw: Draw, { look, clock, passing, tenthTail }: Frame) => {
    const amount = visibleTails(look.scale);
    if (!amount || passing || !overlap(look.ground, MIST)) {
      began = undefined;
      return;
    }
    if (!device.ready('tails')) return;
    began ??= clock;
    const tails = unfurl(clock - began);
    if (tenthTail) tails.push(tenthTail);
    if (!tails.length) return;
    mesh ??= device.mesh({ row: 'corner', data: gridOf(48, 1) }, { row: 'tail' });
    draw({ pipeline: 'tails', mesh, stream: joined(tails), textures, numbers: { origin: look.on(GROVE), amount } });
  };
}
