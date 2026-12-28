import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, runPromise } from '@daoyuan/effect-kit/run';
import type { Point } from '@daoyuan/world-map/atlas';
import { atPass, PASS } from '../../src/ui/art/caravan';
import { atSpan } from '../../src/ui/art/cranes';
import { isTarget, TARGETS, type TargetId } from '../../src/ui/art/encounters';
import { FILMS } from '../../src/ui/art/films';
import { middleOf } from '../../src/ui/art/ground';
import { closestAt } from '../../src/ui/art/index';
import { changedBy, CHANGING, landAfter, landOf } from '../../src/ui/art/lands';
import { HOLLOW, MARKET } from '../../src/ui/art/market';
import { REFLECTIONS } from '../../src/ui/art/moons';
import { PEAK_ROOT } from '../../src/ui/art/peak';
import { RABBIT } from '../../src/ui/art/rabbit';
import { FINEST_LEVEL, scaleOf } from '../../src/ui/art/scroll';
import { atBridge, BRIDGE } from '../../src/ui/art/wedding';
import { shotFor } from '../../src/ui/life/course';
import { cranesAt } from '../../src/ui/life/cranes';
import { STAR } from '../../src/ui/life/dunes';
import { LANDING } from '../../src/ui/life/ferry';
import { BANK, FLOAT } from '../../src/ui/life/fishing';
import { CLIFF } from '../../src/ui/life/footprints';
import { WATERS } from '../../src/ui/life/kun';
import { PASS as SAND_PASS } from '../../src/ui/life/skiff';
import { GROVE } from '../../src/ui/life/tails';
import { weddingAt } from '../../src/ui/life/wedding';
import { along, smooth } from '../../src/ui/math';
import type { Answer, Asked } from '../../src/ui/render/bitmap';
import type { Encounter } from '../../src/ui/render/encounter';
import { createEncounters, type Encounters } from '../../src/ui/render/encounters';
import { groundOf, type Moment, type View } from '../../src/ui/render/look';
import { createPainting, type Painting } from '../../src/ui/render/painting';
import { openWebgl } from '../../src/ui/render/webgl/device';
import { openWebgpu } from '../../src/ui/render/webgpu/device';
import { requestGpu } from '../../src/ui/render/webgpu/request';
import type { Drawn, Hand, Played, Setting } from './setting';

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
window.Worker = class extends Worker {
  constructor(url: string | URL, options?: WorkerOptions) {
    super(url, options);
    this.addEventListener('message', ({ data }: MessageEvent<Answer>) => { pictures.delete(data.id); });
  }
  override postMessage(asked: Asked) {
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
let active: TargetId | undefined;
let cast: Encounters;
let initial = changedBy([]);
const encounterAt = (id: TargetId): Encounter => cast[id];
/** The page's own time goes with the scene's clock, so that all that fades and eases does so at its pace. */
let ahead = 0;

const dragAt = (t: number) => smooth((t - .28) / .42) - smooth((t - 1.06) / .38);
/** Whether a frame is the one that comes to a moment. */
const comesTo = (moment: number, seconds: number) => since >= moment && since - seconds < moment;
/** How long the fish has been at the float. */
let biting = 0;

/** How it stands with a wonder just now: which lands have changed, and when it was woken. As on the map it goes on when it is pressed while it is awake, and its land has changed once it sleeps again. */
function standing(wonder: TargetId, own: Setting) {
  let changed = initial;
  let woken = landOf(changed, wonder) === 'changed';
  let begun: number | undefined;
  const { course } = encounterAt(wonder);
  if (!course) return { changed, begun, shot: undefined };
  for (const at of [0, ...('again' in own && own.again ? own.again : []), Infinity]) {
    if (begun !== undefined && Math.min(at, since) >= begun + course.lasts(landOf(changed, wonder))) {
      changed = landAfter(changed, wonder);
      woken = true;
      begun = undefined;
    }
    if (at > since) break;
    begun ??= at;
  }
  return { changed, begun, shot: shotFor(course, woken) };
}
/** Where the pointer is on its way, if it has come yet. Without a way it stays where it presses. */
function handAt(wonder: TargetId, { hand, way }: Hand, at: number): Point | null {
  if (!way) return hand ?? middleOf(TARGETS[wonder].bounds);
  return at < way[0][0] ? null : [along(way.map(([then, to]) => [then, to]), at), along(way.map(([then, , to]) => [then, to]), at)];
}

function viewAt(stage: Setting): View {
  if (stage.wonder === 'map') return stage.view;
  const { wonder, width, height, ratio, view } = stage;
  if (view) return view;
  const closest = (at: Point) => closestAt(initial, at) / ratio;
  if (wonder === 'footprints') return { east: CLIFF[0] + 91, north: CLIFF[1], scale: closest(CLIFF) };
  if (wonder === 'caravan') return { east: PASS[0] - 3, north: PASS[1] + 1.4, scale: Math.min(width / 62, closest(PASS)) };
  if (wonder === 'peak') return { east: -540, north: -253, scale: Math.min(width / 142, height / 82, closest(PEAK_ROOT)) };
  if (wonder === 'cranes') return { east: -29, north: -1116, scale: Math.min(width / 66, height / 40, closest([-29, -1116])) };
  if (wonder === 'fishing') return { east: BANK[0] + 6, north: BANK[1] + 1.4, scale: closest(BANK) };
  if (wonder === 'skiff') return { east: SAND_PASS[0], north: SAND_PASS[1] + 16, scale: closest(SAND_PASS) };
  if (wonder === 'ferry') return { east: LANDING[0] - 9, north: LANDING[1] - 4, scale: Math.min(width / 56, height / 36, closest(LANDING)) };
  if (wonder === 'dunes') return { east: STAR[0], north: STAR[1] + 12, scale: Math.min(width / 128, height / 66) };
  if (wonder === 'tails') return { east: GROVE[0], north: GROVE[1] + 21, scale: Math.min(width / 146, height / 88) };
  if (wonder === 'rabbit') return { east: RABBIT.feet[0], north: RABBIT.feet[1] + 9, scale: Math.min(closest(RABBIT.feet), height / 28) };
  /** What the camera goes to the first time, and else the wonder itself, from as close as a reader comes. */
  const seen = (of: TargetId) => {
    const { bounds } = TARGETS[of];
    const { begun = 0, changed, shot } = standing(of, stage);
    const goes = shot && since - begun >= shot.times[0] && since - begun < shot.times[3];
    return { shown: goes ? shot.view(since - begun, width / height).bounds : bounds, most: closestAt(landAfter(changed, of), middleOf(bounds), shot?.paint) / ratio };
  };
  const { shown, most } = wonder === 'market' ? { shown: MARKET, most: scaleOf(FINEST_LEVEL) / ratio } : wonder === 'wedding' ? { shown: BRIDGE, most: Infinity } : seen(wonder);
  const [west, south, east, north] = shown;
  const [x, y] = middleOf(shown);
  return { east: x, north: y, scale: Math.min(width / (east - west), height / (north - south), most) };
}

/** Watch the first flinch, leave, then come back for three quick taps. */
function reaction(stage: Setting, at: number): Pick<Moment, 'pointed' | 'pointer' | 'awake' | 'pressed' | 'changed'> {
  const { wonder } = stage;
  const nothing = { pointer: null, pressed: {}, changed: initial };
  if (wonder === 'map' || !isTarget(wonder)) return { ...nothing, pointed: wonder === 'ferry' && at >= 5 && at < 6 ? wonder : null, awake: {} };
  if (wonder !== 'rabbit') {
    const { changed, begun } = standing(wonder, stage);
    const pointer = stage.way || at < 0 ? handAt(wonder, stage, at) : null;
    const pressed = begun === undefined ? null : handAt(wonder, stage, begun);
    return { changed, pointed: pointer && wonder, pointer, awake: begun === undefined ? {} : { [wonder]: at - begun }, pressed: pressed ? { [wonder]: pressed } : {} };
  }
  if (at < 0) return { ...nothing, pointed: wonder, awake: {} };
  const t = at < 4.4 ? at : at - 4.4;
  const rabbit = cast.rabbit;
  rabbit.press({});
  if (at < 4.4) rabbit.course.update(1.5, true);
  else for (const tap of [.53, 1.07]) if (t >= tap) rabbit.press({ since: tap });
  return { ...nothing, pointed: at < 1.5 ? 'rabbit' : null, awake: t < rabbit.course.lasts() ? { rabbit: t } : {} };
}

/** Paints what there is just now. Without a way the pointer is on the wonder until that is pressed. */
function paint(seconds: number, now: number) {
  if (!setting || !painting) throw new Error('Nothing is open yet');
  const { wonder, width, height, ratio } = setting;
  const ambient = !isTarget(wonder) && wonder !== 'market';
  let view = viewAt(setting);
  let pan: Moment['pan'] = [0, 0];
  let moving = false;
  if (wonder === 'footprints') {
    // Let the first step wait until the stage has settled. Follow the trail over the lip, then fit both ends on a phone.
    const west = smooth((since - 7.17) / 2.35);
    const back = width < height ? smooth((since - 10.2) / 1.65) : 0;
    const x = 147 * west - 47 * back;
    const y = 13 * west + 15 * back;
    moving = since < 0 || (west > 0 && west < 1) || (back > 0 && back < 1);
    pan = [x * view.scale, -y * view.scale];
    view = { ...view, east: view.east - x, north: view.north + y };
  }
  const clock = PRESSED + (ambient ? Math.max(0, since) : since);
  const { hands } = painting;
  const tap = (spot: Point) => {
    const figure = hands.under(spot, 2 / view.scale);
    if (!figure?.tap) throw new Error(`Nothing at ${wonder} takes the tap at ${since.toFixed(2)} seconds`);
    figure.tap(clock);
  };
  const brush = (spot: Point) => { hands.brush({ at: [spot[0] * view.scale, -spot[1] * view.scale], spot, scale: view.scale, ratio, held: false, clock }); };
  if (wonder === 'peak') {
    const before = dragAt(since - seconds);
    const pull = dragAt(since);
    const distance = 21 * view.scale;
    const dx = (before - pull) * distance;
    const slope = .18;
    if (dx) hands.drag({ first: before === 0 || before === 1, by: [dx, -dx * slope], ground: groundOf(view, setting), scale: view.scale, ratio, clock });
    if (comesTo(3, seconds)) tap(PEAK_ROOT);
    pan = [-distance * pull, -distance * pull * slope];
    moving = pull !== dragAt(since - .15);
    view = { ...view, east: view.east - pan[0] / view.scale, north: view.north - pan[1] / view.scale };
  }
  // A hand approaches the market at zero and moves away a second later.
  if (wonder === 'market' && since >= 0 && since <= 1) hands.approach(HOLLOW, clock);
  if (wonder === 'caravan' && comesTo(5.1, seconds)) tap(atPass(698, 511));
  if (wonder === 'wedding' && comesTo(5, seconds)) {
    const { chair: [x, y] } = weddingAt(since);
    tap(atBridge(x, y - 30));
  }
  if (wonder === 'cranes' && comesTo(7.6, seconds)) tap(atSpan(...cranesAt(since).lead.on(12)));
  if (wonder === 'ferry' && comesTo(6, seconds)) tap([-324.55, -2170.5]);
  if (wonder === 'fishing') {
    // Strike once a bite has gone on for a while, over and over, to see what comes out.
    const float: Point = [BANK[0] + FLOAT[0], BANK[1] + FLOAT[1]];
    biting = hands.under(float, 1)?.tap ? biting + seconds : 0;
    if (since > 0 && biting > .3) tap(float);
  }
  if (wonder === 'dunes') {
    const along = since - 1;
    if (Math.abs(along) <= .24) {
      const x = along * 170;
      brush([STAR[0] + x, STAR[1] + x * .23 - 1.6 * Math.sin(x / 12)]);
    } else hands.lift();
  }
  // Approach from above as the bow crosses the notch.
  if (wonder === 'skiff' && since >= 10.5 && since < 11.5) hands.approach([SAND_PASS[0], SAND_PASS[1] + 48 - 48 * (since - 10.5)], clock);
  if (wonder === 'tails') {
    // Cross the fan, hold still, then draw the other way once it has sunk below the trees.
    const late = since > 10;
    const along = late ? (since - 11) / 2 : (since - 4.5) / 1.6;
    if (along >= 0 && along <= 1) {
      const x = late ? 38 - 85 * along : -52 + 88 * along;
      brush([GROVE[0] + x, GROVE[1] + 21 - .15 * x + 7 * Math.sin(along * 6.28)]);
    } else hands.lift();
  }
  const response = reaction(setting, since);
  active = isTarget(wonder) && response.awake[wonder] !== undefined ? wonder : undefined;
  return painting.draw(view, {
    now, seconds, clock, pan, held: false,
    ...response, unnamed: false, chosen: new Set(),
    stage: { width, height }, moving, passing: false,
    signage: { signs: [], grown: -1, mini: false, small: false, told: null },
  } satisfies Moment);
}
/** Whether what the wonder takes has not come yet. */
const isLate = () => waits() || (active !== undefined && painting?.pace(active) !== 'goes');

/** The pointer as an arrow, in CSS pixels from its tip. */
const ARROW = [[0, 0], [0, 25], [6, 19.5], [10, 29], [14, 27.2], [10, 18], [18, 17.5]] as const;
/** For so many seconds it is seen to press. */
const PRESSES = .13;
/** Draws the pointer over a picture, for on its way one has to see what it does. */
function drawPointer(on: CanvasRenderingContext2D, own: Setting) {
  if (own.wonder === 'map' || !isTarget(own.wonder) || !own.way) return;
  const at = handAt(own.wonder, own, since);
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
  cast = createEncounters();
  const own = CHANGING.find((id) => id === wanted.wonder);
  initial = changedBy(wanted.changed ? (own ? [own] : CHANGING) : []);
  // For the lake, show the last stroke and the leap it brings.
  if (wanted.wonder === 'moons') {
    for (let i = 1; i < REFLECTIONS.length - 1; i++) cast.moons.course.end(cast.moons.course.lasts(), true);
  }
  since = wanted.wonder === 'ape' ? -9 : wanted.wonder === 'rabbit' ? -4 : -1;
  // A pointer on its way comes a second later, so that one sees how it is answered.
  if ('way' in wanted && wanted.way) since = Math.min(since, wanted.way[0][0] - 1);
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
      painting = createPainting(device, life, false, cast);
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
