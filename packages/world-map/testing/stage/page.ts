import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, runPromise } from '@daoyuan/effect-kit/run';
import { WATERS, WONDERS, type WonderId } from '../../src/ui/art/wonders';
import { passageAt } from '../../src/ui/life/kun';
import { awakeAt } from '../../src/ui/life/wonders';
import type { Moment, View } from '../../src/ui/render/look';
import { createPainting, type Painting } from '../../src/ui/render/painting';
import type { Answer, Asked } from '../../src/ui/render/projector';
import { openWebgl } from '../../src/ui/render/webgl/device';
import { openWebgpu } from '../../src/ui/render/webgpu/device';
import { requestGpu } from '../../src/ui/render/webgpu/request';

/** A stage and the wonder that is pressed on it. Without a view the camera goes with the wonder. */
export type Setting = Readonly<{ wonder: WonderId; width: number; height: number; ratio: number; webgl: boolean; view?: View }>;
/** A frame that was played: when it was shown, and in milliseconds how long after the last one and how long it took. */
export type Played = Readonly<{ since: number; after: number; took: number; waits: boolean }>;
declare global {
  interface Window {
    stage: Readonly<{ open: typeof open; show: typeof show; play: typeof play }>;
  }
}

/** What the painting has asked its workers for and not got. It paints without it, so nothing else would tell. */
const pictures = new Set<number>();
const films = new Set<{ last: number; asked: number; come: number; loaded: boolean }>();
const waits = () => pictures.size > 0
  || [...films].some(({ last, asked, come, loaded }) => !loaded || (asked >= 0 && come < Math.min(Math.floor(asked) + 1, last)));
type ForPictures = Readonly<{ id: number; url?: string }>;
window.Worker = class extends Worker {
  private film: { last: number; asked: number; come: number; loaded: boolean } | undefined;
  constructor(url: string | URL, options?: WorkerOptions) {
    super(url, options);
    this.addEventListener('message', ({ data }: MessageEvent<Answer | ForPictures>) => {
      if ('id' in data) pictures.delete(data.id);
      else if (!this.film) return;
      else if ('picture' in data) this.film.come = Math.max(this.film.come, data.picture.timestamp);
      else if ('opened' in data) this.film.loaded = true;
      else throw new Error(data.failure);
    });
  }
  override postMessage(asked: Asked | ForPictures) {
    if ('reels' in asked) {
      const [, water] = Object.entries(WATERS).find(([name]) => asked.reels[0].url.includes(name)) ?? [];
      this.film = { last: (water?.frames ?? Infinity) - 1, asked: -1, come: -1, loaded: false };
      films.add(this.film);
    } else if ('frame' in asked) {
      if (this.film) this.film.asked = asked.frame;
    } else if (asked.url === undefined) pictures.delete(asked.id);
    else pictures.add(asked.id);
    super.postMessage(asked);
  }
  override terminate() {
    if (this.film) films.delete(this.film);
    super.terminate();
  }
};

/** What the scene's clock shows when the wonder is pressed. */
const PRESSED = 100;
const STEP = 1 / 60;
const frame = () => new Promise<number>((done) => { requestAnimationFrame(done); });
const pause = () => new Promise<void>((done) => { setTimeout(done, 10); });
let [setting, painting]: [Setting?, Painting?] = [];
let clock = PRESSED;
/** The page's own time goes with the scene's clock, so that all that fades and eases does so at its pace. */
let ahead = 0;

function viewAt({ wonder, width, height, view }: Setting, since: number): View {
  if (view) return view;
  const [west, south, east, north] = wonder === 'kun' ? passageAt(Math.max(0, since), width / height).bounds : WONDERS[wonder].body;
  return { east: (west + east) / 2, north: (south + north) / 2, scale: Math.min(width / (east - west), height / (north - south)) };
}

/** Paints what there is at a time of the clock. Before the press the pointer is on the wonder. */
function paint(at: number, seconds: number, now: number) {
  if (!setting || !painting) throw new Error('Nothing is open yet');
  const { wonder, width, height } = setting;
  const pressed = at >= PRESSED ? { [wonder]: PRESSED } : {};
  clock = at;
  return painting.draw(viewAt(setting, at - PRESSED), {
    now, seconds, clock, pan: [0, 0], pointed: at < PRESSED ? wonder : null, awake: awakeAt(clock, pressed), chosen: new Set(),
    stage: { width, height }, moving: false, passing: false,
    signage: { signs: [], grown: -1, mini: false, small: false, told: null },
  } satisfies Moment);
}

/** Opens a setting, settled a moment before the wonder is pressed, with the pointer on it. */
async function open(wanted: Setting) {
  setting = wanted;
  const { width, height, ratio, webgl } = wanted;
  const canvas = document.body.appendChild(document.createElement('canvas'));
  [canvas.style.width, canvas.style.height] = [`${width}px`, `${height}px`];
  const gpu = webgl ? undefined : await runPromise(requestGpu);
  await new Promise<void>((done, fail) => {
    (gpu ? openWebgpu(gpu) : openWebgl)(canvas, createLifetime(liveRunner), (device, life) => {
      if (!device) {
        fail(new Error('There is no graphics card'));
        return;
      }
      painting = createPainting(device, life, false);
      done();
    });
  });
  painting?.resize({ width: width * ratio, height: height * ratio, ratio }, { resting: 1, moving: 1 });
  // Until all is there and has faded in.
  for (let quiet = 0; quiet < 30;) {
    const shows = paint(PRESSED - 1, STEP, performance.now());
    quiet = shows && !waits() ? quiet + 1 : 0;
    await frame();
  }
  for (let i = 0; i < 180; i += 1) {
    ahead += STEP * 1000;
    paint(PRESSED - 1, STEP, performance.now() + ahead);
    if (i % 8 === 0) await frame();
  }
  ahead += performance.now();
}

/** Goes on to so many seconds after the press, waits for all that is seen there and gives a picture of it. */
async function show(since: number, type: 'image/png' | 'image/jpeg') {
  const until = PRESSED + since;
  // Every frame on the way is painted as well, for much of what is seen depends on what was before.
  while (clock < until - 1e-6) {
    const next = Math.min(until, clock + STEP);
    ahead += (next - clock) * 1000;
    paint(next, next - clock, ahead);
    for (let i = 0; i < 500 && waits(); i += 1) await pause();
  }
  // Once more with all of it, a moment later or the painting would see no reason to.
  ahead += .01;
  paint(clock + 1e-5, 1e-5, ahead);
  const canvas = document.querySelector('canvas');
  if (!canvas) throw new Error('Nothing is open yet');
  // Read in the same task, for a browser empties the canvas after it.
  const picture = document.createElement('canvas');
  [picture.width, picture.height] = [canvas.width, canvas.height];
  picture.getContext('2d')?.drawImage(canvas, 0, 0);
  return picture.toDataURL(type, .95);
}

/** Plays a stretch at its own pace. */
async function play(from: number, to: number) {
  const played: Played[] = [];
  const begun = await frame();
  /** Time goes on from where it was. */
  const passed = ahead - begun;
  let last = begun;
  for (;;) {
    const now = await frame();
    const since = from + (now - begun) / 1000;
    if (since > to) return played;
    const before = performance.now();
    paint(PRESSED + since, Math.max(.001, (now - last) / 1000), now + passed);
    played.push({ since, after: now - last, took: performance.now() - before, waits: waits() });
    last = now;
  }
}

window.stage = { open, show, play };
document.title = 'ready';
