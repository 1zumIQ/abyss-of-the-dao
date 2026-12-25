'use client';

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import Script from 'next/script';

import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { fork } from '@daoyuan/effect-kit/run';
import type { TimerSlot } from '@daoyuan/effect-kit/lifetime';

/**
 * Full-site preloader shared by the Wiki and Workshop: every top-level document load of either app stays behind
 * one branded overlay until the site is complete, then the finished layout cuts in. Loading skeletons are never
 * what a document load reveals.
 *
 * An inline bootstrap at the start of <body> sets the state attribute on <html> before first paint, so the
 * server-rendered logo and progress bar show on the first painted frame, independent of React. app-entrance.css
 * hides the page behind the preloader while pending, and animates the marked layout regions once the page
 * enters, whether it entered ready or was dismissed by a failure or the timeout.
 *
 * The page is ready when the app has hydrated (the overlay itself reports that), every useAppEntranceReadiness
 * reporter is ready, no AppEntranceHold marker remains in the document, and no web font the laid-out text needs is
 * still loading. Loading placeholders render a hold, so server-rendered fallbacks keep the overlay up even before
 * their own boundary hydrates.
 *
 * Progress counts real tasks, never time. Before hydration the bootstrap counts the script resources the document
 * declares and how many have finished loading (Resource Timing), plus the two known remaining stages. Initial
 * stylesheets load without blocking the preloader and hold the entrance until their styles apply. After
 * hydration this module counts completed resources and hydration, each reporter by its measured fraction (or
 * 0/1), and each hold seen as done once it leaves the document. Stages with unmeasurable pending work (startup,
 * holds, reporters without a measurement) also run a looping light, and every stage shows a localized hint.
 *
 * Attributes on <html> are the single source of truth. The bootstrap owns activation, input guards, resource
 * progress, the timeout and marking the overlay's finished exit; page components only report readiness or render
 * holds.
 */

const APP_ENTRANCE_ATTRIBUTE = 'data-app-entrance';
const APP_ENTRANCE_STAGE_ATTRIBUTE = 'data-app-entrance-stage';
const APP_ENTRANCE_MEASURED_ATTRIBUTE = 'data-app-entrance-measured';
const APP_ENTRANCE_RESOURCES_ATTRIBUTE = 'data-app-entrance-resources';
/**
 * Set once the overlay has faded, so a plain rule removes it from rendering while the components finish entering.
 * An animated display: none would leave WebKit running the overlay's looping descendants indefinitely.
 */
const APP_ENTRANCE_EXITED_ATTRIBUTE = 'data-app-entrance-exited';
/** The overlay's fade in app-entrance.css; its end marks the exit. */
const PRELOADER_EXIT_ANIMATION = 'c-app-preloader-exit';
const APP_ENTRANCE_HOLD_ATTRIBUTE = 'data-app-entrance-hold';
const APP_ENTRANCE_HOLD_SELECTOR = `[${APP_ENTRANCE_HOLD_ATTRIBUTE}]`;
/** Owned by both progress writers; removed with the state attribute when the sequence settles. */
const APP_ENTRANCE_PROGRESS_PROPERTY = '--app-entrance-progress';
const APP_ENTRANCE_PERCENT_PROPERTY = '--app-entrance-percent';
const PROGRESSBAR_SELECTOR = '.c-app-preloader__progress';
/** Initial application scripts and stylesheets contribute their actual network completion to progress. */
const RESOURCE_SELECTOR = 'script[src], link[rel="modulepreload"][href], link[rel="stylesheet"][href]';
/** Hydration and content readiness remain after the declared resources load. */
const PENDING_STAGE_TASKS = 2;
const RESOURCE_POLL_MS = 100;

export type AppEntranceStage = 'resources' | 'startup' | 'content';

/** Initialization that outlasts this window dismisses the overlay onto the page's own loading state. */
export const APP_ENTRANCE_TIMEOUT_MS = 8000;
/** The logo and bar are on the first painted frame; they only settle in over this short window. */
const PRELOADER_APPEAR_MS = 360;
/** The overlay simply fades; the components entering beneath it carry the motion. */
const PRELOADER_EXIT_MS = 220;

/**
 * Each component enters in its own way, chosen for its position, size and role, on one shared timeline that
 * starts once the overlay has mostly faded, so the motion itself is what the reader sees: the main region and
 * its lead first, the list controls opening just behind them, the top bar dropping in, the sidebar sweeping in
 * like a drawer, mobile navigation springing up, framed row groups settling around their cards, the cards rising
 * in a wave, and the floating preview dock docking last. Regions with a child cascade start it after their own
 * motion is under way.
 */
const REGION_TIMINGS = {
  main: { delayMs: 40, durationMs: 420 },
  lead: { delayMs: 100, durationMs: 640 },
  controls: { delayMs: 140, durationMs: 560, cascade: { delayMs: 200, stepMs: 45, durationMs: 500 } },
  topbar: { delayMs: 60, durationMs: 640, cascade: { delayMs: 200, stepMs: 30, durationMs: 460 } },
  sidebar: { delayMs: 120, durationMs: 700, cascade: { delayMs: 260, stepMs: 40, durationMs: 500 } },
  navigation: { delayMs: 140, durationMs: 620, cascade: { delayMs: 320, stepMs: 35, durationMs: 420 } },
  panel: { delayMs: 480, durationMs: 620 },
} as const satisfies Record<string, Readonly<{
  delayMs: number;
  durationMs: number;
  cascade?: Readonly<{ delayMs: number; stepMs: number; durationMs: number }>;
}>>;
/** app-entrance.css indexes at most this many cascading children; later ones share the last step. */
const CASCADE_LIMIT = 8;
/** The longest delay one card's reveal stagger may reach (see revealDelayMs). */
export const REVEAL_STAGGER_CAP_MS = 240;
/** Cards rise in a wave on their owner's reveal stagger, widened by this factor. */
const CARD_DELAY_MS = 140;
const CARD_RISE_MS = 640;
const CARD_STAGGER_FACTOR = 1.5;
const CARD_STAGGER_CAP_MS = REVEAL_STAGGER_CAP_MS * CARD_STAGGER_FACTOR;
/** The gold indicator pill unfurls behind its segment once the capsule carrying it has begun to land. */
const INDICATOR_DELAY_MS = 320;
const INDICATOR_DURATION_MS = 480;
const REDUCED_MOTION_MS = 220;
const SETTLE_MARGIN_MS = 120;

