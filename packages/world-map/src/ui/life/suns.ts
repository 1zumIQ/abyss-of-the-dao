import type { Extent, Point } from '@daoyuan/world-map/atlas';
import type { Run } from '../art/runs';
import { holds } from '../art/ground';
import { AVATAR, LEFT, MIDDLE, RIGHT, SUNS, SUNS_SHEET, THREE_SUNS, type Sun } from '../art/suns';
import { mix, smooth, TURN } from '../math';
import { BEATS, of, strip, through } from './exposure';
import type { Course } from './course';
import type { Press } from './interaction';

const { foot: FOOT, height: HEIGHT, brakes: BRAKES, aside: ASIDE } = SUNS;
const runs = SUNS_SHEET.runs;
export const SUNS_IN_ORDER = [MIDDLE, LEFT, RIGHT] as const;

// ---- What he does, in drawings

type Shown = ReturnType<typeof of>[number];
/** Added to a drawing that is shown in a mirror. */
export const MIRRORED = 1000;
const flipped = (shown: readonly Shown[]) => shown.map(([drawing, beats]): Shown => [(drawing + MIRRORED) % (2 * MIRRORED), beats]);
const whole = (run: Run, beats = 2) => through(run, 0, run.count - 1, beats);

/** Which sun he faces, and whether his drawings are shown in a mirror. Before the middle sun they are if he came from the left. */
type Stand = Readonly<{ sun: Sun; mirror: boolean }>;
const FIRST: Stand = { sun: MIDDLE, mirror: false };
const eastOf = (sun: Sun) => sun === MIDDLE ? 0 : sun === LEFT ? -ASIDE : ASIDE;

/** Beats for which each drawing of the cloak is seen while he stands. */
const FLAPS = 3;
/** The cloak in the wind for as long as he stands there with both arms up. */
const flapping = ({ sun, mirror }: Stand, beat: number) => {
  const { from, count } = sun === MIDDLE ? runs.praise : runs.praiseAside;
  return from + Math.floor(beat / FLAPS) % count + (mirror ? MIRRORED : 0);
};
/** A gust. It brings the cloak round to where every movement begins in about half a second, wherever it was. */
function gust(stand: Stand, beat: number): Shown[] {
  const { count } = runs.praise;
  const from = Math.floor(beat / FLAPS) % count;
  const left = count - from < 4 ? 2 * count - from : count - from;
  return Array.from({ length: left }, (_, step): Shown => [
    flapping(stand, (from + step) * FLAPS), Math.max(1, Math.floor((step + 1) * count / left) - Math.floor(step * count / left)),
  ]);
}

/** Drawings, the beats at which each of them comes, and where he is on the saddle in the meantime: beats, and map units to the east of the spot before the middle sun. */
type Film = Readonly<{ beats: number; at(beat: number): number; cuts: readonly number[]; path: readonly Point[] }>;
type Part = readonly Shown[] | Readonly<{ drawings: readonly Shown[]; far: number }>;
function film(from: number, ...parts: readonly Part[]): Film {
  let [beats, east] = [0, from];
  const path: Point[] = [[0, from]];
  const all = parts.map((part) => {
    const { drawings, far } = 'far' in part ? part : { drawings: part, far: 0 };
    const long = drawings.reduce((sum, [, each]) => sum + each, 0);
    path.push([beats, east], [beats += long, east += far]);
    return drawings;
  });
  let comes = 0;
  return { ...strip(...all), cuts: all.flat().map(([, each]) => (comes += each) - each), path };
}
/** He only gets on with each new drawing, or the foot on which he stands would slide. */
const eastAt = ({ path, cuts }: Film, at: number) => {
  const beat = cuts.filter((cut) => cut <= at).at(-1) ?? 0;
  const next = path.findIndex(([at]) => at > beat);
  if (next <= 0) return path[next === 0 ? 0 : path.length - 1][1];
  const [[from, here], [to, there]] = [path[next - 1], path[next]];
  return mix(here, there, (beat - from) / (to - from));
};
const beatsOf = (parts: readonly Part[]) => film(0, ...parts).beats;

