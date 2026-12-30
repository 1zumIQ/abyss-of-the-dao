import { CLIFF, type createWalk, FLURRY, STEPS } from '../life/footprints';
import type { Mesh } from './device';
import type { Drawing } from './encounter';
import { joined, QUAD } from './meshes';
import type { Palette } from './painter';

/** The walk belongs to the open map. Only the mesh is made anew on a replacement device. */
export function createFootprints({ device, surroundings: textures, discover }: Palette, walk: ReturnType<typeof createWalk>): Drawing {
  let footprints: Mesh | undefined;
  return {
    weather(draw, frame, fall) {
      const { view, scale, on } = frame.look;
      // What is only passed by is as good as out of sight.
      const tracks = walk(view.east, view.north, frame.passing ? 0 : scale, frame.seconds, frame.moving);
      if (!tracks) return;
      if (!footprints) {
        // Compile during the pause, so a cold pipeline cannot swallow the first step.
        device.ready('footprints');
        footprints = device.mesh({ row: 'corner', data: QUAD }, { row: 'footprint', data: joined(STEPS) });
      }
      if (tracks.since < 0) return;
      const { gust, followed, ...numbers } = tracks;
      if (followed) discover();
      draw({ pipeline: 'footprints', mesh: footprints, textures, numbers: { origin: on(CLIFF), ...numbers } });
      fall(draw, frame, FLURRY, gust);
    },
  };
}