/** The entrance lasts until the slowest region, cascade, card, indicator or overlay fade completes, plus a margin. */
export const APP_ENTRANCE_WINDOW_MS = Math.max(
  PRELOADER_EXIT_MS,
  INDICATOR_DELAY_MS + INDICATOR_DURATION_MS,
  ...Object.values(REGION_TIMINGS).flatMap((timing) => [
    timing.delayMs + timing.durationMs,
    'cascade' in timing
      ? timing.cascade.delayMs + timing.cascade.stepMs * (CASCADE_LIMIT - 1) + timing.cascade.durationMs
      : 0,
  ]),
  CARD_DELAY_MS + CARD_STAGGER_CAP_MS + CARD_RISE_MS,
) + SETTLE_MARGIN_MS;

/** app-entrance.css reads every duration from these properties instead of repeating millisecond literals. */
const APP_ENTRANCE_PROPERTIES: readonly (readonly [string, string])[] = [
  ['--app-entrance-appear', `${PRELOADER_APPEAR_MS}ms`],
  ['--app-entrance-exit', `${PRELOADER_EXIT_MS}ms`],
  ['--app-entrance-card-delay', `${CARD_DELAY_MS}ms`],
  ['--app-entrance-card', `${CARD_RISE_MS}ms`],
  ['--app-entrance-card-stagger', String(CARD_STAGGER_FACTOR)],
  ['--app-entrance-indicator-delay', `${INDICATOR_DELAY_MS}ms`],
  ['--app-entrance-indicator-duration', `${INDICATOR_DURATION_MS}ms`],
  ['--app-entrance-reduced', `${REDUCED_MOTION_MS}ms`],
  ...Object.entries(REGION_TIMINGS).flatMap(([region, timing]) => [
    [`--app-entrance-${region}-delay`, `${timing.delayMs}ms`] as const,
    [`--app-entrance-${region}-duration`, `${timing.durationMs}ms`] as const,
    ...('cascade' in timing ? [
      [`--app-entrance-${region}-cascade-delay`, `${timing.cascade.delayMs}ms`] as const,
      [`--app-entrance-${region}-cascade-step`, `${timing.cascade.stepMs}ms`] as const,
      [`--app-entrance-${region}-cascade-duration`, `${timing.cascade.durationMs}ms`] as const,
    ] : []),
  ]),
];
const APP_ENTRANCE_CLEARED_ATTRIBUTES = [
  APP_ENTRANCE_ATTRIBUTE,
  APP_ENTRANCE_STAGE_ATTRIBUTE,
  APP_ENTRANCE_MEASURED_ATTRIBUTE,
  APP_ENTRANCE_RESOURCES_ATTRIBUTE,
  APP_ENTRANCE_EXITED_ATTRIBUTE,
] as const;
const APP_ENTRANCE_CLEARED_PROPERTIES = [
  ...APP_ENTRANCE_PROPERTIES.map(([property]) => property),
  APP_ENTRANCE_PROGRESS_PROPERTY,
  APP_ENTRANCE_PERCENT_PROPERTY,
];

