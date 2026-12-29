import { isRiftNear, LINK } from '../art/link';
import { overlap } from '../art/ground';
import { SEA_PICTURE } from '../art/index';
import { aheadAt, BECKONS, lineAt, LINK_TIME, opensAt, weavingAt, type Login } from '../life/link';
import { mix, smooth } from '../math';
import type { Device } from './device';
import type { Encounter, Drawing } from './encounter';
import { createLoginPicture, LOGIN_FIRST, LOGIN_PIPELINES } from './login';
import { areaOf, type Look } from './look';
import { gridOf, WHOLE } from './meshes';
import type { Draw } from './recorder';

/** What the way in is drawn with, and then all of it, for which the title can stand a little longer. */
const FIRST = ['passage', ...LOGIN_FIRST] as const;
const PIPELINES = [...FIRST, ...LOGIN_PIPELINES, 'woven'] as const;

/** Whether the rift is in sight and will soon be near enough to be told from the wall. */
const isNear = (look: Look) => isRiftNear(look.view.scale / .7) && overlap(look.ground, LINK.body);

type Palette = Pick<Parameters<Encounter['mount']>[0], 'mesh' | 'quad' | 'surroundings' | 'show' | 'blank'> & Readonly<{ device: Pick<Device, 'ready' | 'texture'> }>;

export function createLink({ mesh, quad, surroundings, show, blank, device }: Palette, login: Pick<Login, 'stay' | 'beckoning' | 'legend'>): Drawing {
  const whole = mesh({ row: 'corner', data: WHOLE });
  const strand = mesh({ row: 'corner', data: gridOf(1, 40) });
  const { grainMap, scene } = surroundings;
  const textures = { grainMap, scene };
  const picture = createLoginPicture({ mesh, quad, surroundings, device });

  /** The way through the rift, first behind the wall and then around the reader. */
  function passage(draw: Draw, since: number, look: Look) {
    const { width, height, scale } = look;
    const short = Math.min(width, height);
    const within = since < LINK_TIME.bare;
    const [x, y] = look.on(LINK.rift).map((at, axis) => (at - [width, height][axis] / 2) / short);
    // Beside the tools of the page the camera has the rift a little out of the middle, where all of this ends.
    const aside = within ? 1 - smooth((since - LINK_TIME.nears) / (LINK_TIME.bare - LINK_TIME.nears)) : 0;
    const [ahead, across] = [aheadAt(since), short / scale];
    draw({
      pipeline: 'passage', mesh: whole, textures: { grainMap },
      numbers: { mouth: within ? [x, y, across] : [0, 0, 0], centre: [x * aside, y * aside], ahead: within ? across : ahead, wide: opensAt(since) },
    });
  }

  /** The world is woven from the level line outwards. */
  function arrival(draw: Draw, since: number, now: number) {
    draw({ pipeline: 'woven', mesh: whole, textures: { ...textures, sea: show(SEA_PICTURE, now)?.texture ?? blank }, numbers: { ...weavingAt(since), line: lineAt(since) } });
  }

  /** A spark sets out from the seal towards the rift, wherever that is from here. It tells the direction, and burns out before it is there. */
  function beckon(draw: Draw, look: Look, tall: number, now: number) {
    if (!login.beckoning) return;
    const { from: [x, y], since } = login.beckoning;
    const run = (now - since) / 1000 / BECKONS;
    if (run <= 0 || run >= 1) return;
    const [west, south] = [x * look.ratio, (tall - y) * look.ratio];
    const [east, north] = look.on(LINK.rift);
    const [dx, dy] = [east - west, north - south];
    const away = Math.max(1, Math.hypot(dx, dy));
    const flown = Math.min(away * .7, Math.min(look.width, look.height) * 1.05) / away;
    const [ox, oy] = [dx * flown, dy * flown];
    draw({
      pipeline: 'guide', mesh: strand, textures: {},
      numbers: { from_: [west, south], over_: [west + ox * .5, south + oy * .5 + Math.min(Math.abs(ox) * .14, 74 * look.ratio)], to_: [west + ox, south + oy], run: 1 - (1 - run) ** 2.4 },
    });
  }

  /** How far the rift has opened for the pointer, and whether it holds the reader. Both come and go within a moment. */
  let [gaze, held] = [0, 0];
  /** How far the login had come in the last frame, if it played. */
  let played: number | undefined;

  return {
    // Nobody hovers over the rift on a phone. So the rest is warmed up while the title stands still, and not on the way in.
    get draws() { return played !== undefined && played < LINK_TIME.stands ? FIRST : PIPELINES; },
    hides: ({ awake: { link: since } }) => since !== undefined && since >= LINK_TIME.bare && since < LINK_TIME.paints,
    needs({ look, awake: { link: since } }) {
      played = since;
      if (since === undefined) picture.rest();
      // The driver makes one after the other as soon as the rift is near, so that the login is there with the first frame.
      if (since !== undefined || isNear(look)) PIPELINES.every((name) => device.ready(name));
      return undefined;
    },
    paint(draw, { look, seconds, pointer, awake: { link: since } }) {
      const goes = 1 - Math.exp(-seconds * 5);
      const nearest = pointer ? Math.hypot(pointer[0] - LINK.rift[0], pointer[1] - LINK.rift[1]) : Infinity;
      gaze += (smooth(1 - (nearest - 40) / 170) - gaze) * goes;
      held += (Number(login.stay === 'held') - held) * goes;
      const body = held < .002 && look.view.scale < LINK.close ? LINK.streak : LINK.body;
      if (!overlap(look.ground, body)) return;
      draw({
        pipeline: 'hairline', mesh: quad, textures,
        numbers: { area: areaOf(look, body), origin: look.on(LINK.rift), wide: Math.max(mix(.42, 4.8, gaze) + .9 * held, since !== undefined && since < LINK_TIME.bare ? opensAt(since) : 0), gaze: gaze < .002 ? 0 : gaze, held: held < .002 ? 0 : held },
      });
    },
    over(draw, { look, now, stage, signage, awake: { link: since } }) {
      if (since === undefined) {
        beckon(draw, look, stage.height, now);
        return;
      }
      // On a minimap it waits until the page has given it the screen.
      if (signage.mini) return;
      if (since >= LINK_TIME.weaves) {
        arrival(draw, since, now);
        return;
      }
      if (since >= LINK_TIME.bare) picture.paint(draw, since - LINK_TIME.stands, look, login.legend);
      if (since > 0 && aheadAt(since) + LINK.last >= LINK.passed) passage(draw, since, look);
    },
  };
}
