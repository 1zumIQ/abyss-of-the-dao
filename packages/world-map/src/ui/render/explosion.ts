import type { Extent } from '@daoyuan/world-map/atlas';
import { EXPLOSION } from '../art/explosion';
import { overlap } from '../art/ground';
import { tilesOver, unhidden } from '../art/index';
import { changedBy, landOf, onceForAll } from '../art/lands';
import { EXPLOSION_PICTURES } from '../art/pictures';
import { TILE_OVERLAP, TILE_PIXELS } from '../art/scroll';
import { CLOSEST, craterAt, EXPLODES as T, LAID_BARE, SCORCHED, valleysFor } from '../life/explosion';
import { smooth } from '../math';
import { contentsOf, FADE_FROM, finestIn, fitted, picturesIn } from './contents';
import type { Device, Loading, Pixels, Texture } from './device';
import { createEased, EASE } from './eased';
import type { Drawing, Encounter } from './encounter';
import { relief } from './explosion-relief';
import { createRidge } from './explosion-ridge';
import { createValley } from './explosion-valley';
import { hills } from './hills';
import { areaOf, latest, lookAt, rectangleOf, type Frame, type Look } from './look';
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
  ['scuff', 1.5], ['seal', 2.3], ['spiral', T.arrives], ['stream', T.arrives], ['mote', T.arrives], ['focus', T.arrives + .2], ['bloom', T.arrives], ['thread', T.arrives + .2], ['mirror', T.arrives], ['shaft', T.shaft + .4], ['cut', T.shaft + .4], ['flare', T.shaft + .4],
  ['puff', T.bursts + .65], ['crown', T.bursts + .65], ['tongue', T.bursts + .65], ['spill', T.bursts + .65], ['curtain', T.bursts + .65], ['stone', T.bursts + .85], ['dust', T.bursts + 1.35], ['surge', T.bursts + 1.35], ['ember', T.bursts + 1.35],
  ['steam', T.shows], ['cooling', T.shows], ['lotus', T.returns + .9], ['heart', T.returns + .9],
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
    valley(only, aside, since, aside.on(EXPLOSION.feet), { hills: forms ?? blank, relief: lies ?? blank, crater: blank });
    const { below, dust } = ridge.around(only, aside, since, [0, 0, 0, 0], 1);
    below();
    dust();
  }
  const { ridge: whole, ledge, waits, acts, crater } = EXPLOSION_PICTURES;
  /** The tiles that it leaves changed, for a view of the land as it was. */
  const unearthed = onceForAll((changed) => {
    const after = changedBy([...changed, 'explosion']);
    return latest((look: Look) => {
      const known = new Set(tilesOver(finestIn(look), look.ground, changed).map(({ key }) => key));
      return tilesOver(finestIn(look), look.ground, after).filter(({ key }) => !known.has(key));
    });
  });
  const untouched = ({ changed }: Frame) => landOf(changed, 'explosion') === 'untouched';
  /** The pictures for a view: the ground there, and she. */
  const visible = latest((look: Look) => ({
    grounds: ([[whole, EXPLOSION.ridge, FINER], [ledge, EXPLOSION.ledge, EXPLOSION.fine.ridge]] as const).flatMap(([picture, ground, from]) => (
      look.scale > from && overlap(look.ground, ground) ? [{ picture: fitted(picture, look.scale, 2), ground, shown: smooth((look.scale - from) / from) }] : []
    )),
    waits: fitted(waits, look.scale, 2), acts: fitted(acts, look.scale, 2), near: overlap(look.ground, STANDS) && look.view.scale > FIGURES,
  }));

  return {
    draws: [
      'figure', 'gate', 'puff', 'crown', 'stone', 'tongue', 'dust', 'spill', 'curtain', 'seal', 'bloom', 'spiral', 'stream', 'mote', 'focus', 'thread', 'shaft', 'cut', 'flare', 'surge', 'mirror', 'lotus', 'heart', 'blade', 'strand', 'pouch', 'strokes', 'glint', 'ember', 'scuff', 'cleft', 'scorch',
      'unearthed', 'cooling', 'steam',
    ],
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
      // First what it shows before the blast, and then the land that this leaves.
      const lands = since < LAID_BARE ? [changed, changedBy([...changed, 'explosion'])] : [changedBy([...changed, 'explosion'])];
      return { pictures: [...pictures, crater, ...lands.flatMap((land) => valleys.flatMap((valley) => picturesIn(contentsOf(valley, still, land))))] };
    },
    /** The tiles of the crater take over while the fire still covers all of it. */
    lies(frame) {
      const { awake: { explosion: since } } = frame;
      return since === undefined || !untouched(frame) ? undefined : { land: since < LAID_BARE ? 'untouched' : 'changed', share: smooth((since - T.bursts) / (LAID_BARE - T.bursts)) };
    },
    ground(draw, frame) {
      const { look, now, changed, awake: { explosion: since } } = frame;
      const laid = since !== undefined && since < LAID_BARE && untouched(frame) ? craterAt(since) : undefined;
      if (laid) {
        const present = unearthed(changed)(look).flatMap((tile) => {
          const paint = show(tile, now);
          const opacity = paint ? paintOpacity(now - paint.since) * (tile.level === 0 ? 1 : smooth((look.level - tile.level + FADE_FROM) / .5)) : 0;
          return paint && opacity > 0 ? [{ tile, texture: paint.texture, opacity }] : [];
        });
        for (const { tile: { west: left, north: top, units, bare }, texture, opacity } of unhidden(present, ({ tile, opacity: shown }) => shown === 1 && tile.bare === 0)) {
          draw({ pipeline: 'unearthed', mesh: rectangle, textures: { picture: texture, grainMap }, numbers: { area: rectangleOf(look, left, top, units), overlap: TILE_OVERLAP / TILE_PIXELS, opacity, bare, blast: [...EXPLOSION.impact, laid.reach] } });
        }
      }
      for (const { picture, ground, shown } of visible(look).grounds) {
        const loaded = show(picture, now);
        if (loaded) draw({ pipeline: 'gate', mesh: rectangle, textures: { picture: loaded.texture }, numbers: { area: areaOf(look, ground), opacity: shown * paintOpacity(now - loaded.since) } });
      }
      const burns = (where: keyof typeof SCORCHED, opacity: number, grown: 0 | 1) => {
        const { at: [x, y], ground, marks } = SCORCHED[where];
        const land: Extent = [x + ground[0], y + ground[1], x + ground[2], y + ground[3]];
        if (opacity > 0 && overlap(look.ground, land)) draw({ pipeline: 'scorch', mesh: rectangle, textures: { grainMap }, numbers: { area: areaOf(look, land), opacity, ground, marks, grown } });
      };
      // Where those on the meadow were the crater is now.
      if (untouched(frame) && (since === undefined || since < T.bursts)) burns('valley', smooth(look.view.scale / SEARCHED - 1), 1);
      burns('ridge', smooth(look.scale / UNDERFOOT - 1), 0);
    },
    paint(draw, { look, now, clock, pointed, awake: { explosion: since } }) {
      const gaze = still ? 0 : attention(Number(pointed === 'explosion' && since === undefined), now, [420, EASE.soft]);
      if (since !== undefined) {
        for (let steps = 0; steps < 4 && !making.next().done;) steps += 1;
        if (rehearsed < REHEARSED.length) rehearse(draw, look);
        if (forms && overlap(look.ground, SPREADS)) valley(draw, look, since, ridge.tip(look, since), { hills: forms, relief: lies ?? blank, crater: show(crater, now)?.texture ?? blank });
      }
      const amount = Math.max(nearby(look), since === undefined ? 0 : smooth(since / .3));
      const seen = visible(look);
      const quiet = amount > 0 && overlap(look.ground, STANDS) ? show(seen.waits, now) ?? show(seen.acts, now) : undefined;
      if (quiet) ridge.paint(draw, look, clock, since, { waits: quiet.texture, acts: show(seen.acts, now)?.texture }, gaze, amount * paintOpacity(now - quiet.since));
    },
  };
}
