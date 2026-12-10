import { describe, expect, it } from 'vitest';

import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';

describe('createVirtualTimers', () => {
  it('runs due timers in due order, whatever order they were set in', () => {
    const timers = createVirtualTimers();
    const ran: string[] = [];
    timers.port.setTimeout(() => ran.push('late'), 300);
    timers.port.setTimeout(() => ran.push('early'), 100);

    timers.advance(300);

    expect(ran).toEqual(['early', 'late']);
  });

  it('runs a timer scheduled by a callback when it falls inside the window', () => {
    const timers = createVirtualTimers();
    const ranAt: number[] = [];
    timers.port.setTimeout(() => {
      timers.port.setTimeout(() => ranAt.push(timers.port.now()), 50);
    }, 100);

    timers.advance(200);

    expect(ranAt).toEqual([150]);
  });

  it('leaves a timer that is not yet due pending', () => {
    const timers = createVirtualTimers();
    let ran = false;
    timers.port.setTimeout(() => { ran = true; }, 100);

    timers.advance(99);

    expect({ ran, pending: timers.pending(), now: timers.port.now() }).toEqual({ ran: false, pending: 1, now: 99 });
  });

  it('never runs a cleared timer', () => {
    const timers = createVirtualTimers();
    let ran = false;
    const handle = timers.port.setTimeout(() => { ran = true; }, 100);

    timers.port.clearTimeout(handle);
    timers.advance(1_000);

    expect({ ran, pending: timers.pending() }).toEqual({ ran: false, pending: 0 });
  });
});
