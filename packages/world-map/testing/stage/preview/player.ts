import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { DEFAULT_LOCALE, parseLocale } from '@daoyuan/i18n/core';
import type { Point } from '@daoyuan/world-map/atlas';
import { changesLand } from '../../../src/ui/art/lands';
import { clamp } from '../../../src/ui/math';
import type { Device } from '../../../src/ui/render/device';
import { openGraphics } from '../../../src/ui/render/graphics';
import type { View } from '../../../src/ui/render/look';
import { createPainting } from '../../../src/ui/render/painting';
import { openWebgl } from '../../../src/ui/render/webgl/device';
import type { Legend } from '../../../src/ui/stage/contract';
import { listenToGestures } from '../../../src/ui/stage/gestures';
import { runMap } from '../../../src/ui/stage/map';
import { pointOn } from '../../../src/ui/stage/overlays';
import { pixelsOf } from '../../../src/ui/stage/screen';
import { createStageLegend } from '../legend';
import { createSequence, STEP } from '../sequence';
import type { Scene } from './scenes';

type Phase = 'loading' | 'ready' | 'seeking' | 'waiting' | 'failed' | 'noCodec' | 'still';
export type Frame = {
  phase: Phase; time: number; playing: boolean; view: View; fps: number; backend?: 'WebGPU' | 'WebGL';
  active: boolean; changed: boolean;
};

export const initialFrame = ({ from, home, stage }: Scene): Frame => ({
  phase: 'loading', time: from, playing: false, view: home, fps: 0, active: false, changed: stage.changed,
});

/** Replay motion in order. Some drawings depend on a previous pose, and video decoders only run forward. */
function reel(scene: Scene, device: Device, life: Lifetime, state: Frame, legend?: Legend) {
  const { stage, from } = scene;
  const sequence = createSequence(stage, true);
  if (legend) sequence.cast.link.inscribe(legend);
  const painting = createPainting(device, life, false, sequence.cast, sequence.discover);
  painting.resize(pixelsOf(stage, stage.ratio), { moving: 1, resting: 1 });
  let now = 0;
  let warm = 0;
  state.time = from;
  state.phase = 'loading';
  return (until: number) => {
    // Let the opening veil and arriving tiles settle just before anything is pressed.
    const opening = warm < 24;
    const step = opening || state.phase === 'waiting' ? 0 : Math.min(until - state.time, .08);
    state.time += step;
    now += opening ? 120 : (step || STEP) * 1000;
    const shown = sequence.draw(painting, opening ? state.time - STEP : state.time, opening ? STEP : step, now);
    const pace = sequence.active ? painting.pace(sequence.active) : 'goes';
    state.view = sequence.view;
    if (pace === 'ends') {
      state.phase = sequence.active && !painting.able(sequence.active) ? 'noCodec' : 'failed';
      state.playing = false;
    } else if (!shown || opening) {
      if (shown && pace === 'goes' && !painting.pending) warm++;
      state.phase = 'loading';
    } else if (pace === 'waits' || (!state.playing && painting.pending && state.time === until)) state.phase = 'waiting';
    else state.phase = state.time < until ? 'seeking' : 'ready';
  };
}

/** Use the same map, hit testing and gestures as the gallery. Only the CSS scale of the preview is different. */
function explore(canvas: HTMLCanvasElement, scene: Scene, life: Lifetime, state: Frame, report: (state: Frame) => void) {
  const { stage: { webgl, changed }, id } = scene;
  const fallbackWoken = changed && changesLand(id) ? [id] : [];
  const map = runMap({ canvas, still: false, fallbackWoken }, {
    onReady() { if (state.phase === 'loading') state.phase = 'ready'; },
    onBare() { state.phase = 'failed'; },
    onStill(still) { if (still) state.phase = 'still'; },
    onSight() {}, onSpots() {}, onStay() {}, onFind() {}, onShowing() {}, onPress(place) { map.point(place); },
    onOpen(open) { canvas.style.cursor = open ? 'pointer' : 'grab'; },
  }, life, webgl ? openWebgl : openGraphics);
  let current = scene;
  const resize = (next: Scene) => {
    current = next;
    const { width, height, ratio } = current.stage;
    map.arrange({ size: { width, height }, ratio, labels: new Map(), overlays: { mini: false, tools: [], tale: null, chart: false }, course: null });
  };
  const locate = () => {
    const { home } = current;
    // Zoom once before crossing the edge of the opening view and again at the local paint limit.
    map.zoom(home.scale / map.view.scale, undefined, false);
    map.pan((map.view.east - home.east) * map.view.scale, (home.north - map.view.north) * map.view.scale);
    map.zoom(home.scale / map.view.scale, undefined, false);
  };
  resize(scene);
  locate();
  const units = () => current.stage.width / canvas.getBoundingClientRect().width;
  const scaled = ([x, y]: Point, factor = units()): Point => [x * factor, y * factor];
  listenToGestures(canvas, {
    pan: (x, y, drag) => map.pan(...scaled([x, y]), drag),
    glide: (x, y) => map.glide(...scaled([x, y])),
    zoom: (factor, spot, eased) => map.zoom(factor, spot && scaled(spot), eased),
    grasp: (spot, finger) => map.grasp(scaled(spot), finger),
    loosen: (lifted) => map.loosen(lifted),
  }, life);
  let touch = false;
  for (const event of ['pointerdown', 'pointermove', 'pointerup']) {
    life.listen<PointerEvent>(canvas, event, ({ clientX, clientY, pointerType, buttons, isPrimary }) => {
      touch = pointerType === 'touch';
      const held = buttons === 1 && isPrimary;
      map.hover(held || (!touch && buttons === 0) ? scaled(pointOn(canvas, clientX, clientY)) : null, held || touch);
    });
  }
  life.listen(canvas, 'pointercancel', () => map.hover(null));
  life.listen(canvas, 'pointerleave', () => map.point(null));
  life.listen<MouseEvent>(canvas, 'click', ({ clientX, clientY, detail }) => {
    map.press(scaled(pointOn(canvas, clientX, clientY)), touch, detail);
  });
  return {
    locate, zoom: (by: number) => map.zoom(by), legend: map.legend,
    resize(next: Scene) {
      if (next === current) return;
      resize(next);
      // The hit overlay must move in the same layout pass as the canvas.
      state.view = map.view;
      report({ ...state });
    },
    read() {
      state.view = map.view;
      state.changed = changesLand(id) && map.changed.has(id);
      const elapsed = map.awake[id];
      state.active = elapsed !== undefined;
      state.time = elapsed ?? 0;
    },
  };
}

