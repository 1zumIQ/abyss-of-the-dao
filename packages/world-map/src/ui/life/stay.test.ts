import { describe, expect, it } from 'vitest';
import { stayAfter, stayResumed, type Stay, type StayEvent } from './stay';

/** What a reader goes through, from the map as it opens. */
const through = (...events: readonly StayEvent[]) => events.reduce<Stay[]>((stays, event) => [...stays, stayAfter(stays[stays.length - 1], event)], ['free']).slice(1);

describe('the stay of a reader', () => {
  it('holds them from the first touch until the second login has come to its end, and begins anew after that', () => {
    expect(through('touched', 'arrived', 'touched', 'arrived', 'touched')).toEqual(['entering', 'held', 'leaving', 'free', 'entering']);
  });

  it('counts no touch while a login plays', () => {
    expect(through('touched', 'touched', 'touched', 'arrived')).toEqual(['entering', 'entering', 'entering', 'held']);
    expect(through('touched', 'arrived', 'touched', 'touched', 'arrived')).toEqual(['entering', 'held', 'leaving', 'leaving', 'free']);
  });

  it('holds nobody whose first login could not play, and keeps holding one whose second could not', () => {
    expect(through('touched', 'failed')).toEqual(['entering', 'free']);
    expect(through('touched', 'arrived', 'touched', 'failed', 'touched')).toEqual(['entering', 'held', 'leaving', 'held', 'leaving']);
  });

  it.each([['the first login', ['touched']], ['the search', ['touched', 'arrived']], ['the second login', ['touched', 'arrived', 'touched']]] as const)('lets them go once the rift is out of reach for good during %s', (_, events) => {
    expect(through(...events, 'stranded').at(-1)).toBe('free');
  });

  it('is kept by a map that begins anew, unless a login broke off', () => {
    expect((['free', 'entering', 'held', 'leaving'] as const).map(stayResumed)).toEqual(['free', 'free', 'held', 'free']);
  });
});
