"use client";

import { createContext } from 'react';
import type { WorkshopTavernApplyStateV1, WorkshopTavernBridgeState, WorkshopTavernPreparedApplyV1 } from '@daoyuan/previewer/workshop/client/tavern-bridge';
import type { WorkshopTavernBridgeOperation } from '@daoyuan/previewer/workshop/client/errors';
import type { LocalPreviewActionResult } from '@daoyuan/previewer/view-model';
import type { WorkshopPreviewCardFile, WorkshopPreviewSession } from '@daoyuan/previewer/workshop/client/session';
import type { WorkshopPreviewSkippedIntent, WorkshopPreviewWorkerViewState } from '@daoyuan/previewer/worker/protocol';
import type { WorkshopLocalPreviewFailureDetails } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import type { WorkshopPreviewUiError } from './failure-policy';
import type { Locale } from '@daoyuan/i18n/core';
import type { WorkshopPreviewUiMessage } from './failure-messages';
import type { WorkshopPreviewPackageSelection } from './package-selection';
import type { WorkshopMigrationHandoff } from '@daoyuan/previewer/workshop/client/migration-handoff';

/** Visible automatic resolution outcome: whether the preview actually changed. */
export type WorkshopPreviewRepairOutcome = 'applied' | 'unchanged' | 'failed';

export type WorkshopPreviewPackageIntent = Parameters<
  WorkshopPreviewSession['setPackageIntent']
>[1];

export type WorkshopPreviewPackageIntentCommandState = Readonly<{
  lastIntent: WorkshopPreviewPackageIntent | null;
  status: 'idle' | 'pending' | 'failed';
  /**
   * Successful commands, and failed ones a replacement card retires, reset
   * package-local controls such as the pin picker.
   */
  successToken: number;
}>;

export type WorkshopPreviewActions = Readonly<{
  activateTavernBridge(): Promise<void>;
  start(): Promise<LocalPreviewActionResult>;
  importCardFile(file: WorkshopPreviewCardFile): Promise<LocalPreviewActionResult>;
  captureTavernSnapshot(): Promise<boolean>;
  setPackageIntent(...args: Parameters<WorkshopPreviewSession['setPackageIntent']>): Promise<LocalPreviewActionResult>;
  repair(): Promise<WorkshopPreviewRepairOutcome>;
  undo(): Promise<LocalPreviewActionResult>;
  resetChanges(): Promise<LocalPreviewActionResult>;
  applyDirectSwitch(...args: Parameters<WorkshopPreviewSession['applyDirectSwitch']>): Promise<LocalPreviewActionResult>;
  applyPackageContent(...args: Parameters<WorkshopPreviewSession['applyPackageContent']>): Promise<LocalPreviewActionResult>;
  restoreReplacementTargets(...args: Parameters<WorkshopPreviewSession['restoreReplacementTargets']>): Promise<LocalPreviewActionResult>;
  prepareTavernApply(): Promise<WorkshopTavernPreparedApplyV1 | null>;
  applyTavernPrepared(previewId: string): Promise<boolean>;
  cancelTavernPrepared(): Promise<void>;
}>;

export type WorkshopPreviewTavernOperation =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'capturing' }>
  | Readonly<{ status: 'preparing' }>
  | Readonly<{
      status: 'prepared';
      preview: WorkshopTavernPreparedApplyV1;
    }>
  | Readonly<{
      status: 'applying';
      preview: WorkshopTavernPreparedApplyV1;
      state: WorkshopTavernApplyStateV1 | null;
    }>
  | (Readonly<{
      /** All Tavern operation failures, including local validation and readback. */
      status: 'failed';
      action: WorkshopTavernBridgeOperation;
      diagnostic?: WorkshopLocalPreviewFailureDetails;
    }> & WorkshopTavernFailure);

/** Failures stay locale-free so the UI presents them in the viewer's locale. */
export type WorkshopTavernFailure = Readonly<{ message: WorkshopPreviewUiMessage }> | Readonly<{ error: unknown }>;

export type WorkshopPreviewTavernState = Readonly<{
  bridge: WorkshopTavernBridgeState;
  operation: WorkshopPreviewTavernOperation;
  snapshotAvailable: boolean;
  /** The preview revision the last read or save started from. Reading again discards nothing newer while it is current. */
  spentRevision?: number;
}>;