/** Keys that scroll the hidden document while it waits behind the overlay. */
const SCROLL_KEYS = [' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];

function createBootstrapScript(): string {
  const config = JSON.stringify({
    attribute: APP_ENTRANCE_ATTRIBUTE,
    stageAttribute: APP_ENTRANCE_STAGE_ATTRIBUTE,
    measuredAttribute: APP_ENTRANCE_MEASURED_ATTRIBUTE,
    resourcesAttribute: APP_ENTRANCE_RESOURCES_ATTRIBUTE,
    exitedAttribute: APP_ENTRANCE_EXITED_ATTRIBUTE,
    exitAnimation: PRELOADER_EXIT_ANIMATION,
    clearedAttributes: APP_ENTRANCE_CLEARED_ATTRIBUTES,
    clearedProperties: APP_ENTRANCE_CLEARED_PROPERTIES,
    progressProperty: APP_ENTRANCE_PROGRESS_PROPERTY,
    percentProperty: APP_ENTRANCE_PERCENT_PROPERTY,
    progressbar: PROGRESSBAR_SELECTOR,
    resources: RESOURCE_SELECTOR,
    pendingTasks: PENDING_STAGE_TASKS,
    pollMs: RESOURCE_POLL_MS,
    windowMs: APP_ENTRANCE_WINDOW_MS,
    properties: APP_ENTRANCE_PROPERTIES,
    scrollKeys: SCROLL_KEYS,
    timeoutMs: APP_ENTRANCE_TIMEOUT_MS,
  }).replaceAll('<', '\\u003c');

  return `(function (c) {
  var root = document.documentElement;
  if (window.self !== window.top || root.hasAttribute(c.attribute)) return;
  c.properties.forEach(function (entry) { root.style.setProperty(entry[0], entry[1]); });
  root.setAttribute(c.attribute, 'pending');
  function pending() { return root.getAttribute(c.attribute) === 'pending'; }
  var guarded = ['wheel', 'touchmove', 'keydown'];
  var options = { capture: true, passive: false };
  function block(event) {
    if (event.type === 'keydown' && c.scrollKeys.indexOf(event.key) < 0) return;
    if (pending()) event.preventDefault();
  }
  guarded.forEach(function (type) { window.addEventListener(type, block, options); });
  var observer = new MutationObserver(function () {
    if (pending()) return;
    observer.disconnect();
    guarded.forEach(function (type) { window.removeEventListener(type, block, options); });
  });
  observer.observe(root, { attributes: true, attributeFilter: [c.attribute] });
  var urls = new Set();
  performance.setResourceTimingBufferSize(1000);
  function tick() {
    if (!pending() || root.getAttribute(c.stageAttribute) === 'content') {
      window.clearInterval(poll);
      return;
    }
    document.querySelectorAll(c.resources).forEach(function (node) { urls.add(node.src || node.href); });
    var loaded = new Set(performance.getEntriesByType('resource').map(function (entry) { return entry.name; }));
    var done = 0;
    urls.forEach(function (url) { if (loaded.has(url)) done += 1; });
    var loading = done < urls.size;
    root.setAttribute(c.resourcesAttribute, String(urls.size));
    root.setAttribute(c.stageAttribute, loading ? 'resources' : 'startup');
    root.setAttribute(c.measuredAttribute, loading ? 'true' : 'false');
    var previous = parseFloat(root.style.getPropertyValue(c.progressProperty)) || 0;
    var progress = Math.max(previous, done / (urls.size + c.pendingTasks));
    root.style.setProperty(c.progressProperty, String(progress));
    root.style.setProperty(c.percentProperty, String(Math.round(progress * 100)));
    var bar = document.querySelector(c.progressbar);
    if (bar) bar.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
  }
  var poll = window.setInterval(tick, c.pollMs);
  tick();
  document.addEventListener('DOMContentLoaded', tick);
  function dismiss() {
    if (!pending()) return;
    root.setAttribute(c.attribute, 'dismissed');
    window.setTimeout(function () {
      if (root.getAttribute(c.attribute) !== 'dismissed') return;
      c.clearedAttributes.forEach(function (name) { root.removeAttribute(name); });
      c.clearedProperties.forEach(function (name) { root.style.removeProperty(name); });
    }, c.windowMs);
  }
  function exited(event) {
    if (event.animationName !== c.exitAnimation) return;
    document.removeEventListener('animationend', exited);
    root.setAttribute(c.exitedAttribute, '');
  }
  document.addEventListener('animationend', exited);
  window.setTimeout(dismiss, c.timeoutMs);
  window.addEventListener('pageshow', function (event) { if (event.persisted) dismiss(); });
})(${config});`;
}

/**
 * Render first inside <body>, before any page content. Embedded frames keep their host's loading treatment, so
 * only top-level documents start the preloader.
 */
export function AppEntranceBootstrap() {
  return <script dangerouslySetInnerHTML={{ __html: createBootstrapScript() }} />;
}

/**
 * The preloader's styles, inline in the document for its first paint. Only the
 * server builds define them, and a client component keeps them out of the
 * page's stored RSC payload. The browser's value is empty on purpose:
 * hydration keeps the server's text, and the app stylesheet, which holds the
 * same rules, covers a layout the browser renders itself.
 */
export function AppEntranceStyles() {
  // The builds replace this exact expression. The styles are public, though only server builds define them.
  return <style suppressHydrationWarning dangerouslySetInnerHTML={{ __html: process.env.NEXT_PUBLIC_DAOYUAN_APP_ENTRANCE_CSS ?? '' }} />;
}

/**
 * Run before the head's resource links. The normal stylesheet markup remains the no-JavaScript path; only an
 * active top-level preloader defers initial styles, and its existing hold contract keeps the page covered until
 * they apply. Later client navigation keeps React's stylesheet loading behavior.
 */
export function AppEntranceStylesBootstrap() {
  const source = `(function (hold) {
  if (window.self !== window.top || document.readyState !== 'loading') return;
  function defer(link) {
    if (link.tagName !== 'LINK' || !link.relList.contains('stylesheet') || link.media || link.disabled || link.sheet) return;
    link.setAttribute(hold, '');
    function loaded() {
      link.removeEventListener('load', loaded);
      link.removeEventListener('error', loaded);
      link.removeAttribute('media');
      // WebKit applies restored media between animation frames.
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () { link.removeAttribute(hold); });
      });
    }
    link.addEventListener('load', loaded);
    link.addEventListener('error', loaded);
    link.media = 'print';
  }
  function inserted(records) {
    records.forEach(function (record) {
      record.addedNodes.forEach(defer);
    });
  }
  var observer = new MutationObserver(inserted);
  observer.observe(document.head, { childList: true });
  document.addEventListener('readystatechange', function () {
    inserted(observer.takeRecords());
    observer.disconnect();
  }, { once: true });
})(${JSON.stringify(APP_ENTRANCE_HOLD_ATTRIBUTE)});`;

  return (
    <Script
      id="app-entrance-styles"
      strategy="beforeInteractive"
      dangerouslySetInnerHTML={{ __html: source }}
    />
  );
}

/** The site entrance covers or is bringing in the page, so it owns the motion of everything on it. */
export function isAppEntranceActive(): boolean {
  return document.documentElement.hasAttribute(APP_ENTRANCE_ATTRIBUTE);
}

function settle(state: 'entering' | 'dismissed'): void {
  stopObservingHolds();
  const root = document.documentElement;
  root.setAttribute(APP_ENTRANCE_ATTRIBUTE, state);
  // Evaluation runs only while the overlay is mounted, so its slot is set here.
  armSettledClear();
}

/**
 * Clears a settled entrance's document state once its window has passed. An
 * overlay that unmounts within the window clears its slot, so the next overlay
 * to mount re-arms the clear for a state it finds still settled.
 */
function armSettledClear(): void {
  const root = document.documentElement;
  const state = root.getAttribute(APP_ENTRANCE_ATTRIBUTE);
  if (state !== 'entering' && state !== 'dismissed') return;
  clearAfterSettle?.arm(APP_ENTRANCE_WINDOW_MS, () => {
    if (root.getAttribute(APP_ENTRANCE_ATTRIBUTE) !== state) return;
    for (const name of APP_ENTRANCE_CLEARED_ATTRIBUTES) root.removeAttribute(name);
    for (const property of APP_ENTRANCE_CLEARED_PROPERTIES) root.style.removeProperty(property);
  });
}

/** Mirrors the bootstrap's writer: progress never moves backwards while new tasks are discovered. */
function writeProgress(done: number, total: number, stage: AppEntranceStage, measured: boolean): void {
  const root = document.documentElement;
  const previous = Number.parseFloat(root.style.getPropertyValue(APP_ENTRANCE_PROGRESS_PROPERTY)) || 0;
  const next = Math.max(previous, total === 0 ? 1 : Math.min(1, done / total));
  const percent = String(Math.round(next * 100));
  root.setAttribute(APP_ENTRANCE_STAGE_ATTRIBUTE, stage);
  root.setAttribute(APP_ENTRANCE_MEASURED_ATTRIBUTE, String(measured));
  root.style.setProperty(APP_ENTRANCE_PROGRESS_PROPERTY, String(next));
  root.style.setProperty(APP_ENTRANCE_PERCENT_PROPERTY, percent);
  document.querySelector(PROGRESSBAR_SELECTOR)?.setAttribute('aria-valuenow', percent);
}

type Participant = Readonly<{ ready: boolean; failed: boolean; progress: number | null }>;

/** Every mounted reporter on the page; the sequence enters only when all of them are ready. */
const participants = new Map<object, Participant>();
let evaluationQueued = false;
/** The overlay is part of each root layout, so its first effect marks the app as hydrated. */
let hydrated = false;
/** The mounted overlay's timer for clearing the entrance state once its window has passed. */
let clearAfterSettle: TimerSlot | null = null;
/** Streaming swaps fallbacks for content without any reporter changing, so hold removals re-evaluate too. */
let holdObserver: MutationObserver | null = null;
/** Every hold seen while pending; one that left the document is a completed loading task. */
let seenHolds = new WeakSet<Element>();
let seenHoldCount = 0;
/** Set while a document.fonts.ready wait is queued, so repeated evaluations attach one listener. */
let fontsWaiting = false;

/**
 * Web fonts the laid-out text still needs. The page lays out behind the overlay, so the browser has already requested
 * every face (and, for CJK, every unicode-range slice) the first screen uses; revealing before they apply would swap
 * the typeface of text already on screen and move it. The bootstrap's timeout still bounds the wait.
 */
function fontsLoading(): boolean {
  const fonts = typeof document === 'undefined' ? undefined : document.fonts;
  if (!fonts || fonts.status !== 'loading') return false;
  if (!fontsWaiting) {
    fontsWaiting = true;
    fork(Effect.map(awaitPort(fonts.ready), () => {
      fontsWaiting = false;
      queueEvaluation();
    }));
  }
  return true;
}

function observeHolds(): void {
  if (holdObserver !== null) return;
  holdObserver = new MutationObserver(queueEvaluation);
  holdObserver.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [APP_ENTRANCE_HOLD_ATTRIBUTE],
  });
}

