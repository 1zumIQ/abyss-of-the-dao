import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import type { Extent } from '@daoyuan/world-map/atlas';
import { BREATHES, CROWNS, EYES, FILMED, LANDS, ROOSTS, SCENES, STANDS_ON, VALLEYS, type Eye, type Land, type Roost, type Scene } from '../art/deer';
import { overlap } from '../art/ground';
import { BEAST_PICTURES, FILM_LARGE_FROM, FILM_UNITS, filmsOf, tilesOver, type FilmFile, type Picture } from '../art/index';
import { actOf, breathAt, breathesIn, duskOf, FRAMED, handover, HANDS_OVER, HEAVES, landUnder, opensOf, shedsFor, STANDS, swellsOf, type Act } from '../life/deer';
import { chance, smooth } from '../math';
import { finestIn, widthFor } from './contents';
import type { Device, Mesh, Screen, Texture } from './device';
import { createEased, EASE } from './eased';
import { createFilm, playable, type Film } from './film';
import type { Frame, Look } from './look';
import { QUAD } from './meshes';
import type { Pictures } from './pictures';
import type { Numbers } from './pipelines';
import type { Draw } from './recorder';

/** Milliseconds in which the wind falls silent and comes back, and in which the eye in the lake opens and closes again. */
const [HUSH_MS, GAZE_MS] = [[650, 2600], [2100, 1500]] as const;
/** So many milliseconds after somebody came near, they are not only passing by. */
const STAYS_MS = 700;
/** Seconds after which birds may be scared up again, how long a flock is seen and the rings on the lake are, and about how often a flock leaves the forest by itself. */
const [SCARED_AGAIN, FLIES, RINGS, FLOCKS] = [9, 8.5, 6, 41];
/** Seconds in which what was filmed around it drifts off once it stands. */
const AIRS = 0.9;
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
const WITH_ITSELF = 1.012;
const isScene = (name: Act['name']): name is Scene => name in SCENES;

/** Land that lies over the tiles. */
type Renewed = Readonly<{ textures: Readonly<Record<'picture' | 'home', Texture>>; numbers: Numbers<'renewed'> }>;
export type Beast = Readonly<{
  /** Whether this browser can show how it rises. Where it cannot, nothing wakes it. */
  readonly able: boolean;
  /** Whether what is filmed of it has fallen behind, so that everything about it has to wait. */
  readonly late: boolean;
  /** What it needs at a moment: all it rises with once somebody stays over it, or it is up. */
  wants(frame: Frame): readonly Picture[];
  /** Asks for all that it rises with from a land, and tells whether it is there. */
  rouse(look: Look, land: Land): boolean;
  /** How dark it is around it. */
  dusk(frame: Frame): number;
  /** What the scene has to know of the land over it. */
  land(frame: Frame): Pick<Numbers<'scene'>, 'sleeper' | 'breath' | 'swells' | 'lifts'>;
  /** What of the land lies over the tiles. */
  renewed(frame: Frame): readonly Renewed[];
  paint(draw: Draw, frame: Frame): void;
}>;