/** Beats of the raising of both arms after which the pose stands and only the cloak has yet to settle. */
const STANDS = 24;
const raising = (run: Run) => of(run, [0, 2], [1, 2], [2, 2], [3, 5], [4, 2], [5, 2], [6, 2], [7, 2], [8, 2], [9, 3], [10, 3], [11, 3], [12, 3], [13, 3], [14, 3]);
/** One step, a look back at the sun that he leaves, for which one of his arms goes up by itself, and only then on. */
const glancing = of(runs.glance, [0, 2], [1, 2], [2, 2], [3, 3], [4, 5], [5, 6], [6, 2], [7, 2], [8, 2]);

/** Drops both arms and trots to where he can face another sun, which he may have to do with a heavy heart. A sun that he faces already he gets ready for on the spot. */
function going(from: Stand, to: Sun, glances: boolean): Readonly<{ parts: readonly Part[]; mirror: boolean }> {
  const drops = whole(from.sun === MIDDLE ? runs.drop : runs.dropAside);
  const own = from.mirror ? flipped(drops) : drops;
  if (from.sun === to) {
    if (to === MIDDLE) return { parts: [own, from.mirror ? flipped(whole(runs.mark)) : whole(runs.mark)], mirror: from.mirror };
    return { parts: [own], mirror: from.mirror };
  }
  const far = eastOf(to) - eastOf(from.sun);
  const mirror = far > 0;
  const facing = (shown: readonly Shown[]) => mirror ? flipped(shown) : shown;
  // The turn from one side to the other was drawn from the left to the right.
  const turns = from.sun === MIDDLE ? facing(whole(runs.turn)) : from.mirror ? flipped(whole(runs.about)) : whole(runs.about);
  const rounds = Math.abs(far) > ASIDE ? 2 : 1;
  const brakes = Math.sign(far) * BRAKES * HEIGHT;
  return {
    parts: [
      own, turns, ...(glances ? [facing(glancing)] : []),
      { drawings: facing(through(runs.trot, 0, 8 * rounds - 1)), far: far - brakes },
      { drawings: facing(of(to === MIDDLE ? runs.halt : runs.haltAside, [0, 2], [1, 2], [2, 2], [3, 3])), far: brakes },
    ],
    mirror,
  };
}

// ---- What counts

/** A touch of a sun: which one, in seconds since the first touch, and where on its rim, in turns from the east against the clock. */
type Touch = Readonly<{ sun: Sun; at: number; turn: number }>;
/** A stretch of the performance. `stands` is when both arms are up, `free` when he may go on to another sun, and `settled` when the light of this one has done all that it does. */
type Act = Readonly<{
  kind: 'wakes' | 'praise' | 'again' | 'avatar'; begins: number; from: Stand; to: Stand; film: Film; stands: number; free: number; settled: number;
  /** When the suns wink at him, and when he sits lost in thought. */
  winks?: readonly Readonly<{ sun: Sun; at: number }>[]; muses?: number;
}>;
export type Story = Readonly<{
  touches: readonly Touch[]; acts: readonly Act[];
  /** Those that have been praised, in the order in which they were asked for. The pose in which he is found does not count. */
  praised: readonly Sun[];
}>;

/** Seconds after the arms are up in which the light answers, the least that he stays like that, and how long the light goes on for. */
const [ANSWERS, STAYS, LINGERS] = [.02, .7, 2.3];

/** The mist parts around him and the stone breaks off. Until then not even his cloak moves. */
function waking(begins: number): Act {
  const ends = begins + WAKES.free;
  return { kind: 'wakes', begins, from: FIRST, to: FIRST, film: film(0, of(runs.praise, [0, Math.round(WAKES.free * BEATS)])), stands: begins, free: ends, settled: ends };
}

function praising(begins: number, from: Stand, to: Sun, glances: boolean, beat: number): Act {
  const { parts, mirror } = going(from, to, glances);
  const before = [gust(from, beat), ...parts];
  const raised = raising(to === MIDDLE ? runs.raise : runs.raiseAside);
  const stands = begins + (beatsOf(before) + STANDS) / BEATS;
  return {
    kind: 'praise', begins, from, to: { sun: to, mirror }, film: film(eastOf(from.sun), ...before, mirror ? flipped(raised) : raised),
    stands, free: stands + STAYS, settled: stands + LINGERS,
  };
}