function stopObservingHolds(): void {
  holdObserver?.disconnect();
  holdObserver = null;
}

/**
 * Evaluate after the current effect flush, so components that mount together in one commit are judged
 * together. Before hydration only the bootstrap's resource progress and timeout apply.
 */
function evaluate(): void {
  evaluationQueued = false;
  if (document.documentElement.getAttribute(APP_ENTRANCE_ATTRIBUTE) !== 'pending') {
    stopObservingHolds();
    return;
  }
  if (!hydrated) return;
  observeHolds();
  // Keep the bootstrap in charge until the initial styles have applied.
  if (document.head.querySelector(APP_ENTRANCE_HOLD_SELECTOR)) return;
  const states = [...participants.values()];
  if (states.some(({ failed }) => failed)) {
    settle('dismissed');
    return;
  }
  const holds = document.querySelectorAll(APP_ENTRANCE_HOLD_SELECTOR);
  for (const hold of holds) {
    if (seenHolds.has(hold)) continue;
    seenHolds.add(hold);
    seenHoldCount += 1;
  }
  if (holds.length === 0 && states.every(({ ready }) => ready) && !fontsLoading()) {
    writeProgress(1, 1, 'content', true);
    settle('entering');
    return;
  }
  // The initial resources and hydration are done.
  const resources = Number(document.documentElement.getAttribute(APP_ENTRANCE_RESOURCES_ATTRIBUTE)) || 0;
  const reported = states.reduce((sum, state) => sum + (state.ready ? 1 : state.progress ?? 0), 0);
  writeProgress(
    resources + 1 + reported + (seenHoldCount - holds.length),
    resources + 1 + states.length + seenHoldCount,
    'content',
    holds.length === 0 && states.every((state) => state.ready || state.progress !== null),
  );
}

function queueEvaluation(): void {
  if (evaluationQueued) return;
  evaluationQueued = true;
  queueMicrotask(evaluate);
}

export type AppEntranceReadiness = Readonly<{
  /** Essential first-screen content and its interactions are usable. */
  ready: boolean;
  /** The page is showing a failure, error or retry state that the overlay must not hide. */
  failed?: boolean;
  /** Measured completion between 0 and 1, or null when it cannot be measured. */
  progress?: number | null;
}>;

