import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';
import * as Effect from 'effect/Effect';
import { stayResumed, type Stay } from '../life/stay';
import { sendBitmap } from '../render/bitmap';
import { carryOut, receiveReport, sending, type Beginning, type Call, type Choice, type Orders, type Reports, type WorkerBeginning } from './contract';
import { listenToGestures } from './gestures';
import { createLegend, type Sayings } from './legend';
import { createLetters, type Named } from './letters';
import { atRest, cornerOf, isGrowing, overlaysOf, sizeOf } from './overlays';
import { watchScreen } from './screen';

/** The most pixels of the canvas to a CSS pixel on what is held in the hand, whose own are too small to be told apart. */
const MOST_IN_HAND = 2;
/** The most pixels of a letter to a CSS pixel: all names lie on one sheet, which grows with the square of it. */
const MOST_OF_LETTERS = 4;
/** After so long out of sight the map gives its memory back. Who only looks at another page for a moment does not make it begin anew. */
const DOZES_AFTER = '10 seconds';

export type Scene = Pick<Orders, 'inspect' | 'heed' | 'visit' | 'seek' | 'release' | 'ascend' | 'zoom' | 'approach' | 'hover' | 'point' | 'press' | 'touch' | 'beckon'> & Readonly<{
  /** Goes along with the stage as it sets out for a new size, or as something new lies over it. */
  arrange(): void;
  /** What the login says in the reader's language. */
  say(sayings: Sayings): void;
  close(): void;
}>;

/** Runs the map on a thread of its own. */
function runAside(start: WorkerBeginning, reports: Reports, life: Lifetime): Orders {
  const worker = life.acquire(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'world-map' }), (made) => { made.terminate(); });
  let begun = false;
  life.listen<MessageEvent<unknown>>(worker, 'message', ({ data }) => {
    receiveReport(reports, data);
    begun = true;
  });
  // An error of a map that runs is one of the page as well, which reports it.
  life.listen(worker, 'error', () => { if (!begun) reports.onBare([]); });
  worker.postMessage(start, [start.canvas]);
  return sending((call) => {
    if (call[0] === 'letter' || call[0] === 'legend') sendBitmap(worker, call, call[1].sheet);
    else if (call[0] === 'inspect') worker.postMessage(call, [call[1]]);
    else worker.postMessage(call);
  });
}

/** Runs the map on the page's own thread. */
function runHere(beginning: Beginning, reports: Reports, life: Lifetime): Orders {
  let orders: Orders | undefined;
  const early: Call<Orders>[] = [];
  life.await(Effect.tryPromise(() => import('./map')), (outcome) => {
    if (outcome.kind === 'failed') {
      // Nobody is held to a map that cannot be had.
      reports.onStay('free');
      throw outcome.error;
    }
    orders = outcome.value.runMap(beginning, reports, life);
    for (const call of early) carryOut(orders, call);
    early.length = 0;
  });
  return sending((call) => {
    if (orders) carryOut(orders, call);
    else early.push(call);
  });
}

/**
 * The page's side of the map. It gives the map a canvas and tells it what only the page knows: its layout, the letters of the names, and
 * what the reader does. The map runs beside the page, or on its thread where the browser cannot draw beside it. The stage holds a button for
 * each place (`data-mark`) and land (`data-land`), and one for the rift (`data-rift`), which React renders. They are brought to where the map shows them.
 */
