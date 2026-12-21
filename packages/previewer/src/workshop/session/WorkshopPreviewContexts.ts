"use client";

import { createContext } from 'react';
import type { WorkshopTavernApplyStateV1, WorkshopTavernBridgeState, WorkshopTavernPreparedApplyV1 } from '@daoyuan/previewer/workshop/client/tavern-bridge';
import type { WorkshopTavernAction } from '@daoyuan/previewer/workshop/client/tavern-action-error';
import type { WorkshopPreviewCardFile, WorkshopPreviewRegistrySnapshotSourceV1, WorkshopPreviewSession } from '@daoyuan/previewer/workshop/client/session';
import type { WorkshopPreviewWorkerViewState } from '@daoyuan/previewer/worker/protocol';
import type { WorkshopLocalPreviewFailureDetails } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import type { WorkshopPreviewUiError } from './failure-policy';
import type { Locale } from '@daoyuan/i18n/core';
import type { WorkshopPreviewUiMessage } from './failure-messages';
import type { WorkshopPreviewPackageSelection } from './package-selection';
import type { WorkshopMigrationHandoff } from '@daoyuan/previewer/workshop/client/migration-handoff';
import type { WorkshopInstallationDeletionHandoff } from '@daoyuan/previewer/workshop/client/installation-deletion-handoff';
import type { WorkshopTavernRetirementCounts } from '@daoyuan/previewer/workshop/client/tavern-apply-client';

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
  start(): Promise<boolean>;
  importCardFile(file: WorkshopPreviewCardFile): Promise<boolean>;
  captureTavernSnapshot(): Promise<boolean>;
  setPackageIntent(...args: Parameters<WorkshopPreviewSession['setPackageIntent']>): Promise<boolean>;
  repair(): Promise<WorkshopPreviewRepairOutcome>;
  undo(): Promise<boolean>;
  resetChanges(): Promise<boolean>;
  applyDirectSwitch(...args: Parameters<WorkshopPreviewSession['applyDirectSwitch']>): Promise<boolean>;
  applyPackageContent(...args: Parameters<WorkshopPreviewSession['applyPackageContent']>): Promise<boolean>;
  restoreReplacementTargets(...args: Parameters<WorkshopPreviewSession['restoreReplacementTargets']>): Promise<boolean>;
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
      /** Present when confirming also deletes the card's Workshop installation. */
      retirement?: WorkshopTavernRetirement;
    }>
  | Readonly<{
      status: 'applying';
      preview: WorkshopTavernPreparedApplyV1;
      state: WorkshopTavernApplyStateV1 | null;
    }>
  | (Readonly<{
      /** All Tavern operation failures, including local validation and readback. */
      status: 'failed';
      action: WorkshopTavernAction;
      diagnostic?: WorkshopLocalPreviewFailureDetails;
    }> & WorkshopTavernFailure);

/** A prepared save that deletes the installation: the worldbook it deletes and what it changes first. */
type WorkshopTavernRetirement = WorkshopTavernRetirementCounts & WorkshopPreviewInstallationDeletionMode;

/**
 * The session is deleting the current card's installation: a save whose
 * target installs nothing also deletes this Workshop worldbook.
 */
export type WorkshopPreviewInstallationDeletionMode = Pick<WorkshopInstallationDeletionHandoff, 'worldbookName'>;

/** Failures stay locale-free so the UI presents them in the viewer's locale. */
export type WorkshopTavernFailure = Readonly<{ message: WorkshopPreviewUiMessage }> | Readonly<{ error: unknown }>;

export type WorkshopPreviewTavernState = Readonly<{
  bridge: WorkshopTavernBridgeState;
  operation: WorkshopPreviewTavernOperation;
  snapshotAvailable: boolean;
}>;

export type WorkshopLocalPreviewDetailsClient = Readonly<{
  loadNode: WorkshopPreviewSession['loadLocalPreviewNodeDetail'];
  loadEntryContent: WorkshopPreviewSession['loadLocalPreviewEntryContentDetail'];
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
  | Readonly<{
      status: 'idle';
      source: null;
      error: null;
    }>
  | Readonly<{
      status: 'available';
      source: WorkshopPreviewRegistrySnapshotSourceV1;
      error: null;
    }>
  | Readonly<{
      status: 'unavailable';
      source: null;
      error: WorkshopPreviewUiError;
    }>;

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
  getPackageSelections(): ReadonlyMap<string, WorkshopPreviewPackageSelection>;
  subscribePackage(packageId: string, listener: () => void): () => void;
  getPackageSnapshot(packageId: string): WorkshopPreviewPackageStoreSnapshot;
  getServerPackageSnapshot(packageId: string): WorkshopPreviewPackageStoreSnapshot;
  executePackageIntentCommand(packageId: string, intent: WorkshopPreviewPackageIntent): Promise<boolean>;
  retryPackageIntent(packageId: string): Promise<boolean>;
}>;

/**
 * A copy migration's result in Local Preview. `blocked` changed nothing:
 * the Tavern session changed since the handoff, the current card could not
 * be read, or its card is unsupported.
 */
export type WorkshopPreviewMigrationOutcome =
  | Readonly<{
      status: 'completed';
      added: readonly string[];
      switchPreview?: boolean;
      dependencyConflict?: boolean;
      failed: readonly string[];
      failure?: WorkshopPreviewUiError;
    }>
  | Readonly<{
      status: 'blocked';
      reason: 'session-changed' | 'read-failed' | 'card-unsupported';
      /** Capture already presented its Tavern or Registry failure. */
      feedbackReported?: boolean;
    }>;

export type WorkshopPreviewMigration = Readonly<{
  migratePackages(handoff: WorkshopMigrationHandoff): Promise<WorkshopPreviewMigrationOutcome>;
}>;

/**
 * An installation deletion's result in Local Preview: how many extensions
 * left the preview and how many remain. `blocked` changed nothing.
 */
export type WorkshopPreviewInstallationDeletionOutcome =
  | Readonly<{
      status: 'completed';
      removed: number;
      remaining: number;
      failure?: WorkshopPreviewUiError;
    }>
  | Extract<WorkshopPreviewMigrationOutcome, { status: 'blocked' }>;

export type WorkshopPreviewInstallationDeletion = Readonly<{
  deleteInstallation(handoff: WorkshopInstallationDeletionHandoff): Promise<WorkshopPreviewInstallationDeletionOutcome>;
}>;

// Provider and hooks share these identities across provider Fast Refresh updates.
export const WorkshopPreviewContext = createContext<WorkshopPreviewContextValue | null>(null);
export const WorkshopPreviewClientContext = createContext<WorkshopPreviewClient | null>(null);
export const WorkshopPreviewPackageStoreContext = createContext<WorkshopPreviewPackageStore | null>(null);
export const WorkshopPreviewMigrationContext = createContext<WorkshopPreviewMigration | null>(null);
export const WorkshopPreviewInstallationDeletionContext = createContext<WorkshopPreviewInstallationDeletion | null>(null);
