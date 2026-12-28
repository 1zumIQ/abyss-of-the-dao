import { BREATHES, CROWNS, EYES, FILMED, LANDS, ROOSTS, SCENES, STANDS_ON, VALLEYS, type Eye, type Roost, type Scene } from '../art/deer';
import type { Playing } from '../art/films';
import { overlap, type Land } from '../art/ground';
import { tilesOver } from '../art/index';
import { changedBy, landOf, onceForAll, TIMES, type Changed } from '../art/lands';
import { DEER_PICTURES } from '../art/pictures';
import { actOf, AIRS, breathAt, breathesIn, duskOf, filmsOf, FRAMED, goesByChanged, handover, HANDS_OVER, HEAVES, isScene, landUnder, opensOf, risesFrom, shedsFor, STANDS, swellsOf } from '../life/deer';
import { chance, smooth } from '../math';
import { finestIn, fitted } from './contents';
import type { Mesh, Texture } from './device';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { finely } from './films';
import { areaOf, latest, scaleOver, type Frame, type Look } from './look';
import { QUAD, seedsOf } from './meshes';
import type { Palette } from './painter';
import type { Numbers } from './pipelines';
import type { Draw } from './recorder';

/** Milliseconds in which the wind falls silent and comes back, and in which the eye in the lake opens and closes again. */
const [HUSH_MS, GAZE_MS] = [[650, 2600], [2100, 1500]] as const;
/** Seconds after which birds may be scared up again, how long a flock is seen and the rings on the lake are, and about how often a flock leaves the forest by itself. */
const [SCARED_AGAIN, FLIES, RINGS, FLOCKS] = [9, 8.5, 6, 41];
/** Seeds from every crown, most of them while it shakes its head, and among them clouds of the finest pollen, which are as many 亿里 wide as `VEILS` say. */
const [SEEDS, VEILS] = [900, { count: 90, wide: [90, 170] }];
const pollenOf = () => Float32Array.from(Array.from({ length: SEEDS + VEILS.count }, (_, index) => {
  const own = (salt: number) => chance(77, index, salt);
  const [east, north] = CROWNS[index % CROWNS.length];
  const size = index < SEEDS ? 2.6 + 5.4 * own(4) ** 3 : VEILS.wide[0] + (VEILS.wide[1] - VEILS.wide[0]) * own(4);
  return [east - MIDDLE[0] + 90 * (own(1) - 0.5), north - MIDDLE[1] + 40 * (own(2) - 0.5), 3.4 * own(3) ** 1.4, size, own(5), own(6), own(7), own(8)];
}).flat());
/** The spot from which the ways of its pollen are measured, so that they need no more digits than a graphics card has. */
const MIDDLE = [4640, 1500] as const;
const BIRDS = 44;

/** The channel that says when each spot of the land changes in a scene, those that say it of all in which it lies down on new land, and all of them. */
const COMES_BY = { rise: [1, 0, 0], lie: [0, 1, 0], wake: [0, 0, 1], first: [1, 1, 0], ever: [1, 1, 1] } as const satisfies Readonly<Record<Scene | 'first' | 'ever', readonly number[]>>;
/** So far beyond the last moment of a scene those spots count as well in which nothing is new but the beast itself. */
const WITH_ITSELF = (TIMES.itself + TIMES.never) / 2 / TIMES.last;
/** What the scene has to know of the land over it. */
export type Moves = Pick<Numbers<'scene'>, 'sleeper' | 'breath' | 'swells' | 'lifts'>;