/** Once more for the sun that he praises already: up on his toes, with all that he has. */
function stretching(begins: number, from: Stand, beat: number): Act {
  const shown = of(from.sun === MIDDLE ? runs.stretch : runs.stretchAside, [0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [7, 3], [8, 3], [9, 3], [10, 3]);
  const parts = [gust(from, beat), from.mirror ? flipped(shown) : shown];
  const ends = begins + beatsOf(parts) / BEATS;
  return { kind: 'again', begins, from, to: from, film: film(eastOf(from.sun), ...parts), stands: ends - .5, free: ends, settled: ends };
}

/**
 * All three have had their turn, and each of them wants him back. He goes towards the one, then the other, and stops half-way with his arms half up. There are
 * two hands and three suns, so he sits down. What comes then follows `AVATAR_TIME`, and in the end he stands there as he was found.
 */
function pondering(begins: number, from: Stand, beat: number): Act {
  const first = from.sun === MIDDLE ? LEFT : from.sun === LEFT ? RIGHT : LEFT;
  const second = first === LEFT ? RIGHT : LEFT;
  const towards = (shown: readonly Shown[]) => first === RIGHT ? flipped(shown) : shown;
  const other = (shown: readonly Shown[]) => flipped(towards(shown));
  // He gets no farther than the middle of the saddle.
  const { parts } = going(from, MIDDLE, false);
  const there = from.sun === MIDDLE ? [parts[0], towards(of(runs.turn, [0, 2], [1, 2]))] : [...parts.slice(0, -1), {
    drawings: towards(of(runs.haltAside, [0, 2], [1, 2], [2, 2], [3, 3])), far: -Math.sign(eastOf(from.sun)) * BRAKES * HEIGHT,
  }];
  const half = (beats: number) => of(runs.raiseAside, [0, 2], [1, 2], [2, 2], [3, 3], [4, 2], [5, beats]);
  const looks = (way: typeof towards, long: number) => way([...of(runs.look, [0, 2], [1, 2], [2, long]), ...of(runs.look, [1, 2], [0, 2])]);
  const scenes: readonly (readonly Part[])[] = [
    [gust(from, beat), ...there],
    [towards(half(13))],
    [towards(of(runs.sway, [0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [5, 14]))],
    [towards(of(runs.stop, [0, 2], [1, 2], [2, 2], [3, 16]))],
    [towards(of(runs.palms, [0, 2], [1, 2], [2, 2], [3, 6])), looks(towards, 14), looks(other, 13), towards(of(runs.palms, [3, 5]))],
    [of(runs.slump, [0, 2], [1, 3], [2, 8]), of(runs.sit, ...Array.from({ length: 9 }, (_, step): Shown => [step, 2]), [9, 3], [10, 4], [11, 5])],
    [whole(runs.sulk, 4)],
  ];
  const at = scenes.map((_, index) => begins + beatsOf(scenes.slice(0, index).flat()) / BEATS);
  const muses = at[6] + beatsOf(scenes[6]) / BEATS;
  const { rises, ends } = AVATAR_TIME;
  // His cloak unfurls over his arms.
  const unfurls = Array.from({ length: runs.muse.count }, (_, step) => [...of(runs.muse, [step, 2]), ...(step < runs.unfurl.count ? of(runs.unfurl, [step, 2]) : [])]).flat();
  // Its rounds go on until he gets up. What is left over makes the last drawings a beat longer.
  const lost = whole(runs.gaze, 4);
  const left = Math.round(rises * BEATS) - beatsOf([unfurls]);
  const rounds = Math.floor(left / beatsOf([lost]));
  const gazing = Array.from({ length: rounds }, () => lost).flat().map(([drawing, beats], at): Shown => [drawing, beats + Number(rounds * lost.length - at <= left - rounds * beatsOf([lost]))]);
  const up = [of(runs.rise, [0, 2], [1, 2], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3], [7, 2], [8, 2], [9, 3], [10, 7]), raising(runs.raise)];
  // His cloak flaps for one more round. In the drawing with which that begins he turns to stone.
  const last = [whole(runs.praise, FLAPS), of(runs.praise, [0, 3 * BEATS])];
  return {
    kind: 'avatar', begins, from, to: FIRST, film: film(eastOf(from.sun), ...scenes.flat(), unfurls, gazing, ...up, ...last),
    winks: [{ sun: first, at: begins + .1 }, { sun: second, at: at[1] + .1 }, { sun: first, at: at[2] + .5 }, { sun: second, at: at[3] + .35 }],
    muses, stands: muses + ends, free: Infinity, settled: muses + ends,
  };
}

/**
 * Seconds since he sits lost in thought: when night begins to fall, still before that, when the light goes from his cloak into the cracks of the rock, when melt begins to climb and has become a body with three heads, when the first pair of
 * arms goes up, when the others do and when all of them stand, when the suns flare and when they shine full, when the light sinks back into his cloak, when the stone that is
 * left breaks, when the last of the light is with him, when he gets up, when the dust has settled, when he turns to stone, when the mist comes back, and the end.
 */
export const AVATAR_TIME = {
  dusk: -2.3, cracks: -.7, climbs: .9, body: 3.1, first: 3.3, others: 4.6, all: 6.7, flares: 6.9, full: 8.1, sinks: 10.3, breaks: 11.3, gone: 14, rises: 14.5, settles: 17.2, stone: 17.6, closes: 18.4, ends: 21.6,
} as const;
/** How high the sun on his back is, in heights of him, while he sits and while he stands. */
export const EMBLEM = { sits: .115, stands: .5 } as const;
/** Beats for which each drawing of the golden figure is seen in which its first pair of arms goes up. The others set out slowly and come to rest slowly, and after the last drawing the whole figure stands. */
export const HEAVES = 2;
/** Seconds after the first touch: when the mist begins to part, when the stone cracks, when it has fallen off him, and when he lets his arms fall. */
const WAKES = { parts: .15, cracks: .55, bare: 1.35, free: 1.5 } as const;

/** What of the scene lies at a spot: a sun, with where that was touched behind the point, the pilgrim himself, or nothing. As long as he stands in the mist only what can be seen of him counts. */
export const HIMSELF = 3;
export function pointedAt([east, north]: Point, scale: number, room = 0, standing = 0, hidden = true): number {
  const sun = THREE_SUNS.findIndex(([x, y, radius]) => Math.hypot(east - x, north - y) < radius * 1.05 + room);
  if (sun >= 0) return sun + ((Math.atan2(north - THREE_SUNS[sun][1], east - THREE_SUNS[sun][0]) / TURN + 1) % 1) * .999;
  const [middle, half] = hidden ? [1.02 * HEIGHT, .33] : [.55 * HEIGHT, .72];
  const [across, up] = [(east - FOOT[0] - standing) / (.45 * HEIGHT + room), (north - FOOT[1] - middle) / (half * HEIGHT + room)];
  return HEIGHT * scale > 6 && across ** 2 + up ** 2 < 1 ? HIMSELF : -1;
}

/** How much of the scene shows with so many CSS pixels to a map unit. Farther out the land is as it was painted. */
export const shownAt = (scale: number) => smooth((scale - .08) / .1);
/** He only begins something new while the reader can see it. On a phone the suns are too far apart for that. */
const inSight = (ground: Extent, scale: number) => shownAt(scale) > .5 && holds(ground, [FOOT[0], FOOT[1] + HEIGHT / 2]);

/** One visit to the three suns. Its time goes on from the first touch until all of it is over, however long the reader takes and wherever they look. */
export function createPilgrimage() {
  let story: Story | undefined;
  /** What he has been asked for and not begun: a sun, once more the one that he faces, or what follows on the third. */
  let wanted: readonly Readonly<{ kind: Act['kind']; sun: Sun; at: number; glances: boolean }>[] = [];
  /** Since when he has been in sight. */
  let seenFrom: number | undefined = 0;
  const standing = (): Stand => story?.acts.at(-1)?.to ?? FIRST;
  function goOn(since: number) {
    while (story && wanted.length && seenFrom !== undefined) {
      const [{ kind, sun, at, glances }, ...others] = wanted;
      const last = story.acts.at(-1);
      const begins = Math.max(at, seenFrom, (kind === 'avatar' ? last?.settled : last?.free) ?? 0);
      if (begins > since) return;
      const from = standing();
      // Whoever is asked again while the cloak still settles lets that go.
      const beat = last ? Math.max(0, (begins - last.begins) * BEATS - last.film.beats) : 0;
      const act = kind === 'wakes' ? waking(begins) : kind === 'avatar' ? pondering(begins, from, beat) : kind === 'again' ? stretching(begins, from, beat) : praising(begins, from, sun, glances, beat);
      [story, wanted] = [{ ...story, acts: [...story.acts, act] }, others];
    }
  }
  const course = {
    lasts: () => { const last = story?.acts.at(-1); return last?.kind === 'avatar' ? last.settled : Infinity; },
    visible(ground: Extent, scale: number) {
      // Nothing ends because the reader looks elsewhere.
      if (!inSight(ground, scale)) seenFrom = undefined;
      else seenFrom ??= now;
      return true;
    },
    update(since: number) {
      now = since;
      goOn(since);
    },
    end() { [story, wanted, seenFrom, now] = [undefined, [], 0, 0]; },
  } satisfies Course;
  let now = 0;
  return {
    course, taps: true,
    story: () => story,
    part(spot: Point, scale: number, room: number, since?: number) {
      return pointedAt(spot, scale, room, story && since !== undefined ? pilgrimAt(story, since).east : 0, !story);
    },
    press({ part, since = 0 }: Pick<Press, 'part' | 'since'>) {
      if (!story) {
        story = { touches: [], acts: [], praised: [] };
        wanted = [{ kind: 'wakes', sun: MIDDLE, at: since, glances: false }];
      }
      const done = story.praised.length === THREE_SUNS.length;
      const ahead = wanted.at(-1)?.sun ?? standing().sun;
      if (part >= HIMSELF) {
        if (!done && wanted.at(-1)?.kind !== 'again') wanted = [...wanted, { kind: 'again', sun: ahead, at: since, glances: false }];
        return true;
      }
      const sun = SUNS_IN_ORDER[Math.floor(part)];
      story = { ...story, touches: [...story.touches, { sun, at: since, turn: part % 1 }] };
      if (done) return true;
      const again = story.praised.includes(sun);
      if (sun === ahead && again) {
        // Two quick taps are one wish.
        if (wanted.at(-1)?.kind !== 'again') wanted = [...wanted, { kind: 'again', sun, at: since, glances: false }];
        return true;
      }
      wanted = [...wanted, { kind: 'praise', sun, at: since, glances: story.praised.length > 0 }];
      if (!again) story = { ...story, praised: [...story.praised, sun] };
      if (story.praised.length === THREE_SUNS.length) wanted = [...wanted, { kind: 'avatar', sun: MIDDLE, at: since, glances: false }];
      return true;
    },
  };
}

// ---- What is seen

/** What he is about at a moment. */
function actAt(story: Story | undefined, since: number): Act | undefined {
  const next = story?.acts.findIndex(({ begins }) => begins > since) ?? -1;
  return story?.acts.at(next < 0 ? -1 : next - 1);
}

/** The drawing of him at a moment, and how far to the east of the middle spot he is. */
export function pilgrimAt(story: Story | undefined, since: number): Readonly<{ drawing: number; east: number }> {
  const act = actAt(story, since);
  if (!act) return { drawing: runs.praise.from, east: 0 };
  const beat = (since - act.begins) * BEATS;
  return beat < act.film.beats ? { drawing: act.film.at(beat), east: eastAt(act.film, beat) } : { drawing: flapping(act.to, beat - act.film.beats), east: eastOf(act.to.sun) };
}

/** Runs that a sun beside the middle one sees from in front, with the one that shows the same as seen from there. */
const FRONTS = [
  [runs.praiseAside, runs.praise], [runs.raiseAside, runs.raise], [runs.dropAside, runs.drop], [runs.stretchAside, runs.stretch],
  [runs.haltAside, runs.mark], [runs.halt, runs.mark], [runs.trot, runs.mark], [runs.turn, runs.mark], [runs.about, runs.mark], [runs.glance, runs.mark],
] as const;
/** The drawing whose outline a sun throws on the rock behind him. One that he faces sees both of his arms in full, however we see them, and one towards which he trots only his knees. */
function castBy(sun: Sun, drawing: number): number {
  if (sun === MIDDLE) return drawing;
  const own = drawing % MIRRORED;
  const [aside, front] = FRONTS.find(([{ from, count }]) => own >= from && own < from + count) ?? [];
  return aside && front ? drawing - own + front.from + (own - aside.from) % front.count : drawing;
}

/** From 0 to 1 between two moments. */
const between = (since: number, from: number, to: number) => smooth((since - from) / (to - from));
/** The disc over a sun slips aside and back again, much too slowly for a flash. */
const winked = (age: number) => between(age, 0, .5) * (1 - between(age, .8, 1.7));
/** So many radii it slips aside. */
const PEEKS = .55;
/** How a sun swells up under a finger. Several touches one after the other are one long swell. */
const swells = (age: number) => age < 0 ? 0 : between(age, 0, .3) * Math.exp(-1.5 * Math.max(0, age - .3));

/**
 * One sun: how far from its middle the disc lies that covers it, in radii, or nothing while none does, how brightly its rim burns, how far its rays reach and since when,
 * how it flares with the others, and how far the light has got that it sends to him, from 0 to 1, and how much of that there is.
 */
type SunLight = Readonly<{ disc?: Point; lit: number; rays: number; answered: number; flare: number; sent: readonly [far: number, amount: number] }>;
/** Seconds in which the disc covers a sun, and how many radii it comes from and goes to. */
const [COVERS, AWAY] = [1.05, 2.02];
/** It slows down before the sun is quite covered, so that the last beads can be seen. */
const covering = (age: number) => { const share = Math.min(1, Math.max(0, age / COVERS)); return 1 - (1 - share) ** 2 * (1 + 2 * share) ** .8; };
/** The way from each sun to the pilgrim. A sun that winks lets its light out on that side. */
const TOWARDS_HIM = THREE_SUNS.map(([x, y]): Point => { const far = Math.hypot(FOOT[0] - x, FOOT[1] - y); return [(FOOT[0] - x) / far, (FOOT[1] - y) / far]; });

/**
 * A sun that is touched or winks sends a band of light to him over the land, so the eye goes with it to the one it is for. These are the seconds in which it comes, gets to
 * him, begins to fade and is gone. As long as that sun waits for him some of it stays with him.
 */
const SENDS = [.2, 1.15, 1.35, 2.5] as const;
const WAITS = .36;
const sentAt = (age: number, amount: number) => [between(age, SENDS[0], SENDS[1]), amount * between(age, SENDS[0], SENDS[0] + .3) * (1 - between(age, SENDS[2], SENDS[3]))] as const;

/** For how many seconds the mist has been parting, and coming back, and how much of him is stone. */
type Stage = Readonly<{ parts: number; closes: number; stone: number }>;
function stageAt(story: Story | undefined, since: number): Stage {
  const [wakes] = story?.acts ?? [];
  if (!wakes) return { parts: 0, closes: 0, stone: 1 };
  const act = actAt(story, since);
  const [woken, avatar] = [since - wakes.begins, act?.muses === undefined ? 0 : since - act.muses];
  return {
    parts: Math.max(0, woken - WAKES.parts), closes: Math.max(0, avatar - AVATAR_TIME.closes),
    stone: Math.max(1 - between(woken, WAKES.cracks, WAKES.bare), between(avatar, AVATAR_TIME.stone, AVATAR_TIME.stone + 1.1)),
  };
}

export const NEVER = -99;
/** All that is seen of the scene at a moment. */
export type SunsScene = Stage & Readonly<{
  drawing: number; east: number;
  suns: readonly SunLight[];
  /** How brightly each sun shines on the saddle, and which drawing it throws there as a shadow. */
  lights: readonly Readonly<{ shines: number; cast: number }>[];
  /** How much of his gold he has back, how much of the light is in his cloak and how high the sun on that is from which it spreads and how that shines itself, and how dark it is. */
  gilt: number; glow: number; heart: Point; dusk: number;
  /** Whether he keeps still: with both arms up, or as he sits there before anything begins behind him. */
  still: boolean;
  /** How far up the golden figure the melt has got, from 0 to 1, and how brightly that shines on the hills. */
  fire: readonly [up: number, amount: number];
  /** Seconds since he sits lost in thought, below 0 until then, and `NEVER` before all three suns have been praised. */
  avatar: number;
}>;

const { dusk: DUSK, cracks: CRACKS, climbs: CLIMBS, body: BODY, first: FIRST_ARMS, others: OTHERS, all: ALL, flares: FLARES, full: FULL, sinks: SINKS, gone: GONE, rises: RISES, stone: STONE } = AVATAR_TIME;
/** How fast the melt climbs: it sets out slowly. */
export const CLIMBING = 1.16;
/** By then the last of the gold has left his cloak and his armour. */
const COOLS = GONE + 2.3;

/** Which drawing of its arms the golden figure shows, from the one in which they are folded to all six of them up, after which the whole figure stands. */
export function heavesAt(avatar: number): number {
  const { drawings, first } = AVATAR.arms;
  const pair = Math.min(first, Math.max(0, Math.ceil((avatar - FIRST_ARMS) * BEATS / HEAVES)));
  return pair + Math.ceil((drawings - first) * between(avatar, OTHERS, ALL));
}

/** How far the rays of a sun reach, and for how many seconds they have. They come once he stands there with both arms up, and leave with him. */
function raysOf(story: Story | undefined, sun: Sun, since: number): readonly [far: number, seconds: number] {
  if (!story) return [0, 0];
  const at = story.acts.map(({ kind, to, begins }) => kind === 'praise' && to.sun === sun && begins <= since).lastIndexOf(true);
  if (at < 0) return [0, 0];
  const comes = story.acts[at].stands + ANSWERS;
  const next = story.acts.slice(at).find(({ kind, to }) => to.sun !== sun || kind === 'avatar');
  const leaves = next && next.begins + .3;
  const far = between(leaves === undefined ? since : Math.min(since, leaves), comes, comes + 1.3) * (leaves === undefined ? 1 : 1 - between(since, leaves, leaves + .9));
  return [far, Math.max(0, since - comes)];
}

/** The scene at a moment, for a reader to whom so much of it is `shown`. The less that is, the farther to one side the discs go over the suns, until none of them is met: so an eclipse ends as it does in the sky, wherever a reader who draws back comes to a stop. */
export function sunsAt(story: Story | undefined, since: number, shown = 1): SunsScene {
  const { drawing, east } = pilgrimAt(story, since);
  const act = actAt(story, since);
  const avatar = act?.muses === undefined ? NEVER : since - act.muses;
  const flare = between(avatar, FLARES, FULL) * (1 - between(avatar, SINKS, GONE));
  const over = 1 - between(avatar, GONE, COOLS);
  const suns = SUNS_IN_ORDER.map((sun): SunLight => {
    const own = story?.touches.filter((touch) => touch.sun === sun && touch.at <= since) ?? [];
    const [first] = own;
    const [answer, answered] = raysOf(story, sun, since);
    const rays = Math.max(answer, .8 * flare);
    // Whoever taps faster than that is over sees it once, or it would flicker.
    const tapped = own.reduce<Touch | undefined>((last, next) => last && next.at < last.at + SENDS[3] ? last : next, undefined);
    const calls = [
      ...(tapped ? [sentAt(since - tapped.at, tapped.at === first.at ? 1 : .6)] : []),
      ...(act?.winks ?? []).filter((wink) => wink.sun === sun).map(({ at }) => sentAt(since - at, .95)),
    ];
    const [far, amount] = calls.reduce<readonly [number, number]>((most, next) => next[1] > most[1] ? next : most, [0, 0]);
    const praise = story?.acts.find(({ kind, to }) => kind === 'praise' && to.sun === sun);
    const there = first ? between(since, first.at + SENDS[0], first.at + SENDS[1]) : 0;
    const waits = WAITS * there * (praise ? 1 - between(since, praise.stands + ANSWERS, praise.stands + ANSWERS + 1.3) : 1);
    // The middle one keeps a little of its light behind him while the others call him, more when he looks at his hands and less when he sits, and lets it fall on him once
    // more in the end until he is stone.
    const called = act?.winks?.at(-1)?.at ?? 0;
    const stays = act?.kind === 'avatar' ? mix(.22, .46, between(since, called + 1, called + 2.2)) * between(since, act.begins + .2, act.begins + 1.2) * (1 - .45 * between(avatar, DUSK, CRACKS)) * (1 - between(avatar, .1, CLIMBS)) : 0;
    const parts = sun === MIDDLE ? Math.max(stays, .8 * between(avatar, RISES + 1.2, RISES + 2.4) * (1 - between(avatar, STONE + .1, STONE + 1.5))) : 0;
    const sent = Math.max(waits, parts) > amount ? [there, Math.max(waits, parts)] as const : [far, amount] as const;
    if (!first) return { lit: 0, rays, answered, flare, sent };
    const peeks = Math.max(0, ...(act?.winks ?? []).map((wink) => wink.sun === sun ? winked(since - wink.at) : 0));
    // It comes from where the sun was touched, and with the end of all three eclipses it goes on that way.
    const way = first.turn * TURN;
    const goes = AWAY * (1 - covering(since - first.at) - between(avatar, FLARES - .35, FULL));
    const aside = AWAY * (1 - shown);
    const swell = Math.max(...own.map(({ at }) => swells(since - at - .6)));
    return {
      disc: Math.abs(goes) < AWAY ? [Math.cos(way) * goes - Math.sin(way) * aside - PEEKS * peeks * TOWARDS_HIM[sun][0], Math.sin(way) * goes + Math.cos(way) * aside - PEEKS * peeks * TOWARDS_HIM[sun][1]] : undefined,
      lit: shown * (.62 + .38 * Math.max(swell, .6 * rays, peeks)) * between(since, first.at + .5, first.at + 1.1) * (1 - between(avatar, FULL, SINKS)), rays, answered, flare, sent,
    };
  });
  // The light that wakes him is that of the sun that was touched, and not of the one that he faces.
  const wakes = story?.touches[0]?.at === 0 ? story.touches[0].sun : MIDDLE;
  const lights = SUNS_IN_ORDER.map((sun) => {
    const own = (stand: Sun) => Number(stand === sun);
    const woken = mix(own(MIDDLE), own(wakes), between(since, SENDS[0] + .4, SENDS[1]));
    // The light of another sun comes to the saddle as he leaves the one before.
    const turned = act && act.kind !== 'wakes' ? mix(act === story?.acts[1] ? woken : own(act.from.sun), own(act.to.sun), between(since, act.begins + .45, act.begins + 1.35)) : woken;
    // Torn between three suns he throws three shadows, the darkest from the one that calls him. Then the golden one behind him outshines them all.
    const torn = act?.kind === 'avatar' ? mix(own(act.from.sun), .40 + .55 * suns[sun].sent[1], between(since, act.begins + .3, act.begins + 1.6)) : turned;
    const golden = mix(mix(torn, sun === MIDDLE ? .5 : .08, between(avatar, CLIMBS, BODY)), sun === MIDDLE ? 1.05 : .8, flare);
    return { shines: mix(golden, own(MIDDLE), between(avatar, SINKS, COOLS)) * (1 + .3 * suns[sun].rays), cast: castBy(sun, drawing) };
  });
  // Every sun that is covered takes a little of the light of the land, and what is left of that goes before the golden figure comes.
  const covered = suns.reduce((sum, { disc }) => sum + (disc ? 1 - Math.min(1, Math.hypot(...disc) / AWAY) : 0), 0);
  const night = (.30 * between(avatar, DUSK, CRACKS) + .36 * between(avatar, CRACKS, 2.2)) * (1 - .82 * between(avatar, FLARES, FULL)) * (1 - between(avatar, SINKS + .6, GONE + .6));
  const cleaned = SUNS_IN_ORDER.map((sun) => {
    const first = story?.acts.find(({ kind, to }) => kind === 'praise' && to.sun === sun);
    return first ? between(since, first.stands + ANSWERS, first.stands + ANSWERS + 1.2) : 0;
  });
  return {
    ...stageAt(story, since), drawing, east, suns, lights, avatar,
    still: act?.kind === 'praise' ? since > act.stands + .2 : avatar > DUSK + 1 && avatar < CRACKS,
    dusk: 1 - (1 - .085 * covered) * (1 - night),
    fire: [Math.min(1, Math.max(0, (avatar - CLIMBS) / (BODY - CLIMBS)) ** CLIMBING), between(avatar, CLIMBS - .5, CLIMBS + .5) * (1 - .78 * between(avatar, BODY - .2, FIRST_ARMS + 1.2)) * (1 - between(avatar, SINKS, SINKS + 1.4))],
    gilt: cleaned.reduce((sum, share) => sum + share, 0) / cleaned.length * over,
    heart: avatar > RISES + 1.5 || avatar < DUSK ? [EMBLEM.stands, between(avatar, RISES + 1.5, RISES + 2)] : [EMBLEM.sits, 1 - between(avatar, RISES - .2, RISES + .1)],
    glow: Math.max(.45 * between(avatar, CRACKS - .4, CLIMBS - .6) * (1 - between(avatar, BODY, ALL)), between(avatar, SINKS + 1.2, GONE)) * over,
  };
}
