import type { Hand } from '../life/interaction';
import { presence } from '../life/living';
import { createTenthTail, GROVE, MIST, MIST_READS, unfurl } from '../life/tails';
import type { Mesh } from './device';
import type { Drawing } from './encounter';
import type { Frame } from './look';
import { gridOf, joined } from './meshes';
import type { Palette } from './painter';
import type { Draw } from './recorder';
import { inSight } from './walkers';

/** The same strip carries the nine tails behind the trees and the one the hand draws out of the mist. */
export function createTails({ device, surroundings: textures, discover }: Palette) {
  const tenth = createTenthTail(discover);
  let mesh: Mesh | undefined;
  let began: number | undefined;
  return {
    brush({ at, spot, scale, ratio, held, clock }: Hand) {
      if (presence(scale * ratio * MIST_READS)) tenth.move(at, spot, scale, held, clock);
      else tenth.leave();
    },
    lift: tenth.leave,
    paint(draw: Draw, frame: Frame) {
      const { look, clock } = frame;
      const amount = inSight(frame, MIST, MIST_READS);
      if (!amount) {
        began = undefined;
        tenth.forget();
        return;
      }
      if (!device.ready('tails')) return;
      began ??= clock;
      const tails = unfurl(clock - began);
      const drawn = tenth.at(clock);
      if (drawn) tails.push(drawn);
      if (!tails.length) return;
      mesh ??= device.mesh({ row: 'corner', data: gridOf(48, 1) }, { row: 'tail' });
      draw({ pipeline: 'tails', mesh, stream: joined(tails), textures, numbers: { origin: look.on(GROVE), amount } });
    },
  } satisfies Drawing;
}
