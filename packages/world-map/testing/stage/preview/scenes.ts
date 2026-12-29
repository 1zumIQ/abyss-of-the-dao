/// <reference types="vite/client" />
import type { Extent } from '@daoyuan/world-map/atlas';
import { parse } from 'smol-toml';
import * as z from 'zod';
import { BARGAIN } from '../../../src/ui/art/bargain';
import { BOTTLE } from '../../../src/ui/art/bottle';
import { ENCOUNTER_IDS, isTarget, TARGET_IDS, TARGETS, type EncounterId } from '../../../src/ui/art/encounters';
import { middleOf, under } from '../../../src/ui/art/ground';
import { closestAt, tileAt } from '../../../src/ui/art/index';
import { changedBy, changesLand } from '../../../src/ui/art/lands';
import { FINEST_LEVEL, levelOf } from '../../../src/ui/art/scroll';
import { FALL } from '../../../src/ui/life/army';
import { CITY_TIME } from '../../../src/ui/life/city';
import { WAKING } from '../../../src/ui/life/dragon';
import { WATERS } from '../../../src/ui/life/kun';
import { LEDGE } from '../../../src/ui/life/practice';
import { VEIN_TIME } from '../../../src/ui/life/veins';
import { FORD } from '../../../src/ui/life/woodcutter';
import type { View } from '../../../src/ui/render/look';
import views from '../../../tooling/studies/views.toml?raw';
import { createSequence } from '../sequence';
import { SCENES, type Setting } from '../setting';
import { finestRatio } from '../../../src/ui/stage/camera';

const details = ['ghosts', 'footprints'] as const;
const untouched = changedBy([]);
export type SceneId = EncounterId | typeof details[number];
export const groups = {
  wonders: TARGET_IDS,
  encounters: ENCOUNTER_IDS.filter((id) => !isTarget(id)),
  details,
};
export const scenes = [...groups.wonders, ...groups.encounters, ...details];
export const sizes = {
  desktop: { width: 1280, height: 800, ratio: 1 },
  phone: { width: 390, height: 844, ratio: 2 },
  wide: { width: 1920, height: 1080, ratio: 1 },
  retina: { width: 1440, height: 900, ratio: 2 },
};
export type Size = Pick<Setting, 'width' | 'height' | 'ratio'>;

// The art studies own the fixed views and the moments an artist chose to inspect.
const number = z.number();
const studies = z.record(z.string(), z.object({
  frames: z.array(number).min(1),
  at: z.tuple([number, number, number]).optional(),
  near: z.tuple([number, number, number, number]),
  stage: z.literal('map').optional(),
})).parse(parse(views));
const studyFor = (id: SceneId) => studies[id === 'isle' ? 'falling-isle' : id];
const moments: Partial<Record<SceneId, readonly number[]>> = {
  veins: [VEIN_TIME.dark, 5.8, VEIN_TIME.beat, VEIN_TIME.lit, VEIN_TIME.clear],
  city: [CITY_TIME.gate, CITY_TIME.crowd, CITY_TIME.sunset, CITY_TIME.wind, CITY_TIME.buried],
  dragon: [...WAKING.runs, ...WAKING.sinks, WAKING.dims],
  kun: [WATERS['kun-breach'], 3.3, 6, WATERS['kun-dive'], 10.9, 13.2],
  deer: [2, 6.4, 11.4, 15, 19, 24],
  army: [FALL.cracked, FALL.goes, FALL.hidden, FALL.clears, 11, 19.4],
};

// A trigger can be much smaller than the action that follows it.
const paths: Partial<Record<SceneId, Extent>> = {
  bottle: under([BOTTLE.sea, BOTTLE.sill]), bargain: BARGAIN.way,
};

function framing(id: SceneId, { width, height, ratio }: Size): View | undefined {
  const path = paths[id];
  if (path) {
    const [east, north] = middleOf(path);
    const [west, south, right, top] = path;
    return { east, north, scale: Math.min(width / (right - west + 14), height / (top - south + 14), closestAt(untouched, [east, north]) / finestRatio(ratio)) };
  }
  const at = studyFor(id)?.at;
  if (!at) return;
  const [x, y, scale] = at;
  const zoom = Math.min(scale, closestAt(untouched, [x, y])) / finestRatio(ratio);
  // These walks only start when the meeting point is on screen, even in a narrow viewport.
  const start = id === 'practice' ? LEDGE : id === 'woodcutter' ? FORD : undefined;
  const fit = (centre: number, point: number, side: number) => centre + Math.sign(point - centre) * Math.max(0, Math.abs(point - centre) - side * .36 / zoom);
  return { east: start ? fit(x, start[0], width) : x, north: start ? fit(y, start[1], height) : y, scale: zoom };
}

export function sceneAt(id: SceneId, size: Size, webgl: boolean, changed: boolean) {
  const study = studyFor(id);
  const frames = changed && changesLand(id) ? [] : study?.frames ?? moments[id] ?? [];
  const settings = { ...size, webgl, changed: changed && changesLand(id) };
  const wonder = SCENES.find((name) => name === id);
  const view = framing(id, size);
  let stage: Setting;
  if (study?.stage === 'map' && view) stage = { ...settings, wonder: 'map', view };
  else if (wonder && wonder !== 'map') stage = { ...settings, wonder, view };
  else throw new Error(`No stage view for ${id}`);

  const { cast, home } = createSequence(stage, true);
  const course = isTarget(id) ? cast[id].course : undefined;
  const from = Math.min(0, frames[0] ?? 0);
  const lasts = course?.lasts(settings.changed ? 'changed' : 'untouched') ?? 0;
  // One that waits for the reader has no end until they have done their part.
  const to = Math.max(frames.at(-1) ?? 0, Number.isFinite(lasts) ? lasts : 0);
  return { id, stage, home, from, to, markers: frames.filter((at) => at > from && at < to) };
}
export type Scene = ReturnType<typeof sceneAt>;

/** Crop the tile at the target, with enough of the surrounding landscape to recognise the location. */
export function thumbnail(id: SceneId) {
  const study = studyFor(id);
  const bounds = isTarget(id) ? TARGETS[id].bounds : undefined;
  const [x, y] = bounds ? middleOf(bounds) : study.at ?? study.near;
  const scale = bounds ? 260 / (bounds[2] - bounds[0]) : study.near[2];
  for (let level = Math.min(FINEST_LEVEL, Math.ceil(levelOf(scale))); level >= 0; level--) {
    const tile = tileAt(untouched, level, x, y);
    if (tile) return {
      url: tile.url,
      position: `${100 * (x - tile.west) / tile.units}% ${100 * (tile.north - y) / tile.units}%`,
    };
  }
}
