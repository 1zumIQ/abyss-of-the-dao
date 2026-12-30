import { CLIFF, type createWalk, FLURRY, STEPS } from '../life/footprints';
import type { Device, Mesh } from './device';
import type { Drawing } from './encounter';
import { joined, QUAD } from './meshes';
import type { DrawCall } from './recorder';

/** The walk belongs to the open map. Only the mesh is made anew on a replacement device. */
export function createFootprints(device: Pick<Device, 'mesh' | 'ready'>, textures: DrawCall<'footprints'>['textures'], walk: ReturnType<typeof createWalk>): Drawing {
  let footprints: Mesh | undefined;
  return {
    weather(draw, frame, fall) {
      const { view, scale, on } = frame.look;
      const tracks = walk(view.east, view.north, scale, frame.seconds, frame.moving);
      if (!tracks) return;
      if (!footprints) {
        // Compile during the pause, so a cold pipeline cannot swallow the first step.
        device.ready('footprints');
        footprints = device.mesh({ row: 'corner', data: QUAD }, { row: 'footprint', data: joined(STEPS) });
      }
      if (tracks.since < 0) return;
      const { gust, ...numbers } = tracks;
      draw({ pipeline: 'footprints', mesh: footprints, textures, numbers: { origin: on(CLIFF), ...numbers } });
      fall(draw, frame, FLURRY, gust);
    },
  };
}
