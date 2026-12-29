import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sending, type Layout, type Orders } from './contract';
import { createScene } from './scene';

const runs = vi.fn();
let dozed = 0;
let arranged: Layout[] = [];
vi.mock('./map', () => ({ runMap: () => runs() ?? sending<Orders>(([order, given]) => {
  if (order === 'doze') dozed += 1;
  if (order === 'arrange') arranged.push(given);
}) }));

const clock = { current: makeTestRunner() };
const look = (hidden: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  document.dispatchEvent(new Event('visibilitychange'));
};
/** The screen that the page is on: `inHand` where a finger does the pointing. It can be another one with so many pixels to a CSS pixel. */
function onScreen(ratio: number, { inHand = false } = {}) {
  const screen = new EventTarget();
  vi.stubGlobal('devicePixelRatio', ratio);
  vi.stubGlobal('matchMedia', (query: string) => Object.assign(query.includes('resolution') ? screen : new EventTarget(), { matches: query.includes('coarse') ? inHand : true }));
  return { goTo: (next: number) => {
    vi.stubGlobal('devicePixelRatio', next);
    screen.dispatchEvent(new Event('change'));
  } };
}
/** Opens the map on a stage that lies there on the page, in CSS pixels. */
async function openAt(place: DOMRect) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(place);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Element.prototype.getAnimations = () => [];
  const stage = document.body.appendChild(document.createElement('div')).appendChild(document.createElement('div'));
  const scene = createScene(stage, { onReady() {}, onPress() {}, onSight() {}, onStay() {} }, clock.current);
  await vi.waitFor(() => { expect(arranged).toHaveLength(1); });
  return { scene, canvas: stage.querySelector('canvas') as HTMLCanvasElement };
}
beforeEach(() => {
  [dozed, arranged] = [0, []];
  clock.current = makeTestRunner();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  onScreen(1);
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

it('paints with all pixels of the screen, also of one that the window is taken to later', async () => {
  const screen = onScreen(1);
  const { scene, canvas } = await openAt(new DOMRect(0, 0, 1440, 900));
  screen.goTo(3);
  screen.goTo(1.5);
  expect(arranged.map(({ ratio }) => ratio)).toEqual([1, 3, 1.5]);
  expect(Number(canvas.style.scale)).toBeCloseTo(1 / 1.5, 5);
  scene.close();
  screen.goTo(2);
  expect(arranged).toHaveLength(3);
});

it('spends no more than two pixels to a CSS pixel on a phone', async () => {
  onScreen(3, { inHand: true });
  const { scene } = await openAt(new DOMRect(0, 0, 390, 844));
  expect(arranged[0].ratio).toBe(2);
  scene.close();
});

it.each([1.1, 1.25, 1.75, 2.2])('lays every pixel of the canvas on one of a screen with %f of them to a CSS pixel', async (ratio) => {
  onScreen(ratio);
  const corner = [1293.3, 802.8];
  const { scene, canvas } = await openAt(new DOMRect(corner[0] - 384, corner[1] - 304, 384, 304));
  for (const [side, nudge] of canvas.style.translate.split(' ').map(Number.parseFloat).entries()) {
    const edge = (corner[side] + nudge) * ratio;
    expect(edge).toBeCloseTo(Math.round(corner[side] * ratio), 3);
  }
  scene.close();
});
