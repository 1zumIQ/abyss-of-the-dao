import type { Point } from '@daoyuan/world-map/atlas';
import type { Legend } from '../art/legend';
import { besideRift, LINK } from '../art/link';
import { along, clamp, smooth, type Keys } from '../math';
import type { Course } from './course';
import type { Press } from './interaction';
import { LOGIN_TIME } from './login';
import { stayAfter, type Stay } from './stay';

/** Seconds from the press. */
const STANDS = 1.9;
const WEAVES = STANDS + LOGIN_TIME.ends;
export const LINK_TIME = {
  /** The camera is on its way into the rift by then, whatever the reader saw before. */
  nears: .62,
  /** The lips of the wall have left the picture. From here on nobody sees where the camera goes, and what lies behind the rift has the whole screen. */
  bare: .88,
  /** The reader has come through all of it and stands before the title, with which [the login](./login.ts) begins. */
  stands: STANDS,
  /** That has left a level line of light on white silk. From there the weft goes in, sea and sky first. The land takes its colours, and at the last the names come up. */
  weaves: WEAVES, colours: WEAVES + .4, woven: WEAVES + .7, names: WEAVES + .82,
  end: WEAVES + 1.2,
} as const;

/** How far before the wall of heaven the reader sets out, how far behind it the white begins, and after what share of the way they slow down. All in 亿里, of which as many fit across the shorter side as they are away. */
const [BEFORE, BEHIND, SLOWS] = [300, 470, .6] as const;
/** How far the reader still has to the wall, and below 0 how far they have come behind it. They gather speed up to it, fly through and come to rest where the title stands. */
export function aheadAt(since: number): number {
  const gone = clamp(since / LINK_TIME.stands);
  return BEFORE - (BEFORE + BEHIND) * (gone < SLOWS ? gone ** 2 / SLOWS : 1 - (1 - gone) ** 2 / (1 - SLOWS));
}
/** How wide the rift opens to each side of its middle, in 亿里: it springs apart under the hand and is torn open as the reader comes. */
const OPENS: Keys = [[0, .42], [.16, 4.6], [.48, 13], [LINK_TIME.bare, 54], [LINK_TIME.stands, 78]];
export const opensAt = (since: number) => along(OPENS, since);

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
      // Into the rift. It is torn open wherever the reader stands, and its wall is drawn as fine as it is seen.
      shot: {
        view(since: number) {
          const [[east, north], half] = [LINK.rift, aheadAt(Math.min(since, LINK_TIME.bare)) / 2];
          return { bounds: [east - half, north - half, east + half, north + half] };
        },
        times: [0, LINK_TIME.nears, LINK_TIME.weaves, LINK_TIME.end], always: true, paint: LINK.drawn,
      },
      // The land darkens around the rift, so names and marks step aside. They come up once the land has taken its ink.
      dusk: (since: number) => (since < LINK_TIME.names ? .6 * smooth(since / .3) : 0),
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

/** How much of the level line of light there is. The login leaves it on the silk, and it burns between sky and sea until both have come. */
export const lineAt = (since: number) => smooth(part(since, LINK_TIME.weaves - .3, LINK_TIME.weaves)) * (1 - smooth(part(since, LINK_TIME.weaves + .16, LINK_TIME.weaves + .5)));
/** How far the colours have soaked into the land. Most of it takes them in the middle of that stretch, so there they go more slowly. */
const SOAKS: Keys = [[LINK_TIME.colours, -.05], [LINK_TIME.colours + .18, .32], [LINK_TIME.end - .1, .9], [LINK_TIME.end, 1.24]];
/** The world as it is woven: how far the weft has gone in, how far the land has taken its colours, and how fresh the threads still are. */
export function weavingAt(since: number) {
  const gone = (since - LINK_TIME.weaves) / (LINK_TIME.woven - LINK_TIME.weaves);
  return { weft: smooth(gone) * .4 + gone * .6, ink: along(SOAKS, since), lit: 1 - smooth(part(since, LINK_TIME.woven - .12, LINK_TIME.woven + .24)) };
}