export function createScene(stage: HTMLElement, { onReady, onPress, onSight, onStay, onFind, onShowing }: Pick<Reports, 'onReady' | 'onPress' | 'onSight' | 'onStay' | 'onFind' | 'onShowing'>, { runner = liveRunner }: Readonly<{ runner?: EffectRunner }> = {}): Scene {
  const life = createLifetime(runner);
  const still = prefersReducedMotion();
  const inHand = window.matchMedia('(pointer: coarse)').matches;
  /** It changes as the reader zooms the page or takes the window to another screen. */
  const ratioNow = () => Math.min(inHand ? MOST_IN_HAND : Infinity, window.devicePixelRatio || 1);
  const host = stage.parentElement ?? stage;
  const buttons = [...stage.querySelectorAll<HTMLElement>('[data-mark], [data-land]')].map((button) => {
    const { mark, land = '' } = button.dataset;
    return { button, id: mark ?? land, kind: mark === undefined ? 'land' as const : 'place' as const, label: button.querySelector<HTMLElement>('[data-name]') ?? button };
  }).sort((a, b) => a.kind.localeCompare(b.kind));
  const rift = stage.querySelector<HTMLElement>('[data-rift]');

  let run: Lifetime | undefined;
  let canvas: HTMLCanvasElement;
  let orders: Orders;
  let choice: Choice | undefined;
  /** The location the view was last sent to. */
  let goal: string | null = null;
  const letters = createLetters(life, (lettering) => { orders.letter(lettering); });
  const legend = createLegend(life, (written) => { orders.legend(written); });
  let sayings: Sayings | undefined;
  /** How the reader stands with the login, and whether they have come near the rift: only then is it written what that says. */
  let [stay, near]: [Stay, boolean] = ['free', false];
  /** The login fills the screen, whatever the stage has now. */
  const inscribe = () => {
    if (!near || !sayings) return;
    const faces = { plain: getComputedStyle(stage).getPropertyValue('--font-sans') || 'sans-serif', serif: getComputedStyle(buttons[0]?.label ?? stage).fontFamily };
    legend.write(sayings, faces, Math.round(Math.min(window.innerWidth, window.innerHeight) * ratioNow()));
  };

  const arrange = () => {
    const { width, height } = sizeOf(stage);
    if (width === 0 || height === 0) return;
    const ratio = ratioNow();
    const { found: { corner, ...found }, course } = atRest(host, () => ({ size: sizeOf(stage), overlays: overlaysOf(stage), corner: cornerOf(stage) }));
    canvas.style.scale = String(1 / ratio);
    // Between two pixels of the screen each of its own would be spread over both.
    canvas.style.translate = corner.map((edge) => `${Math.round(edge * ratio) / ratio - edge}px`).join(' ');
    const names = buttons.map(({ id, kind, label }): Named => ({ id, kind, element: label, size: { width: label.offsetWidth, height: label.offsetHeight } }));
    orders.arrange({ ...found, ratio, course, labels: new Map(names.map(({ id, size }) => [id, size])) });
    letters.write(names, Math.min(MOST_OF_LETTERS, ratio));
    inscribe();
  };
  const reports: Reports = {
    onReady, onPress, onFind, onShowing,
    onSight(sight) {
      if (sight.rift && !near) {
        near = true;
        inscribe();
      }
      onSight(sight);
    },
    onStay(next) {
      stay = next;
      // Every login ends on the view with which the map opens, whatever that was sent to before.
      goal = null;
      onStay(next);
    },
    // The map then takes a new size at once as well, instead of painting every step on the way.
    onStill: (nothingMoves) => { host.toggleAttribute('data-still', nothingMoves); },
    onBare: () => {
      stage.toggleAttribute('data-bare', true);
      orders.strand();
    },
    onSpots: (spots) => {
      const way = spots.get('link');
      if (rift && way) {
        rift.toggleAttribute('data-away', !way.present);
        rift.style.transform = `translate(${way.x}px, ${way.y}px)`;
      }
      for (const { button, id } of buttons) {
        const spot = spots.get(id);
        if (!spot) continue;
        button.toggleAttribute('data-away', !spot.present);
        button.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
        button.style.setProperty('--dx', `${spot.offset}px`);
        button.toggleAttribute('data-nameless', !spot.named);
      }
    },
    onOpen: (open) => { stage.toggleAttribute('data-over', open); },
  };
  /** A worker without graphics hands back the list of started encounters, even if empty, to retry once on the page. */
  function begin(fallbackWoken?: Beginning['fallbackWoken']) {
    run?.close();
    run = life.child();
    canvas = run.acquire(() => {
      const made = document.createElement('canvas');
      made.setAttribute('aria-hidden', 'true');
      stage.prepend(made);
      return made;
    }, (made) => { made.remove(); });
    orders = fallbackWoken === undefined && 'transferControlToOffscreen' in canvas
      ? runAside({ canvas: canvas.transferControlToOffscreen(), still }, { ...reports, onBare: begin }, run)
      : runHere({ canvas, still, fallbackWoken, stay: stayResumed(stay) }, reports, run);
    if (stay !== stayResumed(stay)) reports.onStay(stayResumed(stay));
    // Nor does a shot go on there.
    if (fallbackWoken !== undefined) reports.onShowing(false);
    if (choice) orders.heed(choice);
    letters.forget();
    legend.forget();
    arrange();
    if (goal !== null) orders.visit(goal);
  }
  begin();

  const observer = life.acquire(() => new ResizeObserver(() => { if (!isGrowing(host)) arrange(); }), (made) => { made.disconnect(); });
  observer.observe(stage);
  // The window may change while the stage is still on its way to fill it.
  life.listen(window, 'resize', arrange);
  watchScreen(life, arrange);
  const away = life.slot();
  life.listen(document, 'visibilitychange', () => {
    if (document.hidden) away.arm(DOZES_AFTER, () => { orders.doze(); });
    else away.clear();
  });
  // The orders may go to another map later.
  const asked = sending<Orders>((call) => { carryOut(orders, call); });
  listenToGestures(stage, asked, life);

  const { ascend, zoom, approach, hover, point, press, touch, beckon } = asked;
  return {
    inspect: asked.inspect, ascend, zoom, approach, hover, point, press, touch, beckon, arrange,
    say(next) {
      sayings = next;
      inscribe();
    },
    heed(next) {
      choice = next;
      orders.heed(next);
    },
    visit(id) {
      goal = id;
      arrange();
      orders.visit(id);
    },
    seek(id) {
      goal = null;
      orders.seek(id);
    },
    release() {
      goal = null;
      orders.release();
      arrange();
    },
    close: () => { life.close(); },
  };
}