/** The beast under 东极青木域: the land that breathes over it, the eye that opens when somebody comes near, how it rises, and how it lies down. */
export function createDeer({ mesh, quad, rectangle, surroundings, show, films }: Palette): Drawing & Readonly<{ dusk(frame: Frame): number; moves(frame: Frame): Moves }> {
  const { grainMap } = surroundings;
  let pollen: Mesh | undefined;
  const birds = mesh({ row: 'corner', data: QUAD }, seedsOf(BIRDS, 23));
  const valleys = VALLEYS.flat().flatMap(([east, north]) => [east - MIDDLE[0], north - MIDDLE[1]]);
  const [silence, gaze] = [createEased(), createEased()];
  let [noticed, scared] = [false, -Infinity];

  /** How many pixels an 亿里 will have as it moves. The first time the camera draws back until all of it shows, from however close by. Later it stays with the reader, who may come closer than that. */
  const scaleThere = (look: Look, land: Land) => Math.max(scaleOver(look, FRAMED), land === 'changed' ? look.scale : 0);
  /** All that it rises with. Where it has slept, that is the land without it as well, as far as one sees it. */
  const risesWith = onceForAll((changed: Changed) => latest((look: Look) => {
    const { open, asleep, standing, times } = DEER_PICTURES;
    const land = landOf(changed, 'deer');
    const pictures = [open, asleep, standing].map((picture) => fitted(picture, scaleThere(look, land), 2));
    if (land === 'untouched') return [...pictures, times];
    const finest = finestIn(look);
    const known = new Set(tilesOver(finest, look.ground, changed).map(({ key }) => key));
    const without = changedBy([...changed].filter((id) => id !== 'deer'));
    return [...pictures, times, ...tilesOver(finest, look.ground, without).filter(({ key }) => !known.has(key))];
  }));
  const pictureOf = (name: keyof typeof DEER_PICTURES, now: number) => show(DEER_PICTURES[name], now)?.texture;
  /** What it does just now, and whether somebody is over it. */
  const seen = latest(({ awake: { deer: since }, changed, pointed }: Frame) => {
    const from = landOf(changed, 'deer');
    const awake = since === undefined ? undefined : { since, from };
    return { awake, act: awake && actOf(awake), near: pointed === 'deer', land: awake ? landUnder(awake) : from };
  });
  const filmsAt = latest(filmsOf);

  function paintEye(draw: Draw, { look: { on, scale } }: Frame, { at, half, leans, shore }: Eye, open: number, looks: number, rung: number) {
    draw({ pipeline: 'gaze', mesh: quad, textures: { grainMap }, numbers: { eye: [...on(at), half[0] * scale, half[1] * scale], leans: [Math.cos(leans), -Math.sin(leans)], open, looks, shore, rung: Math.min(rung, RINGS) } });
  }

  function paintFlock(draw: Draw, { look: { scale, ratio, on } }: Frame, [at, around]: Roost, since: number, count: number) {
    if (since < 0 || since > FLIES + 1) return;
    draw({
      pipeline: 'flock', mesh: birds, count, textures: surroundings,
      numbers: { hue: [0.93, 0.95, 0.96], amount: 1, origin: on(at), wind: [58, 16], from_: [0, 0, ...around], since, spread: 0.9, lasts: FLIES, size: Math.max(17 * scale, 7 * ratio) },
    });
  }

  /** Paints what was filmed of it at a time. */
  function paintFilm(draw: Draw, { look }: Frame, playing: Playing, opacity: number) {
    const shown = films.show(playing);
    if (shown) draw({ pipeline: 'body', mesh: quad, textures: { picture: shown.picture, grainMap }, numbers: { area: areaOf(look, FILMED), opacity } });
  }

  /** Paints it as it has stood for so many seconds, beside a film that shows so far as well. The wind is in its crown only once that is gone, and until the next one comes. */
  function paintStanding(draw: Draw, { look }: Frame, picture: Texture, time: number, filmed: number) {
    const lies = time - STANDS + 2 * HANDS_OVER;
    draw({ pipeline: 'standing', mesh: quad, textures: { picture, grainMap }, numbers: {
      area: areaOf(look, STANDS_ON), opacity: Math.min(handover(time)[0], handover(lies)[1]), loose: smooth((time - HANDS_OVER - AIRS) / 2) * smooth(-lies / 1.6), shade: 1 - filmed,
    } });
  }

  return {
    draws: ['renewed', 'body', 'standing', 'gaze', 'pollen', 'flock'],
    filmed: true,
    needs(frame, stays) {
      const { look, changed } = frame;
      const { awake } = seen(frame);
      if (!awake && !stays) return undefined;
      pollen ??= mesh({ row: 'corner', data: QUAD }, { row: 'pollen', data: pollenOf() });
      const land = landOf(changed, 'deer');
      const playing: readonly Playing[] = awake ? filmsAt(awake) : [{ film: `deer-${risesFrom(land)}`, at: -1 }];
      return {
        pictures: risesWith(changed)(look),
        films: playing.map(({ film, at }) => ({ film, at, width: finely(film, scaleThere(look, land), look.ratio) })),
        waits: awake?.since === 0,
      };
    },
    lies(frame) {
      const { awake, land } = seen(frame);
      return awake && { land, share: goesByChanged(awake) };
    },
    dusk: (frame) => duskOf(seen(frame).act),
    moves(frame) {
      const { act, near, land } = seen(frame);
      const quiet = near || (act !== undefined && act.name !== 'dawns');
      const hush = silence(Number(quiet), frame.now, quiet ? [HUSH_MS[0], EASE.out] : [HUSH_MS[1], EASE.soft]);
      const [breathes, full] = [breathesIn(act), breathAt(frame.clock)];
      return { sleeper: BREATHES[land], breath: [HEAVES * full * breathes, (1 - full) * breathes, hush], ...swellsOf(act) };
    },
    /** What of the land lies over the tiles. */
    ground(draw, frame) {
      const { act, awake, land } = seen(frame);
      if (!awake || !act || act.name === 'darkens') return;
      const times = pictureOf('times', frame.now);
      const lay = (name: 'open' | 'asleep', by: keyof typeof COMES_BY, since: number, opacity = 1) => {
        const picture = pictureOf(name, frame.now);
        if (picture && times && opacity > 0) draw({ pipeline: 'renewed', mesh: rectangle, textures: { picture, home: times }, numbers: { area: areaOf(frame.look, LANDS), by: COMES_BY[by], since, opacity } });
      };
      const [comes, left] = handover(act.time);
      // The tiles of the changed land have the beast on them, and look a little softer from afar. That goes once the first film hides it, and shows again before the last one goes.
      if (land === 'changed') {
        lay('asleep', 'ever', WITH_ITSELF, act.name === 'dawns' ? 1 - comes : 1 - left);
        return;
      }
      const rises = risesFrom(awake.from);
      const share = isScene(act.name) ? act.time / SCENES[act.name] : 1;
      if (rises === 'wake') lay('asleep', 'first', 1);
      lay('open', rises, act.name === rises ? share : 1);
      if (act.name === 'lie') lay('asleep', 'lie', share);
    },
    paint(draw, frame) {
      const { look: { ground, on }, now, clock, changed } = frame;
      const land = landOf(changed, 'deer');
      const { awake, act, near } = seen(frame);
      if (!awake && !overlap(ground, LANDS)) return;
      if (near && !noticed && clock - scared > SCARED_AGAIN) scared = clock;
      noticed = near;
      // It looks up through the lake until the ground moves.
      const looksUp = act ? act.name === 'darkens' : near;
      const open = gaze(Number(looksUp), now, looksUp ? [GAZE_MS[0], EASE.soft] : [act ? 500 : GAZE_MS[1], EASE.soft]);
      if (open > 0.004 || (!act && clock - scared < RINGS)) paintEye(draw, frame, EYES[land], open, 0.25 * Math.sin(clock * 0.23), clock - scared);

      if (awake && act) {
        const filmed = filmsAt(awake);
        const standing = act.name === 'stands' ? pictureOf('standing', now) : undefined;
        for (const { film, at, opacity } of filmed) {
          if (standing && film === 'deer-lie') paintStanding(draw, frame, standing, act.time, Math.max(...filmed.map((each) => each.opacity)));
          if (at >= 0) paintFilm(draw, frame, { film, at }, opacity);
        }
        if (standing) paintEye(draw, frame, EYES.standing, opensOf(act), 0.35 + 0.65 * smooth((act.time - 1.8) / 1.6), RINGS);
        const sheds = shedsFor(awake);
        if (sheds > 0 && pollen) draw({ pipeline: 'pollen', mesh: pollen, textures: { grainMap }, numbers: { origin: on(MIDDLE), since: sheds, amount: 0.95 * (1 - Number(act.name === 'dawns') * smooth(act.time / 2)), valleys } });
      }
      // Birds leave the trees in alarm, or now and then for no reason that anybody could tell.
      const fright = awake ? awake.since - 0.25 : clock - scared;
      const roosts = ROOSTS[land];
      for (const [index, roost] of roosts.entries()) paintFlock(draw, frame, roost, fright - 0.18 * index, 11);
      if (!awake) {
        const beat = Math.floor(clock / FLOCKS);
        paintFlock(draw, frame, roosts[Math.floor(chance(beat, 92) * roosts.length)], clock - (beat + 0.55 * chance(beat, 91)) * FLOCKS, 7);
      }
    },
  };
}
