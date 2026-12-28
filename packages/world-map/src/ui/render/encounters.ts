import type { Point } from '@daoyuan/world-map/atlas';
import type { Picture } from '../art/index';
import { createCaravan } from './caravan';
import { createCranes } from './cranes';
import type { Cutouts, Laid } from './cutouts';
import type { Device } from './device';
import { createSandbank } from './dunes';
import type { Drag, Encounter, Hand } from './encounter';
import { createFallingIsle } from './falling-isle';
import { createFerry } from './ferry';
import { createFishing } from './fishing';
import type { Frame } from './look';
import { createMarket } from './market';
import type { Palette } from './painter';
import { createPeaches } from './peaches';
import { createMountain } from './peak';
import { createPractice } from './practice';
import type { Draw } from './recorder';
import { createSkiff } from './skiff';
import { createTails } from './tails';
import { createWedding } from './wedding';
import { createWoodcutter } from './woodcutter';

/** All encounters in the order in which they are painted. */
const encountersOn = (device: Device, { quad, surroundings, show }: Pick<Palette, 'quad' | 'surroundings' | 'show'>, cutouts: Cutouts) => ({
  dunes: createSandbank(device, quad, surroundings, show), practice: createPractice(device, surroundings), woodcutter: createWoodcutter(device, surroundings),
  caravan: createCaravan(device, surroundings), isle: createFallingIsle(device, quad, surroundings), peaches: createPeaches(device, quad, surroundings),
  market: createMarket(device, show), wedding: createWedding(device, show), peak: createMountain(cutouts, show), cranes: createCranes(device, surroundings),
  fishing: createFishing(device, surroundings), skiff: createSkiff(device, surroundings), tails: createTails(device, surroundings), ferry: createFerry(device, quad, surroundings),
} satisfies Readonly<Record<string, Encounter>>);
export type EncounterId = keyof ReturnType<typeof encountersOn>;
/** What lies under a hand. */
export type Figure = Readonly<{ id: EncounterId }> & ReturnType<NonNullable<Encounter['under']>>;

/** The encounters on a painting. On a map that keeps `still` only the lamps of the market show. */
export function createEncounters(device: Device, palette: Parameters<typeof encountersOn>[1], cutouts: Cutouts, still: boolean) {
  const all: Readonly<Partial<Record<EncounterId, Encounter>>> = still ? { market: createMarket(device, palette.show, true) } : encountersOn(device, palette, cutouts);
  const there = Object.values(all);
  const named = Object.entries(all) as readonly (readonly [EncounterId, Encounter])[];
  return {
    needs: (frame: Frame): readonly Picture[] => there.flatMap((each) => each.needs?.(frame) ?? []),
    lay: (frame: Frame): readonly Laid[] => there.flatMap((each) => each.lay?.(frame) ?? []),
    paint(draw: Draw, frame: Frame, laid: readonly Laid[]) { for (const each of there) each.paint?.(draw, frame, laid); },
    under(spot: Point, room: number): Figure | undefined {
      for (const [id, each] of named) {
        const figure = each.under?.(spot, room);
        if (figure) return { id, ...figure };
      }
    },
    approach: (spot: Point, clock: number) => there.some((each) => each.approach?.(spot, clock)),
    brush(hand: Hand) { for (const each of there) each.brush?.(hand); },
    lift() { for (const each of there) each.lift?.(); },
    drag(drag: Drag) { for (const each of there) each.drag?.(drag); },
  };
}
