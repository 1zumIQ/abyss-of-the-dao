import { describe, expect, it } from 'vitest';
import { createStone, dropOf } from './ginseng';

/** A visit in seconds of the course: what a hand or a tap does, and what is said of the stone after that. */
function visit() {
  const stone = createStone();
  const last = () => stone.story().lifts.at(-1);
  return {
    stone, last,
    /** Holds the stone from one second to another and lets go of it. */
    hold(from: number, to: number, lifted = true) {
      stone.press({ since: from, held: true });
      stone.loosen(lifted, to);
      return last();
    },
    tap: (since: number) => { stone.press({ since, held: false }); return last(); },
  };
}

describe('the stone by the forest pool', () => {
  it('is up for as long as somebody holds it', () => {
    const { stone, last } = visit();
    stone.press({ held: true });
    expect(stone.course.lasts()).toBe(Infinity);
    expect(last()).toEqual({ turn: 0, at: 0 });
    stone.loosen(true, 3600);
    expect(last()).toMatchObject({ let: 3600, gently: false });
    expect(stone.course.lasts()).toBeGreaterThan(3600);
    expect(stone.course.lasts()).toBeLessThan(3620);
  });

  it('falls on a berry, a bump, a pot and a charm in this order, and then begins again in the same visit', () => {
    const { hold } = visit();
    expect([0, 1, 2, 3, 4, 5].map((time) => hold(time * 20, time * 20 + 5)?.turn)).toEqual([0, 1, 2, 3, 0, 1]);
  });

  it.each([
    ['is lost to a second finger', 5, false], ['is let go before anybody has come out', .6, true],
  ])('waits with the same answer when the hand %s', (_, held, lifted) => {
    const { stone, hold } = visit();
    expect(hold(0, held, lifted)).toMatchObject({ turn: 0, let: held, gently: !lifted });
    expect(stone.story().turn).toBe(0);
    expect(hold(20, 25)?.turn).toBe(0);
    expect(stone.story().turn).toBe(1);
  });

  it('counts a drop exactly when somebody is out there to stop it', () => {
    for (const turn of [1, 2, 3]) {
      for (const held of [.5, 1, 1.4, 1.8]) {
        const { stone, hold } = visit();
        for (let before = 0; before < turn; before += 1) hold(before * 20, before * 20 + 5);
        const lift = hold(turn * 20, turn * 20 + held)!;
        expect(stone.story().turn !== turn, `drop ${turn + 1} after ${held} seconds`).toBe(dropOf(lift).hits !== undefined);
      }
    }
  });

  it('stays up after a tap until the next one', () => {
    const { stone, tap } = visit();
    expect(tap(0)?.let).toBeUndefined();
    // The hand that has tapped it leaves without taking the stone along.
    stone.loosen(true, .1);
    expect(stone.course.lasts()).toBe(Infinity);
    expect(tap(9)).toMatchObject({ turn: 0, let: 9, gently: false });
  });

  it('falls from the hand that has taken it over from a tap', () => {
    const { hold, tap } = visit();
    tap(0);
    expect(hold(4, 6)).toMatchObject({ at: 0, let: 6, gently: false });
  });

  it('cannot be lifted while it still flies, but as soon as it lies there', () => {
    const { stone, hold, tap } = visit();
    for (const time of [0, 20, 40, 60]) hold(time, time + 5);
    expect(tap(66)).toMatchObject({ turn: 3, let: 65 });
    expect(tap(70)).toEqual({ turn: 0, at: 70 });
    expect(stone.course.lasts()).toBe(Infinity);
  });

  it('forgets what lies about, but not which answer is next, once the reader has gone', () => {
    const { stone, hold } = visit();
    hold(0, 5);
    stone.press({ since: 20, held: false });
    stone.course.end();
    expect(stone.story()).toEqual({ turn: 1, lifts: [] });
    expect(stone.course.lasts()).toBe(0);
  });

  it('leaves no trace of a hold that ended before the stone could move', () => {
    const { stone, hold } = visit();
    hold(0, 0);
    expect(stone.story()).toEqual({ turn: 0, lifts: [] });
    expect(stone.course.lasts()).toBe(0);
  });
});