/** Paints the beast that sleeps under the forest: the eye that opens when somebody comes near, how it rises, and how it lies down. */
export function createBeast(device: Pick<Device, 'mesh' | 'screen'>, life: Lifetime, quad: Mesh, surroundings: Readonly<{ grainMap: Texture; scene: Texture; air: Texture; front: Texture }>, { show, holds }: Pick<Pictures, 'show' | 'holds'>, still: boolean): Beast {
  const { grainMap } = surroundings;
  const pollen = device.mesh({ row: 'corner', data: QUAD }, { row: 'pollen', data: pollenOf() });
  const birds = device.mesh({ row: 'corner', data: QUAD }, { row: 'seed', data: Float32Array.from({ length: BIRDS * 4 }, (_, index) => chance(index, 23)) });
  const valleys = VALLEYS.flat().flatMap(([east, north]) => [east - MIDDLE[0], north - MIDDLE[1]]);
  const [silence, gaze] = [createEased(), createEased()];
  let [noticed, scared] = [false, -Infinity];
  /** Since when somebody has been over it, and whether they woke it. */
  let [cameAt, roused] = [Infinity, false];

  const { screen: screenOf } = device;
  /** The film of every scene that this browser can decode, once that is known; null where it can decode or show none. */
  let files: ((scene: Scene) => FilmFile) | null | undefined = screenOf ? undefined : null;
  const films = new Map<Scene, Readonly<{ film: Film; screen: Screen; life: Lifetime }>>();
  let late = false;
  /** Finds out what this browser can decode, the first time that this matters. */
  const ask = (look: Look) => {
    if (files !== undefined || asking) return;
    asking = true;
    // The denser a screen, the less of a coarser film one sees on it, and a phone has less to decode it with.
    const size = (scaleThere(look) * FILM_UNITS) / Math.sqrt(look.ratio) < FILM_LARGE_FROM ? 'small' : 'large';
    const kinds = filmsOf('rise', size);
    life.await(playable(kinds), (outcome) => {
      const kind = outcome.kind === 'succeeded' && outcome.value ? kinds.indexOf(outcome.value) : -1;
      files = kind < 0 ? null : (scene) => filmsOf(scene, size)[kind];
    });
  };
  let asking = false;
  /** The film of a scene, which begins to load when it is first asked for. */
  const filmOf = (scene: Scene) => {
    let playing = films.get(scene);
    if (!playing && files && screenOf) {
      const [own, file] = [life.child(), files(scene)];
      const { width, height } = file;
      playing = { film: createFilm(own, file), screen: own.acquire(() => screenOf(width, height), (made) => { made.release(); }), life: own };
      films.set(scene, playing);
    }
    return playing;
  };
  /** Lets go of every film but those of some scenes: each is played once from its beginning. */
  const keep = (...scenes: readonly Scene[]) => {
    for (const [scene, { life: own }] of films) {
      if (scenes.includes(scene)) continue;
      own.close();
      films.delete(scene);
    }
  };

  const area = ({ look: { on, scale } }: Frame, [west, south, east, north]: Extent) => [...on([west, north]), (east - west) * scale, (south - north) * scale];
  /** How many pixels an 亿里 has once the camera is where all of it shows. */
  const scaleThere = (look: Look) => Math.max(look.scale, Math.min(look.width / (FRAMED[2] - FRAMED[0]), look.height / (FRAMED[3] - FRAMED[1])));
  /** Its pictures, as large as the canvas will show them. */
  const fitted = (look: Look) => Object.values(BEAST_PICTURES).map(({ width, units, ...picture }): Picture => ({ ...picture, width: picture.key === BEAST_PICTURES.times.key ? width : Math.max(width >> 2, widthFor(width, units * scaleThere(look))) }));
  /** All that it rises with. Where it has slept, that is the land without it as well, as far as one will see it. */
  const risesWith = (look: Look, land: Land): readonly Picture[] => {
    if (land === 'untouched') return fitted(look);
    const finest = finestIn({ level: look.level + Math.log2(scaleThere(look) / look.scale) });
    const asleep = new Set(tilesOver(finest, FRAMED, land).map(({ key }) => key));
    return [...fitted(look), ...tilesOver(finest, FRAMED, 'untouched').filter(({ key }) => !asleep.has(key))];
  };
  const pictureOf = (name: keyof typeof BEAST_PICTURES, now: number) => show(BEAST_PICTURES[name], now)?.texture;
  /** What it does just now, and whether somebody is over it. */
  const seen = ({ beast: { awake }, pointed }: Frame) => ({ awake, act: awake && actOf(awake), near: pointed === 'deer' });
  /** The scene that begins it all. */
  const firstOf = (land: Land): Scene => (land === 'untouched' ? 'rise' : 'wake');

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

  /** Shows a scene at a time, and tells whether it keeps up. */
  function paintFilm(draw: Draw, frame: Frame, scene: Scene, time: number, opacity: number): boolean {
    const playing = filmOf(scene);
    if (!playing) return files === null;
    const keepsUp = playing.film.show(time, playing.screen);
    draw({ pipeline: 'film', mesh: quad, textures: { picture: playing.screen, grainMap }, numbers: { area: area(frame, FILMED), opacity } });
    return keepsUp;
  }

  /** Paints it as it stands beside a film that shows so far as well, with so much of the wind in its crown. */
  function paintStanding(draw: Draw, frame: Frame, picture: Texture, opacity: number, filmed: number, loose: number) {
    draw({ pipeline: 'standing', mesh: quad, textures: { picture, grainMap }, numbers: { area: area(frame, STANDS_ON), opacity, loose, shade: 1 - filmed } });
  }

  return {
    get able() { return files !== null; },
    get late() { return late; },
    wants(frame) {
      const { awake, near } = seen(frame);
      if (still || (!awake && !near)) {
        [cameAt, roused] = [Infinity, false];
        keep();
        return [];
      }
      cameAt = Math.min(cameAt, frame.now);
      ask(frame.look);
      if (files === null || (!awake && !roused && frame.now - cameAt <= STAYS_MS)) return [];
      if (!awake) filmOf(firstOf(frame.beast.land));
      // The other land than the one that shows comes under all of this later, and has to be there by then.
      return [...risesWith(frame.look, awake?.from ?? frame.beast.land), ...(awake ? tilesOver(finestIn(frame.look), frame.look.ground, landUnder(awake) === 'changed' ? 'untouched' : 'changed') : [])];
    },
    rouse(look, land) {
      roused = true;
      ask(look);
      return risesWith(look, land).every(holds) && [...films.values()].some(({ film }) => film.ready);
    },
    dusk: (frame) => (still ? 0 : duskOf(seen(frame).act)),
    land(frame) {
      const { act, near } = seen(frame);
      const quiet = near || (act !== undefined && act.name !== 'dawns');
      const hush = still ? 0 : silence(Number(quiet), frame.now, quiet ? [HUSH_MS[0], EASE.out] : [HUSH_MS[1], EASE.soft]);
      const [breathes, full] = [breathesIn(act), breathAt(frame.clock)];
      const { awake, land } = frame.beast;
      return { sleeper: [...BREATHES[awake ? landUnder(awake) : land]], breath: still ? [0, 0, 0] : [HEAVES * full * breathes, (1 - full) * breathes, hush], ...swellsOf(still ? undefined : act) };
    },
    renewed(frame) {
      const { act, awake } = seen(frame);
      if (still || !awake || !act || act.name === 'darkens') return [];
      const times = pictureOf('times', frame.now);
      const lay = (name: 'open' | 'asleep', by: keyof typeof COMES_BY, since: number, opacity = 1): readonly Renewed[] => {
        const picture = pictureOf(name, frame.now);
        return picture && times && opacity > 0 ? [{ textures: { picture, home: times }, numbers: { area: area(frame, LANDS), by: COMES_BY[by], since, opacity } }] : [];
      };
      const [comes, left] = handover(act.time);
      // The tiles of the changed land have the beast on them, and look a little softer from afar. That goes once the first film hides it, and shows again before the last one goes.
      if (landUnder(awake) === 'changed') return lay('asleep', 'ever', WITH_ITSELF, act.name === 'dawns' ? 1 - comes : 1 - left);
      const rises = firstOf(awake.from);
      const share = isScene(act.name) ? act.time / SCENES[act.name] : 1;
      return [
        ...(rises === 'wake' ? lay('asleep', 'first', 1) : []),
        ...lay('open', rises, act.name === rises ? share : 1),
        ...(act.name === 'lie' ? lay('asleep', 'lie', share) : []),
      ];
    },
    paint(draw, frame) {
      late = false;
      if (still) return;
      const { look: { ground, on }, now, clock, beast: { land } } = frame;
      const { awake, act, near } = seen(frame);
      if (!awake && !overlap(ground, LANDS)) return;
      if (near && !noticed && clock - scared > SCARED_AGAIN) scared = clock;
      noticed = near;
      // It looks up through the lake until the ground moves.
      const looksUp = act ? act.name === 'darkens' : near;
      const open = gaze(Number(looksUp), now, looksUp ? [GAZE_MS[0], EASE.soft] : [act ? 500 : GAZE_MS[1], EASE.soft]);
      const under = awake ? awake.from : land;
      if (open > 0.004 || (!act && clock - scared < RINGS)) paintEye(draw, frame, EYES[under], open, 0.25 * Math.sin(clock * 0.23), clock - scared);

      if (awake && act) {
        const rises = firstOf(awake.from);
        const [comes, left] = handover(act.time);
        if (act.name === 'darkens') {
          // Its first picture lies there unseen, so that nothing has to be made ready for it while the ground breaks.
          paintFilm(draw, frame, rises, 0, 0);
          late = !films.get(rises)?.film.ready && files !== null && act.time > 0.9;
        } else if (isScene(act.name)) {
          keep(act.name, 'lie');
          if (act.name !== 'lie' && act.time > 4) filmOf('lie');
          late = !paintFilm(draw, frame, act.name, act.time, act.name === 'wake' ? comes : 1);
        } else if (act.name === 'stands') {
          filmOf('lie');
          // What still hangs in the air behind it drifts off. The wind is in its crown only after that, and until the next film comes.
          const [airs, lies] = [1 - smooth((act.time - HANDS_OVER) / AIRS), act.time - STANDS + 2 * HANDS_OVER];
          const [next, stays] = handover(lies);
          const standing = pictureOf('standing', now);
          if (airs > 0 || !standing) paintFilm(draw, frame, rises, SCENES[rises], standing ? airs : 1);
          else keep('lie');
          if (standing) paintStanding(draw, frame, standing, Math.min(comes, stays), Math.max(airs, next), smooth((act.time - HANDS_OVER - AIRS) / 2) * smooth(-lies / 1.6));
          if (lies > 0) late = !paintFilm(draw, frame, 'lie', 0, next);
          if (standing) paintEye(draw, frame, EYES.standing, opensOf(act), 0.35 + 0.65 * smooth((act.time - 1.8) / 1.6), RINGS);
        } else paintFilm(draw, frame, 'lie', SCENES.lie, left);
        const sheds = shedsFor(awake);
        if (sheds > 0) draw({ pipeline: 'pollen', mesh: pollen, textures: { grainMap }, numbers: { origin: on(MIDDLE), since: sheds, amount: 0.95 * (1 - Number(act.name === 'dawns') * smooth(act.time / 2)), valleys } });
      }
      // Birds leave the trees in alarm, or now and then for no reason that anybody could tell.
      const fright = awake ? awake.since - 0.25 : clock - scared;
      const roosts = ROOSTS[under];
      for (const [index, roost] of roosts.entries()) paintFlock(draw, frame, roost, fright - 0.18 * index, 11);
      if (!awake) {
        const beat = Math.floor(clock / FLOCKS);
        paintFlock(draw, frame, roosts[Math.floor(chance(beat, 92) * roosts.length)], clock - (beat + 0.55 * chance(beat, 91)) * FLOCKS, 7);
      }
    },
  };
}
