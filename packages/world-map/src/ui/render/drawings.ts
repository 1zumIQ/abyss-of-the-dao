import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import type { Point } from '@daoyuan/world-map/atlas';
import { BREATHES } from '../art/deer';
import type { EncounterId } from '../art/encounters';
import type { Picture } from '../art/index';
import { changedBy, onceForAll, type Changed } from '../art/lands';
import { swellsOf } from '../life/deer';
import type { Drag, Hand } from '../life/interaction';
import type { Strike } from '../life/storm';
import type { Cutouts, Laid } from './cutouts';
import type { Moves } from './deer';
import type { Device } from './device';
import type { Drawing } from './encounter';
import { entriesOf, type Encounters } from './encounters';
import { createFilms, type Pace, type Wanted } from './films';
import { latest, type Frame, type Look } from './look';
import type { Needs, Palette } from './painter';
import type { Pictures } from './pictures';
import type { Draw } from './recorder';

/** Whoever is over a wonder for so many milliseconds is not only passing by. */
const STAYS_MS = 700;

const NOTHING: Needs = { pictures: [] };

type Mounted = { [Id in EncounterId]?: Drawing & ReturnType<Encounters[Id]['mount']> };

/** One device session. All passes and gestures visit the same mounted instances in the order of the map. */
export function mountEncounters(encounters: Encounters, device: Device, life: Lifetime, palette: Omit<Palette, 'films' | 'mesh'>, pictures: Pick<Pictures, 'holds' | 'answered'>, cutouts: Cutouts, still: boolean) {
  const films = createFilms(device, life);
  const kit = { ...palette, mesh: device.mesh, films, device, cutouts, still };
  const there = entriesOf(encounters).flatMap(([id, encounter]) => still && !encounter.still ? [] : [{ id, painter: encounter.mount(kit), course: encounter.course }]);
  const mounted: Mounted = Object.fromEntries(there.map(({ id, painter }) => [id, painter]));
  const changing = there.filter(({ painter }) => painter.lies);
  const cut = there.filter(({ painter }) => painter.lay);
  const preparing = there.filter(({ painter, course }) => course ? !still : painter.needs);
  /** What each that is awake took in the last frame, and those that have had all without which they cannot begin. */
  const taken = new Map<EncounterId, Needs>();
  const begun = new Set<EncounterId>();
  let [pointed, cameAt]: [string | null, number] = [null, 0];
  const FLAT = { sleeper: [...BREATHES.untouched], breath: [0, 0, 0], ...swellsOf(undefined) } as const satisfies Moves;

  const asleepAt = (look: Look, changed: Changed): readonly Picture[] => there.flatMap(({ painter }) => painter.asleep?.(look, changed) ?? []);
  const asleepOn = onceForAll((changed) => latest((look: Look) => asleepAt(look, changed)));
  return {
    /** Figures answer in paint order, before the outlines on the ground. */
    under(spot: Point, room: number) {
      for (const { id, painter } of there) {
        const hit = painter.under?.(spot, room);
        if (hit) return { id, ...hit };
      }
    },
    approach: (spot: Point, clock: number) => there.some(({ painter }) => painter.approach?.(spot, clock)),
    brush(hand: Hand) {
      for (const { id, painter } of there) {
        const hit = painter.brush?.(hand);
        if (hit) return { id, ...hit };
      }
    },
    lift() { for (const { painter } of there) painter.lift?.(); },
    drag(drag: Drag) { for (const { painter } of there) painter.drag?.(drag); },
    lay: (frame: Frame): readonly Laid[] => cut.flatMap(({ painter }) => painter.lay?.(frame) ?? []),
    lightning(frame: Frame, strikes: Strike[]) { mounted.tenth?.lightning(frame, strikes); },
    /** The pictures with which a view shows those that sleep, where these have changed their land: of the view that is painted, and of one that the camera is on its way to. */
    asleep: (look: Look, changed: Changed) => asleepOn(changed)(look), asleepAt,
    /** Keep the loading order of course assets, base tiles, then local details, independent of paint order. */
    needs(frame: Frame, base: readonly Picture[] = []): readonly Picture[] {
      if (frame.pointed !== pointed) [pointed, cameAt] = [frame.pointed, frame.now];
      const [wanted, local, playing]: [Picture[], Picture[], Wanted[]] = [[], [], []];
      for (const { id, painter, course } of preparing) {
        const stays = id === pointed && frame.now - cameAt >= STAYS_MS;
        const needs = painter.needs?.(frame, stays) ?? NOTHING;
        const active = frame.awake[id] !== undefined;
        if (active) taken.set(id, needs);
        else if (taken.delete(id)) begun.delete(id);
        // The driver makes what is asked for, and that takes a moment as well.
        if (needs.prepare) device.ready(needs.prepare);
        if ((stays || active) && painter.draws) device.ready(...painter.draws);
        (course ? wanted : local).push(...needs.pictures);
        if (needs.films) playing.push(...needs.films);
      }
      if (!still) films.play(playing, frame.now);
      wanted.push(...base, ...local);
      return wanted;
    },
    /** Whether a reader can wake one here. Not every browser can decode a film. */
    able: (id: EncounterId) => !still && (films.able !== false || !mounted[id]?.filmed),
    open: (id: EncounterId) => mounted[id]?.open !== false,
    /** Whether time goes on for one that is awake, by what the last frame took. It waits for its first frame. */
    pace(id: EncounterId): Pace {
      const { pictures: wanted, films: shows = [], waits = false } = taken.get(id) ?? NOTHING;
      const draws = mounted[id]?.draws;
      if (!taken.has(id) || (draws && !device.ready(...draws))) return 'waits';
      const paces = shows.map((each) => films.pace(each));
      // Once it has begun it goes on without what cannot be had.
      if (!begun.has(id)) {
        if (paces[0] === 'ends' || wanted.some((picture) => pictures.answered(picture) && !pictures.holds(picture))) return 'ends';
        if (waits && !wanted.every((picture) => pictures.holds(picture))) return 'waits';
      }
      if (paces.includes('waits')) return 'waits';
      if (waits) begun.add(id);
      return 'goes';
    },
    /** Whose land has changed on the tiles that show. While some are up that change it, also all that a view may show in the meantime, `before` and `after`, and how far the haze goes by the maps of the land that each leaves behind. */
    lands(frame: Frame): Readonly<{ changed: Changed; up?: Readonly<{ before: Changed; after: Changed; shares: Readonly<Partial<Record<EncounterId, number>>> }> }> {
      const up = changing.flatMap(({ id, painter }) => { const lies = painter.lies?.(frame); return lies ? [{ id, ...lies }] : []; });
      if (up.length === 0) return { changed: frame.changed };
      const others = [...frame.changed].filter((id) => !up.some((one) => one.id === id));
      return {
        changed: changedBy([...others, ...up.filter(({ land }) => land === 'changed').map(({ id }) => id)]),
        up: { before: changedBy(others), after: changedBy([...others, ...up.map(({ id }) => id)]), shares: Object.fromEntries(up.map(({ id, share }) => [id, share])) },
      };
    },
    /** How dark it is around the deer, what the scene has to know of the land over that, and how hard the wind blows against the weather over the city. */
    dusk: (frame: Frame) => mounted.deer?.dusk(frame) ?? 0,
    moves: (frame: Frame) => mounted.deer?.moves(frame) ?? FLAT,
    get headwind() { return mounted.city?.wind ?? 0; },
    ground(draw: Draw, frame: Frame) { for (const { painter } of there) painter.ground?.(draw, frame); },
    paint(draw: Draw, frame: Frame, laid: readonly Laid[] = [], rush = 0) { for (const { painter } of there) painter.paint?.(draw, frame, laid, rush); },
    over(draw: Draw, frame: Frame) { for (const { painter } of there) painter.over?.(draw, frame); },
  };
}
