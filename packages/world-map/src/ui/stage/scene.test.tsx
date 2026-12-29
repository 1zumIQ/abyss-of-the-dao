import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sending, type Orders } from './contract';
import { createScene } from './scene';

const runs = vi.fn();
let dozed = 0;
vi.mock('./map', () => ({ runMap: () => runs() ?? sending<Orders>(([order]) => { if (order === 'doze') dozed += 1; }) }));

const clock = { current: makeTestRunner() };
const look = (hidden: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  document.dispatchEvent(new Event('visibilitychange'));
};
beforeEach(() => {
  dozed = 0;
  clock.current = makeTestRunner();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await clock.current.dispose();
});

it('lets the map doze once the page has been out of sight for a while, and not for a glance at another', async () => {
  const stage = document.body.appendChild(document.createElement('div')).appendChild(document.createElement('div'));
  const scene = createScene(stage, { onReady() {}, onPress() {}, onSight() {}, onStay() {} }, clock.current);
  await vi.waitFor(() => { expect(runs).toHaveBeenCalled(); });
  look(true);
  await clock.current.advance('5 seconds');
  look(false);
  await clock.current.advance('1 minute');
  expect(dozed).toBe(0);
  look(true);
  await clock.current.advance('1 minute');
  expect(dozed).toBe(1);
  scene.close();
  expect(clock.current.pendingSleeps()).toBe(0);
});
