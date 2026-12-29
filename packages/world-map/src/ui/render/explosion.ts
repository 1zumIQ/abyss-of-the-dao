import type { Extent } from '@daoyuan/world-map/atlas';
import { EXPLOSION } from '../art/explosion';
import { overlap } from '../art/ground';
import { EXPLOSION_PICTURES } from '../art/pictures';
import { CLOSEST, EXPLODES as T, freshAt, SCORCHED, valleysFor } from '../life/explosion';
import { smooth } from '../math';
import { contentsOf, fitted, picturesIn } from './contents';
import type { Device, Loading, Pixels, Texture } from './device';
import { createEased, EASE } from './eased';
import type { Drawing, Encounter } from './encounter';
import { relief } from './explosion-relief';
import { createRidge } from './explosion-ridge';
import { createValley } from './explosion-valley';
import { hills } from './hills';
import { areaOf, latest, lookAt, type Look } from './look';
import { paintOpacity } from './pictures';
import type { Pipeline } from './pipelines';
import type { Draw } from './recorder';

/** CSS pixels to an 亿里 from which she can be made out, and from which somebody looks at the meadow so closely that the old burns there may show, and pixels from which the ridge is painted finer than the map has it, and from which the burns around her feet are seen. */
const [FIGURES, SEARCHED] = [1.5, 3.2];
const [FINER, UNDERFOOT] = [4, 5];
/** As much of the valley as the widest stage shows. */
const [, SPREADS] = valleysFor(2.4);
/**
 * A driver finishes a shader only as something is drawn with it for the first time, and holds the picture up for that. So all that comes later is drawn once beforehand, one thing a frame and beyond the edge of the picture, while she takes
 * hold of her sword. Each is taken from a second in which it is there.
 */
const REHEARSED = [
  ['scuff', 1.5], ['seal', 2.3], ['thread', 5.6], ['mirror', 5.6], ['shaft', 7.5], ['cut', 7.5], ['flare', 7.5], ['puff', 8.3], ['crown', 8.3], ['tongue', 8.3], ['spill', 8.3], ['curtain', 8.3], ['stone', 8.5], ['dust', 9], ['surge', 9], ['ember', 9],
  ['lotus', 15], ['heart', 15],
] as const satisfies readonly (readonly [Pipeline, number])[];
const [west, south, east, north] = EXPLOSION.bounds;
const STANDS: Extent = [west - 4, south - 2, east + 4, north + 4];

/** Works something out in steps and then brings it to the graphics card. Nobody waits for either: each frame takes a few steps. */
function* textured(device: Device, make: Generator<undefined, Pixels>): Loading {
  return yield* device.texture(yield* make);
}

