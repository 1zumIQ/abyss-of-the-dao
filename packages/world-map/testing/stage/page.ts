import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, runPromise } from '@daoyuan/effect-kit/run';
import type { Land } from '../../src/ui/art/deer';
import { MARKET } from '../../src/ui/art/market';
import { REFLECTIONS } from '../../src/ui/art/moons';
import { RABBIT } from '../../src/ui/art/rabbit';
import { FINEST_LEVEL, scaleOf } from '../../src/ui/art/scroll';
import { BRIDGE } from '../../src/ui/art/wedding';
import { WONDERS, type WonderId } from '../../src/ui/art/wonders';
import { createDunes, STAR } from '../../src/ui/life/dunes';
import { BANK, castingTime, type Haul, QUIET, SHOAL } from '../../src/ui/life/fishing';
import { FIRST_MOON } from '../../src/ui/life/moons';
import { returnsAt, tease, waiting } from '../../src/ui/life/rabbit';
import { COURSES, shotAt } from '../../src/ui/life/wonders';
import type { Moment, View } from '../../src/ui/render/look';
import { createPainting, type Painting } from '../../src/ui/render/painting';
import { openWebgl } from '../../src/ui/render/webgl/device';
import { openWebgpu } from '../../src/ui/render/webgpu/device';
import { requestGpu } from '../../src/ui/render/webgpu/request';

/** With no press the camera stays at the given view. Otherwise it can follow the wonder. */
export type Setting = Readonly<{ land: Land; width: number; height: number; ratio: number; webgl: boolean }> & (
  Readonly<{ wonder: WonderId | 'market' | 'dunes' | 'wedding' | 'cranes' | 'fishing'; view?: View }> | Readonly<{ wonder: 'map'; view: View }>
);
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
let active: WonderId | undefined;
/** The page's own time goes with the scene's clock, so that all that fades and eases does so at its pace. */
let ahead = 0;

const pressable = (wonder: Setting['wonder']): wonder is WonderId => Object.hasOwn(WONDERS, wonder);
const dunes = createDunes();
/** Tap the second dip on every cast and show each catch once, ending with the two old men. */
const hauls: Haul[] = [];
for (const what of new Set(SHOAL)) {
  const last = hauls[0];
  const at = (last ? last.at + castingTime(last.what) : 0) + 3;
  hauls.unshift({ what, at, bite: 3 - QUIET });
}

function viewAt(stage: Setting): View {
  if (stage.wonder === 'map') return stage.view;
  const { wonder, land, width, height, ratio, view } = stage;
  if (view) return view;
  if (wonder === 'cranes') return { east: -29, north: -1116, scale: Math.min(width / 66, height / 40, 17.4 / ratio) };
  if (wonder === 'fishing') return { east: BANK[0] + 6, north: BANK[1] + 1.4, scale: 17.4 / ratio };
  if (wonder === 'dunes') return { east: STAR[0], north: STAR[1] + 12, scale: Math.min(width / 128, height / 66) };
  if (wonder === 'rabbit') return { east: RABBIT.feet[0], north: RABBIT.feet[1] + 9, scale: Math.min(17.4 / ratio, height / 28) };
  const [west, south, east, north] = wonder === 'market' ? MARKET : wonder === 'wedding' ? BRIDGE
    : (shotAt(COURSES[wonder], Math.max(0, since), land, width / height) ?? WONDERS[wonder]).bounds;
  const scale = Math.min(width / (east - west), height / (north - south));
  return { east: (west + east) / 2, north: (south + north) / 2, scale: wonder === 'market' ? Math.min(scale, scaleOf(FINEST_LEVEL) / ratio) : scale };
}

/** Watch the first flinch, leave, then come back for three quick taps. */
function reaction(wonder: Setting['wonder'], at: number): Pick<Moment, 'pointed' | 'awake' | 'rabbit'> {
  if (!pressable(wonder)) return { pointed: null, awake: {} };
  if (at < 0) return { pointed: wonder, awake: {} };
  if (wonder !== 'rabbit') return { pointed: null, awake: { [wonder]: at } };
  const t = at < 4.4 ? at : at - 4.4;
  let rabbit = tease();
  if (at < 4.4) rabbit = waiting(rabbit, 1.5);
  else for (const tap of [.53, 1.07]) if (t >= tap) rabbit = tease(rabbit, tap);
  return { pointed: at < 1.5 ? 'rabbit' : null, awake: t < returnsAt(rabbit) ? { rabbit: t } : {}, rabbit };
}

/** Paints what there is just now. Before the press the pointer is on the wonder. */
function paint(seconds: number, now: number) {
  if (!setting || !painting) throw new Error('Nothing is open yet');
  const { wonder, land, width, height } = setting;
  const ambient = wonder === 'map' || wonder === 'dunes' || wonder === 'wedding' || wonder === 'cranes';
  const view = viewAt(setting);
  const clock = wonder === 'fishing' ? Math.max(0, since) : PRESSED + (ambient ? Math.max(0, since) : since);
  if (wonder === 'dunes') {
    const along = since - 1;
    if (Math.abs(along) <= .24) {
      const x = along * 170;
      const y = x * .23 - 1.6 * Math.sin(x / 12);
      dunes.move([x * view.scale, -y * view.scale], [STAR[0] + x, STAR[1] + y], view.scale, false, clock);
    } else dunes.leave();
  }
  const response = reaction(wonder, since);
  active = pressable(wonder) && response.awake[wonder] !== undefined ? wonder : undefined;
  return painting.draw(view, {
    now, seconds, clock, pan: [0, 0], dunes: dunes.at(clock, seconds),
    ...response, unnamed: false, land, chosen: new Set(),
    // For the lake, show the last stroke and the leap it brings.
    lake: wonder === 'moons' ? { count: REFLECTIONS.length - 1, struck: 0 } : FIRST_MOON,
    // At the market the hand approaches at zero and moves away a second later.
    unwatched: wonder === 'market' && since >= 0 ? Math.max(0, since - 1) : Infinity,
    curtain: wonder === 'wedding' ? since - 5 : undefined,
    craneTap: wonder === 'cranes' ? since - 7.6 : undefined,
    haul: wonder === 'fishing' ? hauls.find(({ at }) => at <= clock) : undefined,
    stage: { width, height }, moving: false, passing: false,
    signage: { signs: [], grown: -1, mini: false, small: false, told: null },
  } satisfies Moment);
}
/** Whether what the wonder takes has not come yet. */
const isLate = () => waits() || (active !== undefined && painting?.pace(active) !== 'goes');

/** Opens a setting, settled a moment before the wonder is pressed, with the pointer on it. */
async function open(wanted: Setting) {
  setting = wanted;
  since = wanted.wonder === 'rabbit' ? -4 : -1;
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
    ahead = now + passed;
    paint(Math.max(.001, (now - last) / 1000), ahead);
    played.push({ since, after: now - last, took: performance.now() - before, waits: late });
    last = now;
  }
  return played;
}

window.stage = { open, show, play };
document.title = 'ready';
