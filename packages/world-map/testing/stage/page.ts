import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, runPromise } from '@daoyuan/effect-kit/run';
import type { Point } from '@daoyuan/world-map/atlas';
import { changedBy, landOf } from '../../src/ui/art/lands';
import { WONDERS, type WonderId } from '../../src/ui/art/wonders';
import { COURSES, shotAt } from '../../src/ui/life/wonders';
import { along } from '../../src/ui/math';
import type { Moment, View } from '../../src/ui/render/look';
import { createPainting, type Painting } from '../../src/ui/render/painting';
import { openWebgl } from '../../src/ui/render/webgl/device';
import { openWebgpu } from '../../src/ui/render/webgpu/device';
import { requestGpu } from '../../src/ui/render/webgpu/request';

/**
 * A stage and the wonder that is pressed on it, where others or itself may have changed their land. Without a view the camera goes with the wonder. `hand` is the spot on which the pointer rests and presses, if not in the middle of it.
 * With a `way` the pointer goes along that instead, stays, and is seen in the pictures: by seconds after the press, where it is by then. `again` are the seconds at which the reader presses once more.
 */
export type Setting = Readonly<{ wonder: WonderId; changed: readonly WonderId[]; width: number; height: number; ratio: number; webgl: boolean; view?: View; hand?: Point; way?: readonly (readonly [since: number, ...Point])[]; again?: readonly number[] }>;
/** A frame that was played: when it was shown, and in milliseconds how long after the last one and how long it took. */
export type Played = Readonly<{ since: number; after: number; took: number; waits: boolean }>;
declare global {
  interface Window {
    stage: Readonly<{ open: typeof open; show: typeof show; play: typeof play }>;
  }
}

/** What the painting has asked for and not got: pictures from its workers, and those of films from their decoders. It paints without them, so nothing else would tell. */
const pictures = new Set<number>();
const decoders = new Set<{ asked: number; come: number }>();
/** So many pictures of a film a decoder may keep until it is given more. */
const KEPT = 4;
const waits = () => pictures.size > 0 || [...decoders].some(({ asked, come }) => asked - come > KEPT);
type ForPictures = Readonly<{ id: number; url?: string }>;
window.Worker = class extends Worker {
  constructor(url: string | URL, options?: WorkerOptions) {
    super(url, options);
    this.addEventListener('message', ({ data }: MessageEvent<ForPictures>) => { pictures.delete(data.id); });
  }
  override postMessage(asked: ForPictures) {
    if (asked.url === undefined) pictures.delete(asked.id);
    else pictures.add(asked.id);
    super.postMessage(asked);
  }
};
if (typeof VideoDecoder !== 'undefined') {
  window.VideoDecoder = class extends VideoDecoder {
    private readonly own = { asked: 0, come: 0 };
    constructor({ output, error }: VideoDecoderInit) {
      super({ output: (picture) => { this.own.come += 1; output(picture); }, error });
      decoders.add(this.own);
    }
    override decode(chunk: EncodedVideoChunk) {
      this.own.asked += 1;
      super.decode(chunk);
    }
    override close() {
      decoders.delete(this.own);
      super.close();
    }
  };
}

/** What the scene's clock shows when the wonder is pressed. */
const PRESSED = 100;
const STEP = 1 / 60;
const frame = () => new Promise<number>((done) => { requestAnimationFrame(done); });
let [setting, painting]: [Setting?, Painting?] = [];
/** How long ago the wonder was pressed. */
let since = -1;
/** The page's own time goes with the scene's clock, so that all that fades and eases does so at its pace. */
let ahead = 0;

/** How it stands with the wonder just now: which lands have changed, and for how long it has been awake. As on the map it goes on when it is pressed while it is, and its land has changed once it sleeps again. */
function standing({ wonder, changed, again = [] }: Setting) {
  let left = changedBy(changed);
  let begun: number | undefined;
  const { lasts, changes } = COURSES[wonder];
  for (const at of [0, ...again, Infinity]) {
    if (begun !== undefined && Math.min(at, since) >= begun + lasts(landOf(left, wonder))) {
      if (changes) left = changedBy([...left, wonder]);
      begun = undefined;
    }
    if (at > since) break;
    begun ??= at;
  }
  return { changed: left, begun };
}
/** Where the pointer is on its way, if it has come yet. Without a way it stays where it presses. */
function handAt({ wonder, hand, way }: Setting, at: number): Point | null {
  const [west, south, east, north] = WONDERS[wonder].bounds;
  if (!way) return hand ?? [(west + east) / 2, (south + north) / 2];
  return at < way[0][0] ? null : [along(way.map(([then, to]) => [then, to]), at), along(way.map(([then, , to]) => [then, to]), at)];
}

function viewAt(own: Setting): View {
  const { wonder, width, height, view } = own;
  if (view) return view;
  const { changed, begun } = standing(own);
  const [west, south, east, north] = (shotAt(COURSES[wonder], begun === undefined ? 0 : since - begun, landOf(changed, wonder), width / height) ?? WONDERS[wonder]).bounds;
  return { east: (west + east) / 2, north: (south + north) / 2, scale: Math.min(width / (east - west), height / (north - south)) };
}

