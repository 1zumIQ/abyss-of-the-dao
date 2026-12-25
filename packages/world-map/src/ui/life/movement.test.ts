import { describe, expect, it } from 'vitest';
import { SHEETS } from '../art/index';
import { breathOf, crossingOf, eased, PAINTED, poseOf, strokeOf, turnedBy, wakeOf } from './movement';

const HOUR = 3600;
const moments = Array.from({ length: HOUR }, (_, second) => second);
const pieces = SHEETS.flatMap(({ pieces }) => pieces);

describe('strokeOf', () => {
  const strokes = Array.from({ length: 12_000 }, (_, step) => strokeOf(step / 10, 1.25, 2.4));

  it('glides more than it beats', () => {
    expect(Math.min(...strokes)).toBe(0);
    expect(Math.max(...strokes)).toBeGreaterThan(0.9);
    expect(Math.max(...strokes)).toBeLessThanOrEqual(1);
    expect(strokes.filter((stroke) => stroke === 0).length / strokes.length).toBeGreaterThan(0.6);
  });

  it('never jumps', () => {
    for (const [index, stroke] of strokes.entries()) expect(Math.abs(stroke - (strokes[index - 1] ?? stroke))).toBeLessThan(0.35);
  });
});

describe('crossingOf', () => {
  // The first boat is on its way over when it begins, the second on its way back.
  it.each([1, 4])('sets out from where it was painted, goes from one end to the other, rests there and comes back without a jump', (own) => {
    const shares = Array.from({ length: 2000 }, (_, step) => crossingOf(step / 10, 20, 0.3, own));
    expect(shares[0]).toBeCloseTo(0.3);
    expect([Math.min(...shares), Math.max(...shares)]).toEqual([0, 1]);
    for (const [index, share] of shares.entries()) expect(Math.abs(share - (shares[index - 1] ?? share))).toBeLessThan(0.02);
  });
});

describe('breathOf', () => {
  it('fills and empties without a jump', () => {
    const breaths = Array.from({ length: 300 }, (_, step) => breathOf(step / 100));
    expect([Math.min(...breaths), Math.max(...breaths)]).toEqual([0, 1]);
    for (const [index, breath] of breaths.entries()) expect(Math.abs(breath - (breaths[index - 1] ?? breath))).toBeLessThan(0.05);
  });
});

describe('eased', () => {
  it('leads from the painted pose to the whole one', () => {
    const pose = { move: [3, -2], tilt: 0.1, root: 0.2, tip: 0.3, wave: 2, phase: 9, swell: 0.3, wide: 0.5 } as const;
    expect(eased(pose, 0)).toEqual({ ...PAINTED, move: [0, -0], phase: 9 });
    expect(eased(pose, 1)).toEqual(pose);
  });
});

describe('turnedBy', () => {
  it('counts turns a minute', () => {
    expect(turnedBy(2, 15)).toBeCloseTo(Math.PI);
    expect(turnedBy(-1, 15)).toBeCloseTo(-Math.PI / 2);
  });
});