/**
 * Report a component's existing readiness to a pending entrance. Several components may report at once; the
 * sequence enters when all are ready and dismisses as soon as one fails. A measured progress feeds the bar. After
 * the sequence ends, or in a document that never started it, reports have no effect.
 */
export function useAppEntranceReadiness({ ready, failed = false, progress: measured = null }: AppEntranceReadiness): void {
  const [participant] = useState(() => ({}));
  const clamped = measured === null ? null : Math.min(1, Math.max(0, measured));

  useEffect(() => {
    participants.set(participant, { ready, failed, progress: clamped });
    queueEvaluation();
    return () => {
      participants.delete(participant);
      queueEvaluation();
    };
  }, [clamped, failed, participant, ready]);
}

/**
 * Marks a loading placeholder (a route loading state, Suspense fallback or skeleton) as incomplete content. While
 * any hold is in the document, a pending preloader stays up, so a document load never reveals a placeholder.
 * Holds rendered after the preloader ends have no effect.
 */
export function AppEntranceHold() {
  return <span hidden {...{ [APP_ENTRANCE_HOLD_ATTRIBUTE]: '' }} />;
}

/*
 * The Daoyuan (abyss of the Dao) emblem, generated from brush centerlines and width profiles: an ensō for the Dao, open at the top, and
 * a silk thread of light (the Way) that falls through the opening into the abyss, a well of perspective rings lit
 * from its depths. Pens are the centerlines the brush strokes are revealed along.
 */
