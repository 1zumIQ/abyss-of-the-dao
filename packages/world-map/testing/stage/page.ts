import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, runPromise } from '@daoyuan/effect-kit/run';
import type { Land } from '../../src/ui/art/deer';
import { FILMS } from '../../src/ui/art/films';
import { WONDERS, type WonderId } from '../../src/ui/art/wonders';
import { WATERS } from '../../src/ui/life/kun';
import { COURSES, shotAt } from '../../src/ui/life/wonders';
import type { Moment, View } from '../../src/ui/render/look';
import { createPainting, type Painting } from '../../src/ui/render/painting';
import { openWebgl } from '../../src/ui/render/webgl/device';
import { openWebgpu } from '../../src/ui/render/webgpu/device';
import { requestGpu } from '../../src/ui/render/webgpu/request';

type Drawn = Readonly<Record<keyof typeof WATERS, Readonly<Record<number, string>>>>;
/**
 * A stage and the wonder that is pressed on it, on the land as the deer left it. Without a view the camera goes with the wonder. `drawn` has the pictures of the sea of the Kun as they were drawn, by their numbers: then these are
 * shown, and not the packed films.
 */
export type Setting = Readonly<{ wonder: WonderId; land: Land; width: number; height: number; ratio: number; webgl: boolean; drawn?: Drawn; view?: View }>;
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
/** A picture of the sea of the Kun as it was drawn. Where there is none it is empty. */
async function drawnOf(drawn: Drawn, film: keyof typeof WATERS, number: number) {
  const { size: [codedWidth, codedHeight] } = FILMS[film];
  const pixels = new Uint8Array(codedWidth * codedHeight * 4);
  const file = drawn[film][number];
  if (file) (await (await fetch(`/@fs${file}`)).bytes()).forEach((byte, at) => { pixels[Math.floor(at / 3) * 4 + at % 3] = byte; });
  return new VideoFrame(pixels, { format: 'RGBX', codedWidth, codedHeight, timestamp: number });
}
if (typeof VideoDecoder !== 'undefined') {
  window.VideoDecoder = class extends VideoDecoder {
    private readonly own = { asked: 0, come: 0 };
    private readonly output: VideoFrameOutputCallback;
    /** The pictures as they were drawn that have come before the one that is next. */
    private readonly early = new Map<number, VideoFrame>();
    private readonly film = since < WATERS['kun-dive'] - 1 ? 'kun-breach' : 'kun-dive';
    constructor({ output, error }: VideoDecoderInit) {
      const counts = (picture: VideoFrame) => { this.own.come += 1; output(picture); };
      super({ output: counts, error });
      this.output = counts;
      decoders.add(this.own);
    }
    override decode(chunk: EncodedVideoChunk) {
      this.own.asked += 1;
      if (!setting?.drawn) {
        super.decode(chunk);
        return;
      }
      void drawnOf(setting.drawn, this.film, chunk.timestamp).then((picture) => {
        this.early.set(picture.timestamp, picture);
        for (let next = this.early.get(this.own.come); next; next = this.early.get(this.own.come)) {
          this.early.delete(next.timestamp);
          this.output(next);
        }
      });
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

function viewAt({ wonder, land, width, height, view }: Setting): View {
  if (view) return view;
  const [west, south, east, north] = (shotAt(COURSES[wonder], Math.max(0, since), land, width / height) ?? WONDERS[wonder]).bounds;
  return { east: (west + east) / 2, north: (south + north) / 2, scale: Math.min(width / (east - west), height / (north - south)) };
}

/** Paints what there is just now. Before the press the pointer is on the wonder. */
function paint(seconds: number, now: number) {
  if (!setting || !painting) throw new Error('Nothing is open yet');
  const { wonder, land, width, height } = setting;
  return painting.draw(viewAt(setting), {
    now, seconds, clock: PRESSED + since, pan: [0, 0], pointed: since < 0 ? wonder : null, awake: since < 0 ? {} : { [wonder]: since }, unnamed: false, land, chosen: new Set(),
    stage: { width, height }, moving: false, passing: false,
    signage: { signs: [], grown: -1, mini: false, small: false, told: null },
  } satisfies Moment);
}
/** Whether what the wonder takes has not come yet. */
const isLate = () => waits() || (setting !== undefined && since >= 0 && painting?.pace(setting.wonder) !== 'goes');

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
    const next = Math.min(until, since < 0 ? 0 : since + STEP);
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
  if (!canvas) throw new Error('Nothing is open yet');
  // Read in the same task, for a browser empties the canvas after it.
  const picture = document.createElement('canvas');
  [picture.width, picture.height] = [canvas.width, canvas.height];
  picture.getContext('2d')?.drawImage(canvas, 0, 0);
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