describe('poseOf', () => {
  const fixed = ({ kind }: { kind: string }) => kind === 'front' || kind === 'ground';

  it('leaves what lies behind a wheel and stands before it where it was painted', () => {
    for (const piece of pieces.filter(fixed)) expect(poseOf(piece, 77, 7)).toEqual(PAINTED);
  });

  it('moves everything else', () => {
    for (const piece of pieces.filter((each) => !fixed(each))) expect(moments.slice(0, 60).some((clock) => JSON.stringify(poseOf(piece, clock, clock)) !== JSON.stringify(PAINTED)), `${piece.kind} at ${piece.at.join()}`).toBe(true);
  });

  it('lets what goes far set out from where it was painted', () => {
    const far = pieces.filter(({ kind }) => kind === 'boat' || kind === 'bird');
    for (const piece of far) expect(Math.hypot(...poseOf(piece, 500, 0).move), `${piece.kind} at ${piece.at.join()}`).toBeLessThan(5);
    for (const piece of far) expect(Math.max(...moments.map((age) => Math.hypot(...poseOf(piece, age, age).move)))).toBeGreaterThan(0.3);
  });

  it('keeps every boat on its course', () => {
    for (const boat of pieces.filter(({ kind }) => kind === 'boat')) {
      const [from, to] = boat.course ?? [[-0.3, -0.1], [0.3, 0.1]];
      for (const clock of moments) {
        const { move: [east, north] } = poseOf(boat, clock, clock);
        expect(east).toBeGreaterThanOrEqual(Math.min(from[0], to[0]) - 1e-9);
        expect(east).toBeLessThanOrEqual(Math.max(from[0], to[0]) + 1e-9);
        // It also rides the swell.
        expect(Math.abs(north)).toBeLessThan(Math.max(Math.abs(from[1]), Math.abs(to[1])) + 0.5);
      }
    }
  });

  it('lets no isle go farther than the ground behind it was completed', () => {
    const isles = pieces.filter(({ kind }) => kind === 'isle');
    expect(isles.length).toBeGreaterThan(0);
    for (const isle of isles) {
      const reach = Math.max(...moments.map((clock) => Math.hypot(...poseOf(isle, clock, clock).move)));
      expect(reach).toBeLessThan(2.8);
    }
  });

  it('moves what falls or hangs from an isle as far as the isle', () => {
    for (const { pieces: cut } of SHEETS) {
      for (const part of cut.filter(({ kind, runs }) => runs || kind === 'chain')) {
        const isle = cut.find(({ kind, runs, body }) => kind === 'isle' && !runs && body?.join() === part.body?.join());
        if (!isle) throw new Error('it hangs from nothing');
        const [own, its] = [poseOf({ ...part, hinge: isle.hinge }, 40, 40), poseOf(isle, 40, 40)];
        expect(own.move[1]).toBeCloseTo(its.move[1], 1);
      }
    }
  });

  it('holds the parts of a beast together', () => {
    const wings = pieces.filter(({ kind, body }) => kind === 'wing' && body);
    for (const wing of wings) {
      const other = wings.find((piece) => piece !== wing && piece.body?.join() === wing.body?.join());
      if (!other) throw new Error('a beast has two wings');
      expect(poseOf(wing, 31, 31).tilt).toBe(poseOf(other, 31, 31).tilt);
    }
  });
});

describe('wakeOf', () => {
  it('shows only behind a boat that makes way, and points back the way it came', () => {
    const boat = pieces.find(({ kind, course }) => kind === 'boat' && course && Math.hypot(course[1][0] - course[0][0], course[1][1] - course[0][1]) > 8);
    if (!boat) throw new Error('no boat with a long course');
    const wakes = moments.slice(0, 200).map((clock) => ({ clock, ...wakeOf(boat, clock) }));
    expect(Math.min(...wakes.map(({ shown }) => shown))).toBe(0);
    const { clock, tilt } = wakes.reduce((best, wake) => (wake.shown > best.shown ? wake : best));
    const [before, after] = [poseOf(boat, clock - 0.5, clock - 0.5), poseOf(boat, clock + 0.5, clock + 0.5)];
    expect(Math.sign(Math.cos(tilt))).toBe(-Math.sign(after.move[0] - before.move[0]));
  });
});

describe('SHEETS', () => {
  it('has a picture for every place whose things move', () => {
    expect(SHEETS.length).toBeGreaterThan(0);
    for (const { key, url } of SHEETS) expect(url, key).toBeDefined();
  });

  it('cuts every piece out of its own window', () => {
    for (const { key, at: [east, north, half], pieces: cut } of SHEETS) {
      for (const { hinge } of cut) expect(Math.max(Math.abs(hinge[0] - east), Math.abs(hinge[1] - north)), key).toBeLessThan(half);
    }
  });
});
