import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAID } from '../art/legend';
import type { Stay } from '../life/stay';
import { sayingsOf } from '../messages';
import { sending, type Beginning, type Layout, type Legend, type Orders, type Reports } from './contract';
import { createScene } from './scene';

const runs = vi.fn();
let dozed = 0;
let arranged: Layout[] = [];
let legends: Legend[] = [];
/** What the map on the page's own thread began with, and the page that it reports to. */
let begun: Readonly<{ beginning: Beginning; page: Reports }> | undefined;
vi.mock('./map', () => ({ runMap: (beginning: Beginning, page: Reports) => {
  begun = { beginning, page };
  return runs() ?? sending<Orders>(([order, given]) => {
    if (order === 'doze') dozed += 1;
    if (order === 'arrange') arranged.push(given);
    if (order === 'legend') legends.push(given);
  });
} }));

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
  const scene = createScene(stage, { onReady() {}, onPress() {}, onSight() {}, onStay() {}, onFind() {}, onShowing() {} }, clock.current);
  await vi.waitFor(() => { expect(arranged).toHaveLength(1); });
  return { scene, canvas: stage.querySelector('canvas') as HTMLCanvasElement };
}
beforeEach(() => {
  [dozed, arranged, legends, begun] = [0, [], [], undefined];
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
  const scene = createScene(stage, { onReady() {}, onPress() {}, onSight() {}, onStay() {}, onFind() {}, onShowing() {} }, clock.current);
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

it('writes what the login says once the reader has come near the rift, and not before', async () => {
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({}));
  const { scene } = await openAt(new DOMRect(0, 0, 1440, 900));
  const canvas = document.createElement('canvas');
  const context = { canvas, fillRect() {}, fillText() {}, measureText: () => ({ width: 1, actualBoundingBoxAscent: 1, actualBoundingBoxDescent: 0 }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as GPUCanvasContext);
  scene.say(sayingsOf('zh'));
  const sight = { nearness: 0, immortal: false, away: false };
  begun?.page.onSight({ ...sight, rift: false });
  await clock.current.advance('1 second');
  expect(clock.current.pendingSleeps()).toBe(0);
  expect(legends).toEqual([]);
  begun?.page.onSight({ ...sight, rift: true });
  await clock.current.advance('1 second');
  await vi.waitFor(() => { expect(legends).toHaveLength(1); });
  expect(legends[0].lines).toEqual(new Map(SAID.map((said) => [said, sayingsOf('zh')[said]])));
  scene.close();
});

describe('a map that takes over from a worker without graphics', () => {
  it.each<Readonly<{ stood: readonly Stay[]; goesOn: Stay; heard: readonly Stay[] }>>([
    { stood: ['entering'], goesOn: 'free', heard: ['entering', 'free'] },
    { stood: ['entering', 'held'], goesOn: 'held', heard: ['entering', 'held'] },
    { stood: ['entering', 'held', 'leaving'], goesOn: 'free', heard: ['entering', 'held', 'leaving', 'free'] },
  ])('goes on from $stood with $goesOn, and the page hears of it and that nothing covers the map', async ({ stood, goesOn, heard }) => {
    const thread = Object.assign(new EventTarget(), { postMessage() {}, terminate() {} });
    vi.stubGlobal('Worker', function aside() { return thread; });
    vi.stubGlobal('OffscreenCanvas', class {});
    Object.assign(HTMLCanvasElement.prototype, { transferControlToOffscreen: () => new OffscreenCanvas(1, 1) });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    Element.prototype.getAnimations = () => [];
    const stage = document.body.appendChild(document.createElement('div')).appendChild(document.createElement('div'));
    const stays: Stay[] = [];
    const showing: boolean[] = [];
    const scene = createScene(stage, { onReady() {}, onPress() {}, onSight() {}, onStay: (stay) => { stays.push(stay); }, onFind() {}, onShowing: (is) => { showing.push(is); } }, clock.current);
    for (const report of [['onShowing', true], ...stood.map((stay) => ['onStay', stay]), ['onBare', []]]) thread.dispatchEvent(new MessageEvent('message', { data: report }));
    await vi.waitFor(() => { expect(begun).toBeDefined(); });
    expect(begun?.beginning.stay).toBe(goesOn);
    expect(stays).toEqual(heard);
    expect(showing).toEqual([true, false]);
    scene.close();
    Reflect.deleteProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen');
  });
});