export type WorkshopLocalPreviewDetailsClient = Readonly<{
  loadNode: WorkshopPreviewSession['loadLocalPreviewNodeDetail'];
  loadEntryContent: WorkshopPreviewSession['loadLocalPreviewEntryContent'];
  loadReplacementBody: WorkshopPreviewSession['loadLocalPreviewReplacementBody'];
  loadRestoreChanges: WorkshopPreviewSession['loadLocalPreviewRestoreChanges'];
  /** Reports a failed read and returns its copyable report; null when a newer read replaced it. */
  reportFailure(error: unknown): string | null;
}>;

export type WorkshopPreviewContextValue = Readonly<{
  presentMessage(message: WorkshopPreviewUiMessage, locale: Locale): string;
  state: WorkshopPreviewWorkerViewState;
  revision: number;
  registry: WorkshopPreviewRegistryAvailability;
  actionError: WorkshopPreviewUiError | null;
  tavern: WorkshopPreviewTavernState;
  actions: WorkshopPreviewActions;
  localDetails: WorkshopLocalPreviewDetailsClient;
}>;

export type WorkshopPreviewRegistryAvailability =
  | Readonly<{ status: 'idle' | 'available'; error: null }>
  | Readonly<{ status: 'unavailable'; error: WorkshopPreviewUiError }>;

export type WorkshopPreviewClient = Readonly<{
  actions: WorkshopPreviewActions;
  localDetails: WorkshopLocalPreviewDetailsClient;
}>;

export type WorkshopPreviewPackageStoreSnapshot = Readonly<{
  selection: WorkshopPreviewPackageSelection;
  command: WorkshopPreviewPackageIntentCommandState;
}>;

type WorkshopPreviewPackageStore = Readonly<{
  subscribe(listener: () => void): () => void;
  getCoreVersion(): string | null;
  getPackageSelections(): ReadonlyMap<string, WorkshopPreviewPackageSelection>;
  subscribePackage(packageId: string, listener: () => void): () => void;
  getPackageSnapshot(packageId: string): WorkshopPreviewPackageStoreSnapshot;
  getServerPackageSnapshot(packageId: string): WorkshopPreviewPackageStoreSnapshot;
  executePackageIntentCommand(packageId: string, intent: WorkshopPreviewPackageIntent): Promise<LocalPreviewActionResult>;
}>;

/** `held`: not attempted, because the added packages conflict. */
export type WorkshopPreviewMigrationSwitchResult = 'staged' | 'unchanged' | 'unmatched' | 'held' | 'not-applied';

/**
 * A copy migration's result in Local Preview. `blocked` changed nothing:
 * the Tavern session changed since the handoff, the current card could not
 * be read, or its card is unsupported. A Tavern bridge that did not start
 * rejects instead.
 */
export type WorkshopPreviewMigrationOutcome =
  | Readonly<{
      status: 'completed';
      added: readonly string[];
      /** Packages the preview had already selected. */
      present: readonly string[];
      /** Built-in DLCs this card has uninstalled; a migration does not install them again. */
      uninstalled: readonly string[];
      /** The packages left out, with why when the Worker refused that one. */
      failed: readonly Readonly<{ packageId: string; displayName: string; reason?: WorkshopPreviewSkippedIntent['reason'] }>[];
      dependencyConflict: boolean;
      /** Absent when the source's switches were not asked for. */
      switches?: Readonly<{
        requested: number;
        /** How many belong to a built-in DLC installed on this card. */
        matched: number;
        result: WorkshopPreviewMigrationSwitchResult;
      }>;
      failure?: WorkshopPreviewUiError;
    }>
  | Readonly<{
      status: 'blocked';
      reason: 'session-changed' | 'read-failed' | 'card-unsupported';
      /** Capture already presented its Tavern or Registry failure. */
      feedbackReported?: boolean;
      failure?: WorkshopPreviewUiError;
    }>;

export type WorkshopPreviewMigration = Readonly<{
  migratePackages(handoff: WorkshopMigrationHandoff): Promise<WorkshopPreviewMigrationOutcome>;
}>;

/** The Preview dock's last state, kept while a route without the dock is shown. */
export type WorkshopPreviewDockMemory = {
  last: Readonly<{ expanded: boolean; observedPreviewState: WorkshopPreviewWorkerViewState }> | null;
};

// Provider and hooks share these identities across provider Fast Refresh updates.
export const WorkshopPreviewContext = createContext<WorkshopPreviewContextValue | null>(null);
export const WorkshopPreviewClientContext = createContext<WorkshopPreviewClient | null>(null);
export const WorkshopPreviewPackageStoreContext = createContext<WorkshopPreviewPackageStore | null>(null);
export const WorkshopPreviewDockContext = createContext<WorkshopPreviewDockMemory | null>(null);
export const WorkshopPreviewMigrationContext = createContext<WorkshopPreviewMigration | null>(null);
