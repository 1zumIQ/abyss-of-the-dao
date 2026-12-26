import type { Point } from '@daoyuan/world-map/atlas';
import { WONDERS, type Wonder } from '../art/wonders';
import { clamp, smooth, TURN } from '../math';
import { lengthOf, samplesOf, surgeAt, type Sample, type Swarm } from './living';

/** Seconds after a wonder begins to wake: its fire has run from the heart through the whole body, its soul leaves that, is back in it, and all of it sleeps again. */
export const WAKING = { spread: 3, leaves: 1.6, back: 16, sleeps: 20 } as const;
/** About how many seconds lie between the times at which a wonder wakes by itself. */
const BY_ITSELF = 75;

/** Seconds since a wonder last began to wake, by itself or when a reader pressed it at a moment of the clock. One that a reader has woken goes on to its end. */
export function sinceWoken(id: string, clock: number, pressed = -Infinity): number {
  const itself = clock - surgeAt({ every: BY_ITSELF, source: 70 + Object.keys(WONDERS).indexOf(id) }, clock)[0];
  return clock - (itself > pressed + WAKING.sleeps ? itself : pressed);
}

/** How much of its height the fire of a wonder keeps while the soul is away. */
const FORSAKEN = 0.42;

/** What the fire of a wonder does so many seconds after it began to wake: the share of the body it has run through, which goes on beyond 1, and how high it burns there. It sinks when the soul has left, and flares up once more when that comes back. */
export function fireAt(since: number): Readonly<{ wave: number; burns: number }> {
  const away = smooth((since - WAKING.leaves - 1.4) / 2) * smooth((WAKING.back - 0.6 - since) / 1.2);
  return { wave: since / WAKING.spread, burns: (1 - (1 - FORSAKEN) * away) * smooth(since / 0.8) * smooth((WAKING.sleeps - since) / (WAKING.sleeps - WAKING.back)) };
}

/** Joints of a soul from its head to the end of its tail. */
const JOINTS = 72;
/** 亿里 of its way over which a soul comes out of the body, and goes back into it. */
const EMERGES = 190;
/** How far it winds to either side of its way, as a share of its length, and how many windings it has. */
const [WINDS, WINDINGS] = [0.024, 1.7];

/** How far along its way the head of a soul is so many seconds after the wonder began to wake, from 0 to 1. It sets out and arrives more slowly than it flies. */
function flownBy(since: number): number {
  const share = clamp((since - WAKING.leaves) / (WAKING.back - WAKING.leaves));
  return 0.55 * share + 0.45 * smooth(share);
}

/** Measures the way of a soul, and tells what shows of it so many seconds after the wonder began to wake: its joints from the head to the end of the tail, each with how far it has come out of the body, or none while it rests there. */
export function soulOf({ way, length }: Wonder['soul']): (since: number) => readonly Sample[] {
  const samples = samplesOf({ form: 'curve', points: way });
  const whole = lengthOf(samples);
  const at = (gone: number): Point => {
    const next = Math.max(1, samples.findIndex(({ along }) => along * whole >= gone));
    const [before, after] = [samples[next - 1], samples[next]];
    const share = clamp((gone / whole - before.along) / (after.along - before.along));
    return [before.x + (after.x - before.x) * share, before.y + (after.y - before.y) * share];
  };
  return (since) => {
    const flown = flownBy(since);
    if (flown === 0 || flown === 1) return [];
    // Its tail is on the way until long after its head has arrived.
    const head = flown * (whole + length);
    const [first, last] = [Math.max(0, head - whole) / length, Math.min(1, head / length)];
    return Array.from({ length: JOINTS + 1 }, (_, joint) => {
      const along = first + ((last - first) * joint) / JOINTS;
      const gone = clamp(head - along * length, 0, whole);
      const [[x, y], [ahead, over], [back, under]] = [at(gone), at(Math.min(whole, gone + 4)), at(Math.max(0, gone - 4))];
      const run = Math.hypot(ahead - back, over - under);
      // The head keeps to the way, and a wave runs from the neck to the tail.
      const aside = WINDS * length * smooth(along / 0.4) * Math.sin((along * WINDINGS - since * 0.42) * TURN);
      return { x: x - ((over - under) / run) * aside, y: y + ((ahead - back) / run) * aside, along, front: smooth(gone / EMERGES) * smooth((whole - gone) / EMERGES) };
    });
  };
}

/** Sparks that a soul leaves in the air. */
const SPARKS: Omit<Swarm, 'at' | 'radius'> = { kind: 'motes', shape: 'ember', hue: [1, 0.66, 0.24], second: [0.7, 0.1, 0.02], count: 64, size: 5.5, speed: [0.2, 0.7], sway: 1.3 };
/** How many places along its way hold them, and how many seconds they glow on once it has passed. */
const [PLACES, GLOW_ON] = [14, 1.6];

/** Where a soul has left sparks so many seconds after the wonder began to wake, and how many of them still glow, from 0 to 1. */
export function sparksOf({ way, length, reach }: Wonder['soul']): (since: number) => readonly Readonly<{ swarm: Swarm; glow: number }>[] {
  const samples = samplesOf({ form: 'curve', points: way });
  const whole = lengthOf(samples);
  const swarms = Array.from({ length: PLACES }, (_, place) => {
    const { x, y, along } = samples[Math.round(((place + 0.5) / PLACES) * (samples.length - 1))];
    return { along, swarm: { ...SPARKS, at: [x, y], radius: reach * 1.5 } as const };
  });
  /** How much of its body has gone by a place, in lengths of it. */
  const past = (along: number, since: number) => (flownBy(since) * (whole + length) - along * whole) / length;
  return (since) => {
    // The last ones go out when it is back.
    const lasts = 1 - smooth((since - WAKING.back) / GLOW_ON);
    return swarms.map(({ along, swarm }) => ({ swarm, glow: lasts * smooth(past(along, since) * 6) * (1 - smooth(past(along, since - GLOW_ON) - 0.6)) })).filter(({ glow }) => glow > 0.01);
  };
}
