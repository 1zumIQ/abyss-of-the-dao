import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';
import * as Effect from 'effect/Effect';
import { changedBy } from '../art/lands';
import { carryOut, receiveReport, sending, type Beginning, type Call, type Choice, type Orders, type Reports, type WorkerBeginning } from './contract';
import { listenToGestures } from './gestures';
import { keepChanged, keptChanged } from './keeping';
import { createLetters, type Named } from './letters';
import { atRest, isGrowing, overlaysOf, sizeOf } from './overlays';

/** The most pixels of the canvas to a CSS pixel. */
const MOST_RATIO = 2;

export type Scene = Pick<Orders, 'heed' | 'visit' | 'release' | 'ascend' | 'zoom' | 'approach' | 'hover' | 'point' | 'press'> & Readonly<{
  /** Goes along with the stage as it sets out for a new size, or as something new lies over it. */
  arrange(): void;
  close(): void;
}>;

/** Runs the map on a thread of its own. `onRefused` hears that it could not begin there. */
function runAside(start: WorkerBeginning, reports: Reports, life: Lifetime, onRefused: () => void): Orders {
  const worker = life.acquire(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'world-map' }), (made) => { made.terminate(); });
  let begun = false;
  life.listen<MessageEvent<unknown>>(worker, 'message', ({ data }) => {
    receiveReport(reports, data);
    begun = true;
  });
  // An error of a map that runs is one of the page as well, which reports it.
  life.listen(worker, 'error', () => { if (!begun) onRefused(); });
  worker.postMessage(start, [start.canvas]);
  return sending((call) => { worker.postMessage(call, call[0] === 'letter' ? [call[1].sheet] : []); });
}

/** Runs the map on the page's own thread. */
function runHere(beginning: Beginning, reports: Reports, life: Lifetime): Orders {
  let orders: Orders | undefined;
  const early: Call<Orders>[] = [];
  life.await(Effect.tryPromise(() => import('./map')), (outcome) => {
    if (outcome.kind === 'failed') throw outcome.error;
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
 * each place (`data-mark`) and land (`data-land`), which React renders. They are brought to where the map shows them.
 */
export function createScene(stage: HTMLElement, { onReady, onPress, onSight }: Pick<Reports, 'onReady' | 'onPress' | 'onSight'>): Scene {
  const life = createLifetime(liveRunner);
  const still = prefersReducedMotion();
  const ratio = Math.min(MOST_RATIO, window.devicePixelRatio || 1);
  const host = stage.parentElement ?? stage;
  const buttons = [...stage.querySelectorAll<HTMLElement>('[data-mark], [data-land]')].map((button) => {
    const { mark, land = '' } = button.dataset;
    return { button, id: mark ?? land, kind: mark === undefined ? 'land' as const : 'place' as const, label: button.querySelector<HTMLElement>('[data-name]') ?? button };
  }).sort((a, b) => a.kind.localeCompare(b.kind));

  let run = life.child();
  /** What is done where there turn out to be no graphics: the map begins again on the page's thread, and if that has none either the buttons show by themselves. */
  let bare: () => void;
  let orders: Orders;
  let choice: Choice | undefined;
  /** The wonders that have changed their land, which this browser remembers. */
  let changed = keptChanged();
  /** The location the view was last sent to. */
  let goal: string | null = null;
  const letters = createLetters(life, (lettering) => { orders.letter(lettering); });

  const arrange = () => {
    const { width, height } = sizeOf(stage);
    if (width === 0 || height === 0) return;
    const { found, course } = atRest(host, () => ({ size: sizeOf(stage), overlays: overlaysOf(stage) }));
    const names = buttons.map(({ id, kind, label }): Named => ({ id, kind, element: label, size: { width: label.offsetWidth, height: label.offsetHeight } }));
    orders.arrange({ ...found, course, labels: new Map(names.map(({ id, size }) => [id, size])) });
    letters.write(names, ratio);
  };
  const reports: Reports = {
    onReady, onPress, onSight,
    // The map then takes a new size at once as well, instead of painting every step on the way.
    onStill: (nothingMoves) => { host.toggleAttribute('data-still', nothingMoves); },
    onBare: () => { bare(); },
    onSpots: (spots) => {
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
    onChanged: (id) => {
      changed = changedBy([...changed, id]);
      keepChanged(id);
    },
  };
  /** Begins on a new canvas, beside the page or `here`. */
  function begin(here: boolean) {
    run.close();
    run = life.child();
    const canvas = run.acquire(() => {
      const made = document.createElement('canvas');
      made.setAttribute('aria-hidden', 'true');
      stage.prepend(made);
      return made;
    }, (made) => { made.remove(); });
    canvas.style.scale = String(1 / ratio);
    bare = here ? () => { stage.toggleAttribute('data-bare', true); } : () => { begin(true); };
    const left = { ratio, still, changed: [...changed] };
    orders = here ? runHere({ canvas, ...left }, reports, run) : runAside({ canvas: canvas.transferControlToOffscreen(), ...left }, reports, run, () => { bare(); });
    if (choice) orders.heed(choice);
    letters.forget();
    arrange();
    if (goal !== null) orders.visit(goal);
  }
  begin(!('transferControlToOffscreen' in HTMLCanvasElement.prototype));

  const observer = life.acquire(() => new ResizeObserver(() => { if (!isGrowing(host)) arrange(); }), (made) => { made.disconnect(); });
  observer.observe(stage);
  // The window may change while the stage is still on its way to fill it.
  life.listen(window, 'resize', arrange);
  // The orders may go to another map later.
  const asked = sending<Orders>((call) => { carryOut(orders, call); });
  listenToGestures(stage, asked, life);

  const { ascend, zoom, approach, hover, point, press } = asked;
  return {
    ascend, zoom, approach, hover, point, press, arrange,
    heed(next) {
      choice = next;
      orders.heed(next);
    },
    visit(id) {
      goal = id;
      arrange();
      orders.visit(id);
    },
    release() {
      goal = null;
      orders.release();
      arrange();
    },
    close: () => { life.close(); },
  };
}
