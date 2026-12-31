import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import type { Point } from '@daoyuan/world-map/atlas';
import { BREATHES } from '../art/deer';
import type { EncounterId } from '../art/encounters';
import type { Picture } from '../art/index';
import { changedBy, CHANGING, onceForAll, type Changed, type ChangeId } from '../art/lands';
import type { Pace } from '../life/course';
import { swellsOf } from '../life/deer';
import { blastAt } from '../life/explosion';
import type { Drag, Hand } from '../life/interaction';
import type { Strike } from '../life/storm';
import type { Laid } from './cutouts';
import type { Moves } from './deer';
import type { Drawing, Encounter } from './encounter';
import { entriesOf, type Encounters } from './encounters';
import { createFilms, type Wanted } from './films';
import type { LivingLayers } from './living-layers';
import { latest, type Frame, type Look } from './look';
import type { Needs, Palette } from './painter';
import type { Pictures } from './pictures';
import type { Draw } from './recorder';
import { createWarmUp } from './warm-up';

/** Whoever is over a wonder for so many milliseconds is not only passing by. */
const STAYS_MS = 700;

const NOTHING: Needs = { pictures: [] };

/** How much of each replacement motion map shows during a transition. */
export type LandShares = Readonly<Partial<Record<ChangeId, number>>>;

type Mounted = Pick<Encounter, 'course'> & {
  id: EncounterId;
  painter: Drawing;
  /** Resource readiness belongs to this device and only to the current playback. */
  taken?: Needs;
  begun: boolean;
};

