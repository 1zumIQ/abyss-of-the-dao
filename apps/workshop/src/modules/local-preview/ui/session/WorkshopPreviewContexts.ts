"use client";

import { createContext } from 'react';
import type { WorkshopTavernApplyStateV1, WorkshopTavernBridgeState, WorkshopTavernPreparedApplyV1 } from '@/modules/local-preview/client/tavern-bridge';
import type { WorkshopTavernAction } from '@/modules/local-preview/client/tavern-action-error';
import type { WorkshopPreviewCardFile, WorkshopPreviewRegistrySnapshotSourceV1, WorkshopPreviewSession } from '@/modules/local-preview/client/workshop-preview-session';
import type { WorkshopPreviewWorkerViewState } from '@/modules/local-preview/worker/protocol';
import type { WorkshopFailureDetailsData } from '@/platform/observability/support';
import type { WorkshopPreviewUiError } from './workshop-preview-failure-policy';
import type { WorkshopPreviewUiMessage } from './workshop-preview-failure-messages';
import type { WorkshopPreviewPackageSelection } from './package-selection';

/** Visible automatic resolution outcome: whether the preview actually changed. */
export type WorkshopPreviewRepairOutcome = 'applied' | 'unchanged' | 'failed';

export type WorkshopPreviewPackageIntent = Parameters<
  WorkshopPreviewSession['setPackageIntent']
>[1];

export type WorkshopPreviewPackageIntentCommandState = Readonly<{
  lastIntent: WorkshopPreviewPackageIntent | null;
  status: 'idle' | 'pending' | 'failed';
  /** Successful commands reset package-local controls such as the pin picker. */
  successToken: number;
}>;

export type WorkshopPreviewReleaseSelections = Parameters<
  WorkshopPreviewSession['hydrateReleaseDocuments']
>[0];

export type WorkshopPreviewDirectSwitchAction = Parameters<
  WorkshopPreviewSession['applyDirectSwitch']
>[0];

export type WorkshopPreviewSelectComponent = Parameters<
  WorkshopPreviewSession['selectComponent']
>[0];

export type WorkshopPreviewPackageContentAction = Parameters<
  WorkshopPreviewSession['applyPackageContent']
>[2];

export type WorkshopPreviewActions = Readonly<{
  activateTavernBridge(): Promise<void>;
  start(): Promise<boolean>;
  importCardFile(file: WorkshopPreviewCardFile): Promise<boolean>;
  captureTavernSnapshot(): Promise<boolean>;
  setPackageIntent(
    packageId: string,
    intent: WorkshopPreviewPackageIntent,
  ): Promise<boolean>;
  selectComponent(componentId: WorkshopPreviewSelectComponent): Promise<boolean>;
  repair(): Promise<WorkshopPreviewRepairOutcome>;
  undo(): Promise<boolean>;
  resetChanges(): Promise<boolean>;
  hydrateReleaseDocuments(
    selections: WorkshopPreviewReleaseSelections,
  ): Promise<boolean>;
  applyDirectSwitch(action: WorkshopPreviewDirectSwitchAction): Promise<boolean>;
  applyPackageContent(
    packageId: string,
    version: string,
    operation: WorkshopPreviewPackageContentAction,
  ): Promise<boolean>;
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
      action: WorkshopTavernAction;
      diagnostic?: WorkshopFailureDetailsData;
    }> & WorkshopTavernFailure);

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

export type WorkshopPreviewPackageStore = Readonly<{
  subscribePackage(packageId: string, listener: () => void): () => void;
  getPackageSnapshot(packageId: string): WorkshopPreviewPackageStoreSnapshot;
  getServerPackageSnapshot(packageId: string): WorkshopPreviewPackageStoreSnapshot;
  executePackageIntentCommand(packageId: string, intent: WorkshopPreviewPackageIntent): Promise<boolean>;
  retryPackageIntent(packageId: string): Promise<boolean>;
}>;

// Provider and hooks share these identities across provider Fast Refresh updates.
export const WorkshopPreviewContext = createContext<WorkshopPreviewContextValue | null>(null);
export const WorkshopPreviewClientContext = createContext<WorkshopPreviewClient | null>(null);
export const WorkshopPreviewPackageStoreContext = createContext<WorkshopPreviewPackageStore | null>(null);