/** Paints what there is just now. Without a way the pointer is on the wonder until that is pressed. */
function paint(seconds: number, now: number) {
  if (!setting || !painting) throw new Error('Nothing is open yet');
  const { wonder, width, height } = setting;
  const { changed, begun } = standing(setting);
  const pointer = setting.way || since < 0 ? handAt(setting, since) : null;
  const pressed = begun === undefined ? null : handAt(setting, begun);
  return painting.draw(viewAt(setting), {
    now, seconds, clock: PRESSED + since, pan: [0, 0], pointed: pointer && wonder, pointer, awake: begun === undefined ? {} : { [wonder]: since - begun }, pressed: pressed ? { [wonder]: pressed } : {}, unnamed: false, changed, chosen: new Set(),
    stage: { width, height }, moving: false, passing: false,
    signage: { signs: [], grown: -1, mini: false, small: false, told: null },
  } satisfies Moment);
}
/** Whether what the wonder takes has not come yet. */
const isLate = () => waits() || (setting !== undefined && standing(setting).begun !== undefined && painting?.pace(setting.wonder) !== 'goes');

/** The pointer as an arrow, in CSS pixels from its tip. */
const ARROW = [[0, 0], [0, 25], [6, 19.5], [10, 29], [14, 27.2], [10, 18], [18, 17.5]] as const;
/** For so many seconds it is seen to press. */
const PRESSES = .13;
/** Draws the pointer over a picture, for on its way one has to see what it does. */
function drawPointer(on: CanvasRenderingContext2D, own: Setting) {
  const at = own.way && handAt(own, since);
  if (!at) return;
  const { east, north, scale } = viewAt(own);
  const down = [0, ...own.again ?? []].some((press) => since >= press && since < press + PRESSES);
  on.setTransform(own.ratio, 0, 0, own.ratio, (own.width / 2 + (at[0] - east) * scale) * own.ratio, (own.height / 2 - (at[1] - north) * scale) * own.ratio);
  if (down) on.scale(.88, .88);
  const arrow = new Path2D(`M${ARROW.map((corner) => corner.join(' ')).join('L')}Z`);
  Object.assign(on, { fillStyle: '#fff', strokeStyle: '#141414', lineWidth: 1.6, lineJoin: 'round' });
  on.fill(arrow);
  on.stroke(arrow);
}

/** Opens a setting, settled a moment before the wonder is pressed, with the pointer on it. */
async function open(wanted: Setting) {
  setting = wanted;
  const { width, height, ratio, webgl, way } = wanted;
  // A pointer on its way comes a second later, so that one sees how it is answered.
  if (way) since = Math.min(since, way[0][0] - 1);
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
  // Until all is there and has faded in. Only after a while the pointer has not come by chance.
  for (let quiet = 0; quiet < 90;) {
    const shows = paint(STEP, performance.now());
    quiet = shows && !waits() ? quiet + 1 : 0;
    await frame();
  }
  for (let i = 0; i < 180; i += 1) {
    ahead += STEP * 1000;
    paint(STEP, performance.now() + ahead);
    if (i % 8 === 0) await frame();
  }
  ahead += performance.now();
}

/** Goes on to so many seconds after the press, waits for all that is seen there and gives a picture of it. */
async function show(until: number, type: 'image/png' | 'image/jpeg') {
  // Every frame on the way is painted as well, for much of what is seen depends on what was before.
  while (since < until - 1e-6) {
    const next = Math.min(until, since < 0 && !setting?.way ? 0 : since + STEP);
    const seconds = next - since;
    since = next;
    ahead += seconds * 1000;
    paint(seconds, ahead);
    for (let i = 0; i < 2000 && isLate(); i += 1) {
      await new Promise<void>((done) => { setTimeout(done, 3); });
      paint(0, ahead);
    }
  }
  // Once more with all of it, a moment later or the painting would see no reason to.
  ahead += .01;
  since += 1e-5;
  paint(1e-5, ahead);
  const canvas = document.querySelector('canvas');
  if (!canvas || !setting) throw new Error('Nothing is open yet');
  // Read in the same task, for a browser empties the canvas after it.
  const picture = document.createElement('canvas');
  [picture.width, picture.height] = [canvas.width, canvas.height];
  const on = picture.getContext('2d');
  if (!on) throw new Error('There is no canvas to copy the picture to');
  on.drawImage(canvas, 0, 0);
  drawPointer(on, setting);
  return picture.toDataURL(type, .95);
}

/** Plays a stretch at its own pace. As on the map its time stands still while what it takes has not come. */
async function play(from: number, to: number) {
  const played: Played[] = [];
  const begun = await frame();
  /** Time goes on from where it was. */
  const passed = ahead - begun;
  since = from;
  let last = begun;
  while (since < to) {
    const now = await frame();
    const late = isLate();
    if (!late || played.length === 0) since += (now - last) / 1000;
    const before = performance.now();
    paint(Math.max(.001, (now - last) / 1000), now + passed);
    played.push({ since, after: now - last, took: performance.now() - before, waits: late });
    last = now;
  }
  return played;
}

window.stage = { open, show, play };
document.title = 'ready';