const MARK_ENSO = 'M71.5 18.6Q73.3 19.7 74.9 20.8Q76.6 21.9 78.3 22.8Q79.9 23.7 81.5 24.8Q83 25.9 84.5 27Q86 28.2 87.3 29.4Q88.7 30.7 89.9 32.2Q91.1 33.6 92.2 35.1Q93.4 36.6 94.5 38.1Q95.6 39.6 96.5 41.2Q97.4 42.9 98 44.6Q98.7 46.4 99.3 48.2Q99.9 50 100.3 51.8Q100.7 53.6 100.8 55.5Q100.9 57.4 100.9 59.3Q101 61.1 101 63Q101 64.9 100.8 66.8Q100.5 68.7 100.1 70.5Q99.6 72.3 99.1 74.2Q98.5 76 97.8 77.7Q97 79.5 96 81.1Q94.9 82.7 93.8 84.2Q92.6 85.7 91.4 87.2Q90.2 88.7 88.8 90Q87.5 91.3 86 92.5Q84.5 93.7 83 94.8Q81.4 95.9 79.8 96.9Q78.1 97.9 76.4 98.6Q74.6 99.3 72.8 99.9Q70.9 100.5 69.1 101Q67.2 101.4 65.3 101.7Q63.4 101.9 61.5 102Q59.5 102 57.6 102Q55.7 102 53.8 101.8Q51.9 101.6 50 101.1Q48.1 100.7 46.2 100.1Q44.4 99.4 42.6 98.7Q40.8 97.9 39.2 96.9Q37.5 96 35.9 94.8Q34.4 93.7 32.9 92.4Q31.4 91.2 30 89.9Q28.6 88.6 27.3 87.1Q26.1 85.6 24.9 84Q23.8 82.4 22.7 80.8Q21.7 79.1 20.9 77.3Q20.1 75.6 19.5 73.7Q18.9 71.8 18.4 69.9Q17.9 68 17.6 66.1Q17.3 64.2 17.2 62.2Q17 60.3 16.9 58.3Q16.7 56.3 16.8 54.3Q16.9 52.3 16.7 52.3Q16.5 52.2 16 54.2Q15.6 56.2 15.3 58.2Q15 60.3 15.1 62.3Q15.1 64.4 15.4 66.4Q15.6 68.5 16.1 70.5Q16.6 72.5 17.2 74.5Q17.9 76.4 18.7 78.3Q19.6 80.2 20.5 82Q21.4 83.9 22.5 85.6Q23.7 87.4 25 89Q26.3 90.6 27.7 92.1Q29.2 93.6 30.7 95Q32.3 96.4 34.1 97.5Q35.8 98.6 37.7 99.6Q39.5 100.6 41.4 101.5Q43.2 102.4 45.2 103.1Q47.2 103.8 49.2 104.3Q51.2 104.8 53.3 105.2Q55.3 105.6 57.4 105.8Q59.5 106 61.6 105.9Q63.7 105.8 65.8 105.5Q67.9 105.2 69.9 104.8Q72 104.4 74 103.8Q76 103.2 77.9 102.3Q79.8 101.5 81.7 100.6Q83.6 99.6 85.5 98.6Q87.3 97.5 88.9 96.2Q90.6 94.8 92.1 93.4Q93.6 91.9 95 90.3Q96.5 88.7 97.7 87Q98.9 85.3 99.9 83.4Q100.9 81.5 101.8 79.6Q102.8 77.7 103.6 75.8Q104.4 73.8 105 71.8Q105.5 69.7 106 67.6Q106.4 65.5 106.7 63.4Q107 61.3 106.9 59.1Q106.9 57 106.6 54.9Q106.3 52.8 105.9 50.7Q105.5 48.6 104.9 46.5Q104.3 44.4 103.5 42.4Q102.6 40.5 101.7 38.6Q100.7 36.6 99.7 34.7Q98.6 32.9 97.3 31.1Q96 29.4 94.5 27.9Q92.9 26.5 91.3 25.1Q89.6 23.7 87.9 22.4Q86.2 21.2 84.3 20.2Q82.4 19.2 80.4 18.3Q78.4 17.5 76.3 17.3Q74.2 17.1 72.1 16.9Q70 16.7 69.9 17.1ZM17.5 65.3Q17.1 62.4 17.2 59.6Q17.3 56.8 17.7 53.9Q18.1 51.1 18.9 48.4Q19.7 45.7 20.8 43.1Q22 40.5 23.5 38Q24.9 35.6 26.7 33.4Q28.5 31.2 30.5 29.2Q32.6 27.2 34.9 25.5Q37.2 23.8 39.7 22.5Q42.3 21.2 44.9 20.1Q47.6 19.1 47.6 19Q47.6 19 44.9 20.1Q42.2 21.1 39.6 22.4Q37.1 23.6 34.7 25.2Q32.3 26.9 30.2 28.8Q28.1 30.8 26.2 33Q24.4 35.2 22.8 37.7Q21.3 40.1 20.2 42.8Q19 45.4 18.2 48.2Q17.3 51 16.9 53.8Q16.4 56.7 16.4 59.6Q16.4 62.5 16.7 65.3Q17 68.2 17.4 68.1ZM16.9 66Q16.6 63.9 16.5 61.7Q16.4 59.5 16.5 57.4Q16.6 55.2 17 53Q17.3 50.9 17.8 48.8Q18.3 46.7 19.1 44.6Q19.9 42.6 20.9 40.6Q21.8 38.7 22.9 36.8Q24 34.9 25.3 33.1Q26.6 31.3 28.1 29.7Q29.5 28.1 31.2 26.6Q32.8 25.2 32.8 25.2Q32.8 25.2 31.1 26.6Q29.4 28 27.9 29.6Q26.3 31.1 25 32.9Q23.6 34.6 22.3 36.4Q21.1 38.3 20.1 40.3Q19.1 42.2 18.3 44.3Q17.6 46.4 17 48.5Q16.3 50.7 16 52.9Q15.6 55.1 15.5 57.3Q15.4 59.5 15.4 61.7Q15.5 64 15.8 66.2Q16.1 68.4 16.7 68.3ZM16.1 66.7Q15.8 65 15.7 63.4Q15.5 61.7 15.4 60Q15.4 58.4 15.5 56.7Q15.6 55 15.9 53.4Q16.1 51.7 16.4 50.1Q16.8 48.5 17.2 46.8Q17.7 45.2 18.2 43.7Q18.8 42.1 19.5 40.5Q20.2 39 21 37.5Q21.8 36.1 22.7 34.7Q23.6 33.2 23.6 33.2Q23.6 33.2 22.6 34.6Q21.7 36 20.8 37.5Q20 38.9 19.2 40.4Q18.5 41.9 17.9 43.5Q17.2 45.1 16.7 46.7Q16.2 48.3 15.9 50Q15.5 51.6 15.3 53.3Q15 55 14.9 56.7Q14.8 58.4 14.8 60.1Q14.8 61.8 15 63.4Q15.1 65.1 15.4 66.8Q15.7 68.5 16 68.4Z';
const MARK_THREAD = 'M61.4 4Q61.5 4.9 61.5 5.9Q61.4 6.9 61.4 7.8Q61.3 8.8 61.3 9.7Q61.2 10.6 61.1 11.5Q61 12.3 60.7 13.2Q60.5 14 60.2 14.9Q59.9 15.8 59.5 16.7Q59.1 17.6 58.8 18.5Q58.4 19.4 58.1 20.4Q57.8 21.3 57.6 22.3Q57.4 23.4 57.4 24.4Q57.3 25.5 57.5 26.6Q57.6 27.6 57.9 28.6Q58.1 29.6 58.4 30.5Q58.6 31.5 59 32.4Q59.3 33.3 59.6 34.2Q59.8 35.1 60.1 36Q60.4 36.9 60.5 37.7Q60.6 38.6 60.6 39.5Q60.6 40.4 60.5 41.3Q60.4 42.2 60.2 43.1Q60 44.1 59.7 45Q59.5 45.9 59.3 46.9Q59.1 47.8 58.9 48.8Q58.7 49.7 58.6 50.7Q58.5 51.7 58.5 52.7Q58.5 53.7 58.7 54.7Q58.8 55.7 59 56.6Q59.2 57.6 59.4 58.5Q59.5 59.5 59.7 60.4Q59.9 61.3 60 62.3Q60.1 63.2 60.2 64.2Q60.2 65.1 60.2 66.1Q60.2 67 60.2 68Q60.2 68.9 60.2 69.9Q60.1 70.8 60.1 71.8Q60.1 72.8 60 73.7Q60 74.7 59.9 75.6Q59.9 76.6 60 76.6Q60.1 76.6 60.2 75.7Q60.3 74.7 60.4 73.7Q60.5 72.8 60.6 71.8Q60.7 70.9 60.8 69.9Q60.8 69 60.9 68Q61 67 61 66.1Q61 65.1 61 64.1Q61 63.2 60.9 62.2Q60.8 61.2 60.7 60.3Q60.5 59.3 60.4 58.4Q60.2 57.4 60.1 56.5Q60 55.5 59.9 54.6Q59.9 53.7 59.9 52.7Q60 51.8 60.1 50.9Q60.2 50 60.4 49.1Q60.7 48.2 60.9 47.3Q61.2 46.4 61.5 45.4Q61.7 44.5 62 43.5Q62.2 42.6 62.3 41.6Q62.5 40.6 62.5 39.6Q62.5 38.5 62.4 37.5Q62.3 36.5 62.2 35.5Q62 34.5 61.8 33.6Q61.6 32.6 61.3 31.7Q61.1 30.8 60.9 29.9Q60.6 29 60.5 28.1Q60.4 27.2 60.3 26.3Q60.3 25.5 60.3 24.6Q60.4 23.8 60.6 22.9Q60.8 22 61 21.2Q61.2 20.3 61.5 19.4Q61.7 18.5 62 17.5Q62.3 16.6 62.6 15.7Q62.9 14.7 63.1 13.7Q63.2 12.7 63.3 11.7Q63.4 10.6 63.3 9.6Q63.2 8.6 62.9 7.7Q62.6 6.7 62.3 5.8Q61.9 4.9 61.7 3.9Q61.5 3 61.4 3Z';
const MARK_PEN_ENSO = 'M69.9 17.1C71.5 17.7 76.7 19.1 79.8 20.7C82.9 22.3 85.9 24.3 88.6 26.5C91.2 28.8 93.7 31.5 95.7 34.3C97.7 37.1 99.5 40.3 100.8 43.5C102.1 46.7 103 50.2 103.5 53.7C104 57.1 104.1 60.7 103.8 64.2C103.5 67.7 102.7 71.2 101.5 74.5C100.4 77.8 98.8 81 96.9 84C95 86.9 92.7 89.7 90.1 92C87.6 94.4 84.7 96.6 81.7 98.3C78.6 100 75.3 101.4 71.9 102.3C68.6 103.3 65 103.9 61.5 104C58.1 104.1 54.5 103.8 51 103.1C47.6 102.4 44.2 101.2 41.1 99.7C37.9 98.2 34.9 96.3 32.2 94.1C29.5 91.9 27 89.3 24.9 86.5C22.8 83.7 20.9 80.6 19.6 77.4C18.2 74.2 17.2 70.7 16.6 67.3C16 63.8 15.9 60.2 16.1 56.7C16.4 53.3 17.1 49.7 18.2 46.4C19.2 43.1 20.8 39.8 22.6 36.8C24.4 33.9 26.7 31.1 29.2 28.6C31.6 26.2 34.5 24 37.5 22.2C40.5 20.4 45.5 18.6 47.1 17.9';
const MARK_PEN_THREAD = 'M61.4 3C61.5 4.5 62.6 8.3 62.2 12C61.8 15.7 58.9 20.5 58.8 25C58.7 29.5 61.5 34.5 61.6 39C61.7 43.5 59.4 47.8 59.2 52C59 56.2 60.5 59.9 60.6 64C60.7 68.1 60.1 74.5 60 76.6';
const MARK_POOL = { cx: 60, cy: 77 } as const;
/** Rings of the well, each deeper ring smaller and lower, so the pool reads as an opening into depth. */
const MARK_WELL = [
  { rx: 26, ry: 7.4, dy: 0 },
  { rx: 19, ry: 5.2, dy: 1.3 },
  { rx: 12.6, ry: 3.4, dy: 2.3 },
  { rx: 7, ry: 1.8, dy: 3 },
] as const;
const MARK_RIPPLES = 3;

