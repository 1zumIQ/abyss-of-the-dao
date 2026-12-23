'use client';

import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { importClientModule } from '@daoyuan/monitoring/client-module';
import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  workshopTavernStartupFailureCodec,
  type WorkshopTavernStartupFailureReason,
} from '@daoyuan/domain/tavern/discovery';

type WorkshopTavernBridgeModule =
  typeof import('@daoyuan/previewer/workshop/client/tavern-bridge');

let bridgeModule: Promise<WorkshopTavernBridgeModule> | null = null;
let startupFailureReported = false;

/**
 * Tells the Tavern host, once per document, why this page cannot start its
 * bridge, so the host offers a reload instead of waiting out its startup
 * deadline. The first reason stands. Hosts without a reader ignore it.
 */
export function reportWorkshopTavernBridgeStartupFailure(
  reason: WorkshopTavernStartupFailureReason,
): void {
  if (
    startupFailureReported
    || typeof window === 'undefined'
    || window.parent === window
  ) {
    return;
  }
  startupFailureReported = true;
  try {
    // Like discovery, this precedes any offer, so the host origin is unknown;
    // the message carries only the bounded reason.
    window.parent.postMessage(workshopTavernStartupFailureCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      type: 'startup-failed',
      reason,
    }), '*');
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- this report only shortens the host's wait; the host still bounds startup with its own deadline
  } catch {}
}

/**
 * Loads this document's Tavern bridge module once. A module that cannot load
 * or evaluate stays failed for the document, as the browser keeps a failed
 * import, and the Tavern host hears why.
 */
export function loadWorkshopTavernBridge(): Promise<WorkshopTavernBridgeModule> {
  // eslint-disable-next-line daoyuan-isolate/settled-isolate-state -- the Tavern bridge loads only in the browser document.
  bridgeModule ??= runPromise(Effect.tapError(
    importClientModule('tavern_bridge', () => import('@daoyuan/previewer/workshop/client/tavern-bridge')),
    () => Effect.sync(() => {
      reportWorkshopTavernBridgeStartupFailure('bridge-unavailable');
    }),
  ));
  return bridgeModule;
}

/**
 * Starts the document's bridge as soon as the embed surface is known. Only the
 * bridge module stands between this call and the discovery request: the
 * session controls and Local Preview initialize separately.
 */
export function startWorkshopTavernBridgeForDocument(
  reportingAvailable: boolean,
): void {
  fork(Effect.gen(function* () {
    const bridge = yield* awaitPort(loadWorkshopTavernBridge());
    // Activation declares no failure, so one that throws is raised to the page's error reporter.
    yield* Effect.sync(() => bridge.activateBrowserWorkshopTavernBridgeForDocument(reportingAvailable)).pipe(
      Effect.onError(() => Effect.sync(() => {
        reportWorkshopTavernBridgeStartupFailure('bridge-activation-failed');
      })),
    );
  }).pipe(
    // Loading told the host why; Local Preview reports the module it could not load.
    Effect.ignore,
  ));
}
