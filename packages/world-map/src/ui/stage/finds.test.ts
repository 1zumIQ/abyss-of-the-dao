import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSurroundings } from '../../../testing/map';
import { createSequence } from '../../../testing/stage/sequence';
import { SCENES, type Setting } from '../../../testing/stage/setting';
import { ENCOUNTER_IDS, isTarget, MEANT_FROM, TARGET_IDS, TARGETS, type EncounterId, type Target, type TargetId } from '../art/encounters';
import { tileAt } from '../art/index';
import { changedBy } from '../art/lands';
import { FINEST_LEVEL } from '../art/scroll';
import type { View } from '../render/look';
import { createPainting } from '../render/painting';
import { createCamera } from './camera';
import { createEncounterRuntime } from './runtime';

const DESKTOP = { width: 1280, height: 800, ratio: 1 };
const PHONE = { width: 390, height: 844, ratio: 2 };
const STEP = 1 / 30;

/** What the reader sees whom the chart sends to an encounter. */
function sightOn(id: EncounterId, { ratio, ...stage }: typeof PHONE): View {
  const camera = createCamera(() => ratio, () => changedBy([]));
  camera.resize(stage);
  camera.meet(createEncounterRuntime(camera, () => {}).sightOf(id), 0);
  return camera.view;
}

describe('a find', () => {
  const life = { current: createLifetime(liveRunner) };
  beforeEach(() => { life.current = createLifetime(liveRunner); });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
  });

  /** Plays a scene with all that its script has the reader do, until a while after it was found or a given second, and gives everything that was and when. Now and then it may only be passed by. */
  async function play(id: EncounterId, stage: typeof PHONE, { view, passes = () => false, stalls = () => false, until = 98 }: Readonly<{ view?: View; passes?: (seconds: number) => boolean; stalls?: (url: string) => boolean; until?: number }> = {}) {
    const surroundings = createSurroundings();
    surroundings.network.picture = (url) => (stalls(url) ? 'stalls' : 'comes');
    const wonder = SCENES.find((name) => name === id);
    const settings = { ...stage, webgl: false, changed: false };
    // Some scenes play by themselves for whoever comes there and waits.
    const setting: Setting = wonder && wonder !== 'map' ? { ...settings, wonder, view } : { ...settings, wonder: 'map', view: view ?? sightOn(id, stage) };
    const finds: { id: EncounterId; at: number }[] = [];
    let time = -2;
    const { cast, draw, discover } = createSequence(setting, false, (find) => { finds.push({ id: find, at: time }); });
    const painting = createPainting(surroundings.device, life.current, false, cast, discover);
    painting.resize({ width: stage.width * stage.ratio, height: stage.height * stage.ratio, ratio: stage.ratio }, { resting: 1, moving: 1 });
    const seen = { ...painting, draw: (...[from, moment]: Parameters<typeof painting.draw>) => painting.draw(from, { ...moment, passing: passes(time) }) };
    for (let frame = 0; time < until && !finds.some((find) => find.id === id && time > find.at + 3); frame++) {
      time = frame * STEP - 2;
      draw(seen, time, STEP, frame * STEP * 1000);
      // What was asked for comes between two frames.
      if (frame < 30 || frame % 15 === 0) await new Promise((done) => { setImmediate(done); });
    }
    return finds;
  }
  const found = (finds: Awaited<ReturnType<typeof play>>) => finds.map(({ id }) => id);

  it.each(TARGET_IDS)('of %s is told once', async (id) => {
    expect(found(await play(id, DESKTOP))).toEqual([id]);
  });

  /** When all that a scene without a course has to show is over, in seconds of its script. */
  const OVER = {
    ghosts: 8.8, dunes: 4.1, practice: 27.1, woodcutter: 18.8, caravan: 6.4, isle: 6.5, peaches: 22.2, market: 7.6, wedding: 6.6, peak: 6, cranes: 9.9, fishing: 4.5, skiff: 20, tails: 6.9, ferry: 24.8, footprints: 17.2,
  } satisfies Record<Exclude<EncounterId, TargetId>, number>;
  it.each(Object.entries(OVER) as [EncounterId, number][])('of %s is told once, and not before %s seconds', async (id, over) => {
    const finds = await play(id, DESKTOP);
    expect(found(finds)).toEqual([id]);
    expect(finds[0].at).toBeGreaterThan(over);
  });

  // To see how it ends they have to stay for all of it.
  const leaving = (over: number) => (seconds: number) => seconds > over - .3 && seconds < over + 20;
  it.each(Object.entries(OVER) as [EncounterId, number][])('of %s is not made by who leaves just before %s seconds and comes back later', async (id, over) => {
    expect(found(await play(id, DESKTOP, { passes: leaving(over), until: over + 21 }))).toEqual([]);
  });

  // The script does that only once.
  it.each(['dunes', 'caravan', 'wedding', 'peak', 'cranes', 'skiff', 'tails', 'ferry', 'market'] as const)('of %s needs the hand again after that, however long the reader waits', async (id) => {
    expect(found(await play(id, DESKTOP, { passes: leaving(OVER[id]), until: OVER[id] + 60 }))).toEqual([]);
  });

  it('of dunes is not made while the picture of the stars is missing', async () => {
    const stars = tileAt(changedBy([]), FINEST_LEVEL, -1520.95, -183.3)?.url;
    expect(stars).toBeDefined();
    expect(found(await play('dunes', DESKTOP, { stalls: (url) => url === stars, until: 20 }))).toEqual([]);
  });

  // These need no hand to begin.
  it.each(['ghosts', 'practice', 'woodcutter', 'isle', 'peaches', 'footprints'] as const)('of %s is not made while the map is only passed by', async (id) => {
    expect(found(await play(id, DESKTOP, { passes: () => true }))).toEqual([]);
  });

  // The reader follows the footprints out of that view. A tall screen can show two scenes at once.
  it.each(ENCOUNTER_IDS.filter((id) => !isTarget(id) && id !== 'footprints'))('of %s can be made where the chart sends the reader, even on a phone', async (id) => {
    expect(found(await play(id, PHONE, { view: sightOn(id, PHONE) }))).toContain(id);
  });

  it.each(TARGET_IDS)('of %s is near enough to be touched where the chart sends the reader', (id) => {
    const { bounds: [west, , east], meantFrom = MEANT_FROM }: Target = TARGETS[id];
    for (const stage of [DESKTOP, PHONE]) expect((east - west) * sightOn(id, stage).scale).toBeGreaterThanOrEqual(meantFrom);
  });
});