/** One device session. All passes and gestures visit the same mounted instances in the order of the map. */
export function mountEncounters(encounters: Encounters, palette: Omit<Palette, 'films' | 'mesh' | 'discover'>, life: Lifetime, pictures: Pick<Pictures, 'pace'>, discover: (id: EncounterId) => void) {
  const { device, still } = palette;
  const films = createFilms(device, life);
  const warmUp = createWarmUp(device, palette.surroundings, palette.blank);
  const kit = { ...palette, mesh: device.mesh, films };
  const there: Mounted[] = [];
  for (const [id, encounter] of entriesOf(encounters)) {
    if (!still || encounter.still) there.push({ id, painter: encounter.mount({ ...kit, discover: () => { discover(id); } }), course: encounter.course, begun: false });
  }
  const mounted: { [Id in EncounterId]?: Mounted & { painter: ReturnType<Encounters[Id]['mount']> } } =
    Object.fromEntries(there.map((entry) => [entry.id, entry]));
  const resting = there.flatMap(({ painter }) => painter.asleep ?? []);
  const cut = there.filter(({ painter }) => painter.lay);
  const weather = there.flatMap(({ painter }) => painter.weather ?? []);
  const preparing = there.filter(({ painter, course }) => course ? !still : painter.needs);
  const figures = there.filter(({ painter }) => painter.under);
  const brushes = there.filter(({ painter }) => painter.brush);
  const urgent: Picture[] = [];
  const playing: Wanted[] = [];
  let [pointed, cameAt]: [string | null, number] = [null, 0];
  const FLAT = { sleeper: BREATHES.untouched, breath: [0, 0, 0], ...swellsOf(undefined) } as const satisfies Moves;

  const asleepAt = (look: Look, changed: Changed): readonly Picture[] => resting.flatMap((asleep) => asleep(look, changed));
  const asleepOn = onceForAll((changed) => latest((look: Look) => asleepAt(look, changed)));
  return {
    /** Figures answer in paint order, before the outlines on the ground. */
    under(spot: Point, room: number) {
      for (const { id, painter } of figures) {
        const hit = painter.under?.(spot, room);
        if (hit) return { id, ...hit };
      }
    },
    approach: (spot: Point, clock: number) => there.some(({ painter }) => painter.approach?.(spot, clock)),
    brush(hand: Hand) {
      for (const { id, painter } of brushes) {
        const hit = painter.brush?.(hand);
        if (hit) return { id, ...hit };
      }
    },
    lift() { for (const { painter } of there) painter.lift?.(); },
    drag(drag: Drag) { for (const { painter } of there) painter.drag?.(drag); },
    lay: (frame: Frame): readonly Laid[] => cut.flatMap(({ painter }) => painter.lay?.(frame) ?? []),
    lightning(frame: Frame, strikes: Strike[]) { mounted.tenth?.painter.lightning(frame, strikes); },
    /** The pictures with which a view shows those that sleep, where these have changed their land: of the view that is painted, and of one that the camera is on its way to. */
    asleep: (look: Look, changed: Changed) => asleepOn(changed)(look), asleepAt,
    /** Keep the loading order of course assets, base tiles, then local details, independent of paint order. */
    needs(frame: Frame, wanted: Picture[] = []): readonly Picture[] {
      if (frame.pointed !== pointed) [pointed, cameAt] = [frame.pointed, frame.now];
      urgent.length = 0;
      playing.length = 0;
      for (const entry of preparing) {
        const { id, painter, course } = entry;
        const stays = id === pointed && frame.now - cameAt >= STAYS_MS;
        const needs = painter.needs?.(frame, stays) ?? NOTHING;
        const active = frame.awake[id] !== undefined;
        if (active) entry.taken = needs;
        else if (entry.taken) {
          entry.taken = undefined;
          entry.begun = false;
        }
        // The driver makes what is asked for, and that takes a moment as well.
        if (needs.prepare) device.ready(needs.prepare);
        if (!still && (stays || active)) for (const names of [painter.draws, painter.later]) if (names) warmUp.ask(names);
        if (needs.pictures.length) (course ? urgent : wanted).push(...needs.pictures);
        if (needs.films) playing.push(...needs.films);
      }
      if (!still) {
        films.play(playing, frame.now);
        warmUp.turn(frame.now);
      }
      if (urgent.length) wanted.unshift(...urgent);
      return wanted;
    },
    /** Whether a reader can wake one here. Not every browser can decode a film, and what draws it may not be had, just now or at all. */
    able(id: EncounterId) {
      const painter = mounted[id]?.painter;
      return !still && painter?.open !== false && (films.able !== false || !painter?.filmed) && !(painter?.draws && device.missing(...painter.draws));
    },
    /** Whether time goes on for one that is awake, by what the last frame took. It waits for its first frame. */
    pace(id: EncounterId): Pace {
      // The last frame's resources cannot advance a shot between device loss and the next mount.
      if (device.lost) return 'waits';
      const entry = mounted[id];
      if (still || !entry) return 'ends';
      const { taken, painter } = entry;
      if (!taken) return 'waits';
      if (painter.draws && !device.ready(...painter.draws)) return device.missing(...painter.draws) ? 'ends' : 'waits';
      let waiting = false;
      if (taken.films) {
        for (const film of taken.films) {
          const pace = films.pace(film);
          if (pace === 'ends' && !entry.begun && film === taken.films[0]) return 'ends';
          if (pace === 'waits') waiting = true;
        }
      }
      // Once playback has begun it goes on without a sheet that the device had to evict.
      if (!entry.begun) {
        for (const picture of taken.pictures) {
          const pace = pictures.pace(picture);
          if (pace === 'ends') return 'ends';
          if (pace === 'waits' && taken.waits) waiting = true;
        }
      }
      if (waiting) return 'waits';
      if (taken.waits) entry.begun = true;
      return 'goes';
    },
    /** Whose land has changed on the tiles that show. While some are up that change it, also all that a view may show in the meantime, `before` and `after`, and how far the haze goes by the maps of the land that each leaves behind. */
    lands(frame: Frame): Readonly<{ changed: Changed; up?: Readonly<{ before: Changed; after: Changed; shares: LandShares }> }> {
      const up = CHANGING.flatMap((id) => { const lies = mounted[id]?.painter.lies?.(frame); return lies ? [{ id, ...lies }] : []; });
      if (up.length === 0) return { changed: frame.changed };
      const others = [...frame.changed].filter((id) => !up.some((one) => one.id === id));
      return {
        changed: changedBy([...others, ...up.filter(({ land }) => land === 'changed').map(({ id }) => id)]),
        up: { before: changedBy(others), after: changedBy([...others, ...up.map(({ id }) => id)]), shares: Object.fromEntries(up.map(({ id, share }) => [id, share])) },
      };
    },
    /** How dark it is around the deer, what the scene has to know of the land over that, and how hard the wind blows against the weather over the city. */
    dusk: (frame: Frame) => mounted.deer?.painter.dusk(frame) ?? 0,
    moves: (frame: Frame) => mounted.deer?.painter.moves(frame) ?? FLAT,
    /** What the blast over the river bend does to the land. */
    blast: (frame: Frame) => blastAt(mounted.explosion && frame.awake.explosion),
    get relief() { return mounted.explosion?.painter.relief; },
    get headwind() { return mounted.city?.painter.wind ?? 0; },
    /** Whether one of them hides the whole map. */
    hides: (frame: Frame) => there.some(({ painter }) => painter.hides?.(frame)),
    /** What one of them is about to need is drawn with out of sight, in the pass for its target. */
    warmUp,
    ground(draw: Draw, frame: Frame) { for (const { painter } of there) painter.ground?.(draw, frame); },
    paint(draw: Draw, frame: Frame, laid: readonly Laid[] = [], rush = 0) { for (const { painter } of there) painter.paint?.(draw, frame, laid, rush); },
    weather(draw: Draw, frame: Frame, fall: LivingLayers['fall']) { for (const paint of weather) paint(draw, frame, fall); },
    over(draw: Draw, frame: Frame) { for (const { painter } of there) painter.over?.(draw, frame); },
  };
}