export function mount(canvas: HTMLCanvasElement, scene: Scene, live: boolean, start: number, play: boolean, report: (state: Frame) => void) {
  const life = createLifetime(liveRunner);
  const state = initialFrame(scene);
  const options = { speed: 1, loop: false };
  let target = start;
  let last = 0;
  let lastReport = 0;
  let counted = 0;
  let frames = 0;
  let frame: number | undefined;
  let snapshot: ((blob: Blob | null) => void) | undefined;
  let rewind: (() => void) | undefined;
  let draw: ReturnType<typeof reel> | undefined;
  let legend: Legend | undefined;
  const map = live ? explore(canvas, scene, life, state, report) : undefined;
  // The gallery's page writes what the login says, anew for every size of the screen. Here nobody else does.
  const write = scene.id === 'link' ? createStageLegend(life, parseLocale(document.documentElement.lang) ?? DEFAULT_LOCALE, (written) => {
    legend = written;
    map?.legend(written);
    rewind?.();
  }) : undefined;
  write?.(scene.stage);
  state.playing = !map && play;
  if (!map) {
    const graphics = scene.stage.webgl ? openWebgl : openGraphics;
    graphics(canvas, life, (device, session) => {
      if (!device) {
        state.phase = 'failed';
        return;
      }
      let visit: Lifetime | undefined;
      rewind = () => {
        visit?.close();
        visit = session.child();
        draw = reel(scene, device, visit, state, legend);
      };
      rewind();
      wake();
    });
  }
  function wake() {
    if (frame === undefined && !life.closed) frame = requestAnimationFrame(advance);
  }
  function seek(time: number, playing = false) {
    target = clamp(time, scene.from, scene.to);
    state.playing = playing;
    wake();
  }
  function tick(seconds: number) {
    if (map) return map.read();
    if (!draw) return;
    if (target < state.time) rewind?.();
    if (state.playing && target === state.time && state.phase === 'ready') {
      target = Math.min(scene.to, state.time + seconds * options.speed);
    }
    // Catch up in short batches so the next pointer event can replace a long seek.
    for (let step = 0; step < 6; step++) {
      draw(target);
      if (state.phase !== 'seeking') break;
    }
    if (state.time >= scene.to && state.playing) {
      if (options.loop) seek(scene.from, true);
      else state.playing = false;
    }
  }
  function advance(now: number) {
    const before = state.phase;
    const playing = state.playing;
    try {
      tick(last ? Math.min((now - last) / 1000, .08) : 0);
      if (snapshot) {
        canvas.toBlob(snapshot);
        snapshot = undefined;
      }
    } catch (error) {
      console.error(error);
      state.phase = 'failed';
    }
    if (state.phase === 'failed' || state.phase === 'noCodec') {
      state.playing = false;
      report({ ...state });
      return;
    }
    if (!state.backend && state.phase !== 'loading') state.backend = canvas.getContext('webgl2') ? 'WebGL' : 'WebGPU';
    if (!counted) counted = now;
    frames++;
    if (now - counted >= 500) {
      state.fps = Math.round(frames * 1000 / (now - counted));
      [frames, counted] = [0, now];
    }
    const idle = !map && !state.playing && state.phase === 'ready' && state.time === target;
    if (idle || before !== state.phase || playing !== state.playing || now - lastReport >= 50) {
      report({ ...state, time: map ? state.time : target });
      lastReport = now;
    }
    last = idle ? 0 : now;
    if (idle) [counted, frames] = [0, 0];
    frame = idle ? undefined : requestAnimationFrame(advance);
  }
  report({ ...state });
  wake();
  life.defer(() => { if (frame !== undefined) cancelAnimationFrame(frame); });
  return {
    options, seek,
    map: map && {
      ...map,
      resize(next: Scene) {
        map.resize(next);
        write?.(next.stage);
      },
    },
    toggle() {
      if (!state.playing && state.time >= scene.to) seek(scene.from, true);
      else state.playing = !state.playing;
      wake();
    },
    capture(done: (blob: Blob | null) => void) { snapshot = done; wake(); },
    close: life.close,
  };
}
