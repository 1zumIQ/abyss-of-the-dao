import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { createEvent, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Orders } from './contract';
import { listenToGestures } from './gestures';

type Told = readonly [name: string, ...values: unknown[]];

describe('a hand on the stage', () => {
  let life = createLifetime(liveRunner);
  let stage: HTMLElement;
  let told: Told[];
  beforeEach(() => {
    life = createLifetime(liveRunner);
    told = [];
    stage = document.body.appendChild(document.createElement('div'));
    stage.setPointerCapture = () => {};
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0 } as DOMRect);
    const telling = <Name extends keyof Orders>(name: Name) => (...values: Parameters<Orders[Name]>) => { told.push([name, ...values]); };
    listenToGestures(stage, { pan: telling('pan'), glide: telling('glide'), zoom: telling('zoom'), grasp: telling('grasp'), loosen: telling('loosen') }, life);
  });
  afterEach(() => {
    life.close();
    stage.remove();
  });
  const down = (x: number, y: number, pointerId = 1, pointerType = 'touch') => fireEvent.pointerDown(stage, { clientX: x, clientY: y, pointerId, pointerType, button: 0, buttons: 1 });
  const move = (x: number, y: number, pointerId = 1) => fireEvent.pointerMove(stage, { clientX: x, clientY: y, pointerId, pointerType: 'touch', buttons: 1 });
  const names = () => told.map(([name]) => name);

  it.each([['mouse', false], ['touch', true]])('tells the map where it rests and that it has lifted off, for a %s', (kind, finger) => {
    down(300, 200, 1, kind);
    move(302, 201);
    fireEvent.pointerUp(stage, { pointerId: 1 });
    expect(told).toEqual([['grasp', [300, 200], finger], ['loosen', true]]);
  });

  it('pans as always when it moves, and lets go only after the last throw', () => {
    // An event says by itself when it was, and not even its maker can tell it otherwise.
    const at = (milliseconds: number, event: Event) => fireEvent(stage, Object.defineProperty(event, 'timeStamp', { value: milliseconds }));
    down(300, 200);
    for (const step of [1, 2, 3, 4]) at(step * 20, createEvent.pointerMove(stage, { clientX: 300 + 20 * step, clientY: 200, pointerId: 1, buttons: 1 }));
    at(90, createEvent.pointerUp(stage, { pointerId: 1 }));
    expect(told).toEqual([['grasp', [300, 200], true], ['pan', 20, 0, 'start'], ['pan', 20, 0, 'move'], ['pan', 20, 0, 'move'], ['pan', 20, 0, 'move'], ['glide', 1000, 0], ['loosen', true]]);
  });

  it.each<readonly [string, () => void]>([
    ['the system takes it', () => { fireEvent.pointerCancel(stage, { pointerId: 1 }); }],
    ['another window comes before this one', () => { fireEvent(window, new Event('blur')); }],
    ['it leaves the picture while it is captured', () => { move(300, 640); }],
    ['it leaves the picture before that', () => { fireEvent.pointerLeave(stage, { pointerId: 1 }); }],
    ['a second finger comes', () => { down(500, 200, 2); }],
  ])('is lost, and only once, when %s', (_, happens) => {
    down(300, 200);
    happens();
    fireEvent.pointerUp(stage, { pointerId: 1 });
    expect(told.filter(([name]) => name === 'loosen')).toEqual([['loosen', false]]);
  });

  it('pinches with two fingers without taking hold of anything', () => {
    down(300, 200);
    down(500, 200, 2);
    move(520, 200, 2);
    expect(names()).toEqual(['grasp', 'loosen', 'pan', 'zoom']);
  });

  it('keeps the menu of a long touch away, but not that of the mouse', () => {
    expect(fireEvent.contextMenu(stage)).toBe(true);
    down(300, 200);
    expect(fireEvent.contextMenu(stage)).toBe(false);
    fireEvent.pointerUp(stage, { pointerId: 1 });
    expect(fireEvent.contextMenu(stage)).toBe(true);
  });
});
