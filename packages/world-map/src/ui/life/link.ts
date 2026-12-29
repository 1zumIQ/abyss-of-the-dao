import type { Point } from '@daoyuan/world-map/atlas';
import type { Legend } from '../art/legend';
import { besideRift, LINK } from '../art/link';
import { along, clamp, smooth, type Keys } from '../math';
import type { Course } from './course';
import type { Press } from './interaction';
import { stayAfter, type Stay } from './stay';

/** Seconds from the press. */
export const LINK_TIME = {
  /** The light has washed the last of the painting off the silk. From here on nobody sees where the camera goes, and what the reader logs in with has the whole screen. */
  bare: .6,
  /** That has left a level line of light on white silk. From there the weft goes in, sea and sky first. The land takes its colours, and at the last the names come up. */
  weaves: 5.8, colours: 6.2, woven: 6.5, names: 6.62,
  end: 7,
} as const;

/** How the reader is shown the way out: from the seal on the page, in CSS pixels from the north-west corner of the stage, and when. */
type Beckoning = Readonly<{ from: Point; since: number }>;
/** How long a spark flies from there towards the rift, in seconds. */
export const BECKONS = 1.5;

/** The login of one open map. It owns the reader's stay, which begins as it was where the map goes on from another. */
export function createLogin(begun: Stay = 'free') {
  let stay = begun;
  let legend: Legend | undefined;
  let beckoning: Beckoning | undefined;
  return {
    course: {
      lasts: () => LINK_TIME.end, covers: LINK_TIME.bare,
      // Names and marks go under with the painting, and come up once the land has taken its ink.
      dusk: (since: number) => Number(since >= LINK_TIME.bare && since < LINK_TIME.names),
      end(_: number, completed: boolean) { stay = stayAfter(stay, completed ? 'arrived' : 'failed'); },
    } as const satisfies Course,
    /** Even the hairline takes a tap. While it is the only way out, the wall around it does as well. */
    part(spot: Point, scale: number, room: number): number {
      if (stay === 'held') return 0;
      const [along, across] = besideRift(spot);
      return LINK.reach * 2 * scale > LINK.meantFrom && Math.abs(along) < LINK.reach + 6 && Math.abs(across) < Math.max(LINK.within, room + 4 / scale) ? 0 : -1;
    },
    press({ since }: Pick<Press, 'since'>): boolean {
      if (since !== undefined) return false;
      stay = stayAfter(stay, 'touched');
      beckoning = undefined;
      return true;
    },
    get stay() { return stay; },
    /** The rift is out of reach for good, so nobody can be held to it. */
    strand() { stay = stayAfter(stay, 'stranded'); },
    get legend() { return legend; },
    /** Takes what the login says in the reader's language. */
    inscribe(next: Legend) {
      legend?.sheet?.close();
      legend = next;
    },
    get beckoning() { return beckoning; },
    beckon(from: Point, now: number) { beckoning = { from, since: now }; },
  };
}
export type Login = ReturnType<typeof createLogin>;

/** What has gone by of a stretch, from 0 to 1. */
const part = (since: number, from: number, to: number) => clamp((since - from) / (to - from));

/**
 * How far the light has come from the rift, and how high and how long it stands in the middle, where it is calm and white from the first frame on. In shares of the shorter side, half of the picture is `wide`
 * and `high` of these. At first its threads end inside the picture.
 */
export function lightAt(since: number, wide: number, high: number) {
  const gone = clamp(since / LINK_TIME.bare);
  const comes = (gone * (2 - gone) + smooth(gone)) / 2;
  // At the last it takes in what the threads have left open along the edges.
  const rest = .6 * smooth((gone - .55) / .4);
  return [.05 + 1.5 * comes + rest, .3 + (1.2 * high - .24) * comes + rest, 1.24 * wide + 1.1 * comes ** 1.5 + rest] as const;
}
/** How much of the level line of light there is. The login leaves it on the silk, and it burns between sky and sea until both have come. */
export const lineAt = (since: number) => smooth(part(since, LINK_TIME.weaves - .3, LINK_TIME.weaves)) * (1 - smooth(part(since, LINK_TIME.weaves + .16, LINK_TIME.weaves + .5)));
/** How far the colours have soaked into the land. Most of it takes them in the middle of that stretch, so there they go more slowly. */
const SOAKS: Keys = [[LINK_TIME.colours, -.05], [LINK_TIME.colours + .18, .32], [LINK_TIME.end - .1, .9], [LINK_TIME.end, 1.24]];
/** The world as it is woven: how far the weft has gone in, how far the land has taken its colours, and how fresh the threads still are. */
export function weavingAt(since: number) {
  const gone = (since - LINK_TIME.weaves) / (LINK_TIME.woven - LINK_TIME.weaves);
  return { weft: smooth(gone) * .4 + gone * .6, soaks: along(SOAKS, since), lit: 1 - smooth(part(since, LINK_TIME.woven - .12, LINK_TIME.woven + .24)) };
}