/**
 * Pure SVG and CSS, independent of React. A faint ghost of the finished emblem is visible from the first painted
 * frame while the ensō and the thread are brushed in over it; then drops of light keep falling along the thread,
 * each blooming a ripple across the abyss, while a sheen passes over the gold.
 */
function AppEntranceMark() {
  return (
    <svg className="c-app-mark" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="c-app-mark-gold" gradientUnits="userSpaceOnUse" x1="22" y1="8" x2="98" y2="112">
          <stop className="c-app-mark__stop c-app-mark__stop--light" offset="0" />
          <stop className="c-app-mark__stop c-app-mark__stop--bright" offset="0.34" />
          <stop className="c-app-mark__stop c-app-mark__stop--base" offset="0.68" />
          <stop className="c-app-mark__stop c-app-mark__stop--deep" offset="1" />
        </linearGradient>
        <radialGradient
          id="c-app-mark-depth"
          gradientUnits="userSpaceOnUse"
          cx={MARK_POOL.cx}
          cy={MARK_POOL.cy + 2}
          r="28"
          gradientTransform={`translate(0 ${MARK_POOL.cy + 2}) scale(1 0.3) translate(0 ${-(MARK_POOL.cy + 2)})`}
        >
          <stop className="c-app-mark__stop c-app-mark__stop--depth" offset="0" />
          <stop className="c-app-mark__stop c-app-mark__stop--shallow" offset="0.5" />
          <stop className="c-app-mark__stop c-app-mark__stop--clear" offset="1" />
        </radialGradient>
        <linearGradient id="c-app-mark-sheen" x1="0" y1="0" x2="1" y2="0">
          <stop className="c-app-mark__stop c-app-mark__stop--clear" offset="0" />
          <stop className="c-app-mark__stop c-app-mark__stop--glare" offset="0.5" />
          <stop className="c-app-mark__stop c-app-mark__stop--clear" offset="1" />
        </linearGradient>
        <path id="c-app-mark-enso" d={MARK_ENSO} />
        <path id="c-app-mark-thread" d={MARK_THREAD} />
        <mask id="c-app-mark-brush-enso" maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="120">
          <path className="c-app-mark__pen c-app-mark__pen--enso" d={MARK_PEN_ENSO} pathLength={1} />
        </mask>
        <mask id="c-app-mark-brush-thread" maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="120">
          <path className="c-app-mark__pen c-app-mark__pen--thread" d={MARK_PEN_THREAD} pathLength={1} />
        </mask>
        <mask id="c-app-mark-gilding" maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="120">
          <use className="c-app-mark__matte" href="#c-app-mark-enso" />
          <use className="c-app-mark__matte" href="#c-app-mark-thread" />
        </mask>
      </defs>
      <g className="c-app-mark__ghost">
        <use href="#c-app-mark-enso" />
        <use href="#c-app-mark-thread" />
      </g>
      <g className="c-app-mark__abyss">
        <ellipse className="c-app-mark__depth" cx={MARK_POOL.cx} cy={MARK_POOL.cy + 2} rx="28" ry="8.4" />
        {MARK_WELL.map(({ rx, ry, dy }, index) => (
          <ellipse
            className={`c-app-mark__well c-app-mark__well--${index + 1}`}
            key={rx}
            cx={MARK_POOL.cx}
            cy={MARK_POOL.cy + dy}
            rx={rx}
            ry={ry}
          />
        ))}
        {Array.from({ length: MARK_RIPPLES }, (_, index) => (
          <ellipse
            className={`c-app-mark__ripple c-app-mark__ripple--${index + 1}`}
            key={index}
            cx={MARK_POOL.cx}
            cy={MARK_POOL.cy}
            rx={MARK_WELL[0].rx}
            ry={MARK_WELL[0].ry}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <ellipse className="c-app-mark__source" cx={MARK_POOL.cx} cy={MARK_POOL.cy + 3} rx="1.6" ry="0.7" />
      </g>
      <g className="c-app-mark__ink">
        <use href="#c-app-mark-enso" mask="url(#c-app-mark-brush-enso)" />
        <use href="#c-app-mark-thread" mask="url(#c-app-mark-brush-thread)" />
      </g>
      <path className="c-app-mark__drop" d={MARK_PEN_THREAD} pathLength={1} />
      <g mask="url(#c-app-mark-gilding)">
        <g transform="rotate(24 60 60)">
          <rect className="c-app-mark__sheen" x="-40" y="-30" width="28" height="180" />
        </g>
      </g>
    </svg>
  );
}

/** Gold motes rising from the abyss; negative delays have them already in flight on the first painted frame. */
const MOTES = [
  { x: -34, drift: -1, size: 0.1875, duration: 7.4, delay: -1.2 },
  { x: -18, drift: 0.6, size: 0.125, duration: 9.2, delay: -5.6 },
  { x: -6, drift: -0.4, size: 0.25, duration: 8.1, delay: -3.1 },
  { x: 8, drift: 0.8, size: 0.125, duration: 6.6, delay: -0.4 },
  { x: 22, drift: -0.6, size: 0.1875, duration: 8.8, delay: -6.9 },
  { x: 36, drift: 1.2, size: 0.125, duration: 7.9, delay: -2.4 },
  { x: -26, drift: 1.4, size: 0.125, duration: 10.4, delay: -8.2 },
  { x: 14, drift: -1.2, size: 0.1875, duration: 9.6, delay: -4.4 },
] as const;
const TIDES = 3;

/**
 * Fullscreen preloader rendered once in each app's root layout. It stays display:none unless the bootstrap
 * started the sequence (embedded frames and no-script documents only carry its markup), and its mount reports
 * that the app has hydrated. Its progress attributes are written by the bootstrap and by this module, never by
 * React rendering.
 */
export function AppEntranceOverlay({
  brand,
  label,
  stages,
}: Readonly<{
  /** Wordmark shown beneath the mark, matching the app's topbar brand. */
  brand: ReactNode;
  /** Accessible name of the progress indicator, e.g. "Loading Daoyuan Wiki". */
  label: string;
  /** Localized hint for each loading stage, shown beneath the bar. */
  stages: Readonly<Record<AppEntranceStage, string>>;
}>) {
  const settleWindow = useTimerSlot();
  useEffect(() => {
    hydrated = true;
    clearAfterSettle = settleWindow;
    armSettledClear();
    queueEvaluation();
    return () => {
      hydrated = false;
      if (clearAfterSettle === settleWindow) clearAfterSettle = null;
      seenHolds = new WeakSet();
      seenHoldCount = 0;
      stopObservingHolds();
    };
  }, [settleWindow]);

  return (
    <div className="c-app-preloader">
      <div className="c-app-preloader__grain" aria-hidden="true" />
      <div className="c-app-preloader__stage">
        <div className="c-app-preloader__lockup" aria-hidden="true">
          <div className="c-app-preloader__emblem">
            <span className="c-app-preloader__halo" />
            <span className="c-app-preloader__tides">
              {Array.from({ length: TIDES }, (_, index) => (
                <span className={`c-app-preloader__tide c-app-preloader__tide--${index + 1}`} key={index} />
              ))}
            </span>
            <span className="c-app-preloader__motes">
              {MOTES.map(({ x, drift, size, duration, delay }) => (
                <span
                  className="c-app-preloader__mote"
                  key={`${x}:${delay}`}
                  style={{
                    '--app-preloader-mote-x': `${x}%`,
                    '--app-preloader-mote-drift': `${drift}rem`,
                    '--app-preloader-mote-size': `${size}rem`,
                    '--app-preloader-mote-duration': `${duration}s`,
                    '--app-preloader-mote-delay': `${delay}s`,
                  } as CSSProperties}
                />
              ))}
            </span>
            <AppEntranceMark />
          </div>
          <span className="c-app-preloader__wordmark">{brand}</span>
        </div>
        <div className="c-app-preloader__meter">
          <div
            className="c-app-preloader__progress"
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            suppressHydrationWarning
          >
            <span className="c-app-preloader__bar" />
            <span className="c-app-preloader__flow" />
            <span className="c-app-preloader__head" />
          </div>
          <p className="c-app-preloader__status" aria-hidden="true">
            {(['resources', 'startup', 'content'] as const).map((stage) => (
              <span className={`c-app-preloader__hint c-app-preloader__hint--${stage}`} key={stage}>
                {stages[stage]}
              </span>
            ))}
            <span className="c-app-preloader__percent" />
          </p>
        </div>
      </div>
    </div>
  );
}
