import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, runPromise } from '@daoyuan/effect-kit/run';
import { isTarget } from '../../src/ui/art/encounters';
import { FILMS } from '../../src/ui/art/films';
import { WATERS } from '../../src/ui/life/kun';
import { createPainting, type Painting } from '../../src/ui/render/painting';
import { drawLegend, lettersFor } from '../../src/ui/stage/legend';
import { sayingsOf } from '../../src/ui/messages';
import { openWebgl } from '../../src/ui/render/webgl/device';
import { openWebgpu } from '../../src/ui/render/webgpu/device';
import { requestGpu } from '../../src/ui/render/webgpu/request';
import '@daoyuan/ui/fonts.css';
import { createSequence, handAt, STEP } from './sequence';
import type { Drawn, Played, Setting } from './setting';

declare global {
  interface Window {
    stage: Readonly<{ open: typeof open; show: typeof show; play: typeof play }>;
  }
}

/** What the painting has asked for and not got: pictures from its workers, and those of films from their decoders. It paints without them, so nothing else would tell. */
const decoders = new Set<{ asked: number; come: number }>();
/** So many pictures of a film a decoder may keep until it is given more. */
const KEPT = 4;
const waits = () => painting?.pending || [...decoders].some(({ asked, come }) => asked - come > KEPT);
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

const frame = () => new Promise<number>((done) => { requestAnimationFrame(done); });
let [setting, painting]: [Setting?, Painting?] = [];
let sequence: ReturnType<typeof createSequence>;
let since = -1;
/** The page's own time goes with the scene's clock, so that all that fades and eases does so at its pace. */
let ahead = 0;

function paint(seconds: number, now: number) {
  if (!painting) throw new Error('Nothing is open yet');
  return sequence.draw(painting, since, seconds, now);
}
/** Whether what the wonder takes has not come yet. */
const isLate = () => waits() || (sequence.active !== undefined && painting?.pace(sequence.active) !== 'goes');

/** The pointer as an arrow, in CSS pixels from its tip. */
const ARROW = [[0, 0], [0, 25], [6, 19.5], [10, 29], [14, 27.2], [10, 18], [18, 17.5]] as const;
/** For so many seconds it is seen to press. */
const PRESSES = .13;
/** Draws the pointer over a picture, for on its way one has to see what it does. */
function drawPointer(on: CanvasRenderingContext2D, own: Setting) {
  if (own.wonder === 'map' || !isTarget(own.wonder) || !own.way) return;
  const at = handAt(own.wonder, own, since);
  if (!at) return;
  const { east, north, scale } = sequence.view;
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
  sequence = createSequence(wanted);
  since = wanted.wonder === 'ape' ? -9 : wanted.wonder === 'rabbit' ? -4 : -1;
  // A pointer on its way comes a second later, so that one sees how it is answered.
  if ('way' in wanted && wanted.way) since = Math.min(since, wanted.way[0][0] - 1);
  const { width, height, ratio, webgl } = wanted;
  if (wanted.wonder === 'link') {
    const [sayings, family] = [sayingsOf(wanted.lang ?? 'zh'), '"Noto Serif SC", "Songti SC", serif'];
    await lettersFor(sayings, family);
    const legend = drawLegend(sayings, family, Math.min(width, height) * ratio);
    sequence.cast.link.inscribe({ ...legend, sheet: legend.sheet && await createImageBitmap(legend.sheet) });
  }
  const canvas = document.body.appendChild(document.createElement('canvas'));
  [canvas.style.width, canvas.style.height] = [`${width}px`, `${height}px`];
  const gpu = webgl ? undefined : await runPromise(requestGpu);
  await new Promise<void>((done, fail) => {
    (gpu ? openWebgpu(gpu) : openWebgl)(canvas, createLifetime(liveRunner), (device, life) => {
      if (!device) {
        fail(new Error('There is no graphics card'));
        return;
      }
      painting = createPainting(device, life, false, sequence.cast);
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
    const next = Math.min(until, since < 0 && !(setting && 'way' in setting && setting.way) ? 0 : since + STEP);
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
    ahead = now + passed;
    paint(Math.max(.001, (now - last) / 1000), ahead);
    played.push({ since, after: now - last, took: performance.now() - before, waits: late });
    last = now;
  }
  return played;
}

window.stage = { open, show, play };
document.title = 'ready';