/** 苏灿灿 casts Explosion over the river bend, and the lotus of her mother catches her. */
export function createExplosion(palette: Parameters<Encounter['mount']>[0]): Drawing & Readonly<{ /** How the land lies around the blast, once somebody has woken that. */ readonly relief?: Texture }> {
  const { device, rectangle, surroundings: { grainMap }, blank, still, show } = palette;
  const [valley, ridge, attention] = [createValley(palette), createRidge(palette, still), createEased()];
  let [forms, lies]: (Texture | undefined)[] = [];
  const making = (function* prepare() {
    forms = yield* textured(device, hills(512));
    lies = yield* textured(device, relief());
  })();
  const nearby = (look: Look) => smooth((look.view.scale - FIGURES) / .7);
  let rehearsed = 0;
  function rehearse(draw: Draw, look: Look) {
    const [name, since] = REHEARSED[rehearsed];
    rehearsed += 1;
    const aside: Look = { ...look, on: (spot) => { const [x, y] = look.on(spot); return [x + 9 * look.width, y]; } };
    const only: Draw = (each) => { if (each.pipeline === name) draw(each); };
    valley(only, aside, since, aside.on(EXPLOSION.feet), { hills: forms ?? blank, relief: lies ?? blank });
    const { below, dust } = ridge.around(only, aside, since, [0, 0, 0, 0], 1);
    below();
    dust();
  }
  const { ridge: whole, ledge, waits, acts } = EXPLOSION_PICTURES;
  /** The pictures for a view: the ground there, and she. */
  const visible = latest((look: Look) => ({
    grounds: ([[whole, EXPLOSION.ridge, FINER], [ledge, EXPLOSION.ledge, EXPLOSION.fine.ridge]] as const).flatMap(([picture, ground, from]) => (
      look.scale > from && overlap(look.ground, ground) ? [{ picture: fitted(picture, look.scale, 2), ground, shown: smooth((look.scale - from) / from) }] : []
    )),
    waits: fitted(waits, look.scale, 2), acts: fitted(acts, look.scale, 2), near: overlap(look.ground, STANDS) && look.view.scale > FIGURES,
  }));

  return {
    draws: ['figure', 'gate', 'puff', 'crown', 'stone', 'tongue', 'dust', 'spill', 'curtain', 'seal', 'thread', 'shaft', 'cut', 'flare', 'surge', 'mirror', 'lotus', 'heart', 'blade', 'strand', 'pouch', 'strokes', 'glint', 'ember', 'scuff', 'cleft', 'scorch'],
    get relief() { return lies; },
    asleep(look) {
      const seen = visible(look);
      return [...seen.grounds.map(({ picture }) => picture), ...(seen.near ? [seen.waits] : [])];
    },
    needs({ look, changed, awake: { explosion: since } }, stays) {
      const { near } = visible(look);
      if (since === undefined && !(stays && near)) return undefined;
      // She does not move before all of her drawings are there. The camera flies off and comes back, so what shows her from closest by stays, and the valley is asked for as soon as she has begun.
      const scale = Math.max(look.scale, Math.min(look.width, look.height) / CLOSEST);
      const pictures = [fitted(waits, scale, 2), fitted(acts, scale, 2), fitted(ledge, scale, 2), whole];
      if (since === undefined || since <= 0 || since > T.returns) return { pictures, waits: true };
      const valleys = valleysFor(look.width / look.height).map(([from, to, until, up]) => lookAt({ east: (from + until) / 2, north: (to + up) / 2, scale: look.width / look.ratio / (until - from) }, look));
      return { pictures: [...pictures, ...valleys.flatMap((valley) => picturesIn(contentsOf(valley, still, changed)))] };
    },
    ground(draw, { look, now, awake: { explosion: since } }) {
      for (const { picture, ground, shown } of visible(look).grounds) {
        const loaded = show(picture, now);
        if (loaded) draw({ pipeline: 'gate', mesh: rectangle, textures: { picture: loaded.texture }, numbers: { area: areaOf(look, ground), opacity: shown * paintOpacity(now - loaded.since) } });
      }
      const burns = (where: keyof typeof SCORCHED, opacity: number, own: Readonly<{ grown: 0 | 1; glow?: number; marks?: readonly number[] }>) => {
        const { at: [x, y], ground, marks } = SCORCHED[where];
        const land: Extent = [x + ground[0], y + ground[1], x + ground[2], y + ground[3]];
        if (opacity > 0 && overlap(look.ground, land)) draw({ pipeline: 'scorch', mesh: rectangle, textures: { grainMap }, numbers: { area: areaOf(look, land), opacity, ground, marks, glow: 0, ...own } });
      };
      burns('valley', smooth(look.view.scale / SEARCHED - 1), { grown: 1 });
      burns('ridge', smooth(look.scale / UNDERFOOT - 1), { grown: 0 });
      const fresh = since === undefined ? undefined : freshAt(since);
      if (fresh) burns('valley', 1, { grown: 0, ...fresh });
    },
    paint(draw, { look, now, clock, pointed, awake: { explosion: since } }) {
      const gaze = still ? 0 : attention(Number(pointed === 'explosion' && since === undefined), now, [420, EASE.soft]);
      if (since !== undefined) {
        for (let steps = 0; steps < 4 && !making.next().done;) steps += 1;
        if (rehearsed < REHEARSED.length) rehearse(draw, look);
        if (forms && overlap(look.ground, SPREADS)) valley(draw, look, since, ridge.tip(look, since), { hills: forms, relief: lies ?? blank });
      }
      const amount = Math.max(nearby(look), since === undefined ? 0 : smooth(since / .3));
      const seen = visible(look);
      const quiet = amount > 0 && overlap(look.ground, STANDS) ? show(seen.waits, now) ?? show(seen.acts, now) : undefined;
      if (quiet) ridge.paint(draw, look, clock, since, { waits: quiet.texture, acts: show(seen.acts, now)?.texture }, gaze, amount * paintOpacity(now - quiet.since));
    },
  };
}
