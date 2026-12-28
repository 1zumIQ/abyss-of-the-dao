import { holds, overlap } from '../art/ground';
import { TENTH_PICTURES } from '../art/pictures';
import { TENTH } from '../art/tenth';
import { flare, type Strike } from '../life/storm';
import { createGlimpse, curtainAt } from '../life/tenth';
import { fitted } from './contents';
import type { Device } from './device';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf, latest, type Frame, type Look } from './look';
import type { Palette } from './painter';

const { lamp, bounds, body, meantFrom } = TENTH;
const { room, curtain } = TENTH_PICTURES;

/** The window that answers is the one that actually made it onto the screen. */
export function createTenth({ show, quad, blank, surroundings: { grainMap } }: Palette, ready: Device['ready']): Drawing & Readonly<{ lightning(frame: Frame, strikes: Strike[]): void }> {
  const glimpse = createGlimpse();
  const attention = createEased();
  const asleep = latest(({ ground, view, scale }: Look) => (
    (bounds[2] - bounds[0]) * view.scale >= meantFrom && overlap(ground, body) ? [fitted(room, scale)] : []
  ));
  let light: ReturnType<typeof glimpse>;
  return {
    draws: ['tenth'],
    asleep,
    needs: ({ awake, look: { scale } }, stays) => awake.tenth !== undefined || (stays && light?.open) ? { pictures: [fitted(room, scale), fitted(curtain, scale)], waits: true } : undefined,
    paint(draw, { look, now, awake: { tenth: since }, pointed }) {
      if (!light?.opacity || !overlap(look.ground, body)) return;
      const picture = show(room, now);
      if (!picture) return;
      const silk = since === undefined ? undefined : show(curtain, now);
      const pose = since !== undefined && silk ? curtainAt(since) : -1;
      const gaze = attention(Number(pointed === 'tenth' || since === 0), now, [360, EASE.soft]);
      const flash = light.echo ? flare(light.echo) : 0;
      draw({
        pipeline: 'tenth', mesh: quad, textures: { picture: picture.texture, curtain: silk?.texture ?? blank, grainMap },
        numbers: { area: areaOf(look, body), opacity: light.opacity, pose, gaze, flash },
      });
    },
    get open() { return light?.open === true; },
    lightning({ look, now, clock, awake, moving }: Frame, strikes: Strike[]) {
      // Wait for the window to be in sight. Once lit, the roof can go out of view a little at a time.
      const seen = asleep(look).length > 0 && !!show(room, now) && ready('tenth', 'glare', 'bolt');
      light = glimpse(clock, strikes, seen, moving || !holds(look.ground, lamp), awake.tenth);
      if (light?.echo) strikes.push(light.echo);
    },
  };
}
