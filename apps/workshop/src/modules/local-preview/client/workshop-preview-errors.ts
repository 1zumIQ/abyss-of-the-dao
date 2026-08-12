'use client';

import type {
  WorkshopLocalPreviewDetailErrorCodeV1,
  WorkshopPreviewWorkerErrorCodeV2,
  WorkshopTavernApplyWorkerResponseV1,
} from '@/modules/local-preview/worker/protocol';

export const WORKSHOP_PREVIEW_BOOTSTRAP_FAILURE_CODES = Object.freeze({
  'session-module-load': 'SESSION_MODULE_LOAD_FAILED',
  'session-create': 'SESSION_CREATE_FAILED',
  'worker-construction': 'WORKER_CONSTRUCTION_FAILED',
  'registry-load': 'REGISTRY_LOAD_FAILED',
  'worker-bootstrap': 'WORKER_BOOTSTRAP_FAILED',
} as const);

export type WorkshopPreviewBootstrapStage =
  keyof typeof WORKSHOP_PREVIEW_BOOTSTRAP_FAILURE_CODES;

export type WorkshopPreviewBootstrapFailureCode =
  typeof WORKSHOP_PREVIEW_BOOTSTRAP_FAILURE_CODES[
    WorkshopPreviewBootstrapStage
  ];

const WORKSHOP_PREVIEW_BOOTSTRAP_RETRYABILITY = Object.freeze({
  'session-module-load': true,
  'session-create': true,
  'worker-construction': false,
  'registry-load': true,
  'worker-bootstrap': false,
} satisfies Record<WorkshopPreviewBootstrapStage, boolean>);

/**
 * Privacy-safe client bootstrap diagnostic. It deliberately has no `cause`
 * and never retains the caught exception, URL, Registry bytes, or message.
 */
export class WorkshopPreviewBootstrapError extends Error {
  readonly code: WorkshopPreviewBootstrapFailureCode;
  readonly retryable: boolean;

  constructor(
    readonly stage: WorkshopPreviewBootstrapStage,
    readonly workerCode: WorkshopPreviewWorkerErrorCodeV2 | null = null,
  ) {
    super('Workshop preview bootstrap could not be completed');
    this.name = 'WorkshopPreviewBootstrapError';
    this.code = WORKSHOP_PREVIEW_BOOTSTRAP_FAILURE_CODES[stage];
    this.retryable = WORKSHOP_PREVIEW_BOOTSTRAP_RETRYABILITY[stage];
  }
}

export class WorkshopPreviewActionSupersededError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_ACTION_SUPERSEDED' as const;

  constructor() {
    super('Workshop preview action was superseded');
    this.name = 'WorkshopPreviewActionSupersededError';
  }
}

export class WorkshopPreviewSessionTerminatedError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_SESSION_TERMINATED' as const;

  constructor() {
    super('Workshop preview session has ended');
    this.name = 'WorkshopPreviewSessionTerminatedError';
  }
}

export class WorkshopPreviewWorkerActionError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_WORKER_ACTION_FAILED' as const;

  constructor(readonly workerCode: WorkshopPreviewWorkerErrorCodeV2) {
    super('Workshop preview check could not be completed');
    this.name = 'WorkshopPreviewWorkerActionError';
  }
}

export class WorkshopPreviewWorkerProtocolError extends Error {
  readonly code = 'WORKSHOP_PREVIEW_WORKER_PROTOCOL_INVALID' as const;

  constructor() {
    super('Workshop preview Worker returned an invalid message');
    this.name = 'WorkshopPreviewWorkerProtocolError';
  }
}

export class WorkshopTavernApplyPlanError extends Error {
  readonly code = 'WORKSHOP_TAVERN_APPLY_PLAN_FAILED' as const;

  constructor(readonly workerCode: Extract<
    WorkshopTavernApplyWorkerResponseV1,
    { type: 'error' }
  >['code']) {
    super('Workshop Tavern apply plan could not be created');
    this.name = 'WorkshopTavernApplyPlanError';
  }
}

export class WorkshopLocalPreviewDetailError extends Error {
  readonly code = 'WORKSHOP_LOCAL_PREVIEW_DETAIL_FAILED' as const;

  constructor(readonly workerCode: WorkshopLocalPreviewDetailErrorCodeV1) {
    super('Workshop local preview detail could not be loaded');
    this.name = 'WorkshopLocalPreviewDetailError';
  }
}

export class WorkshopLocalPreviewDetailCancelledError extends Error {
  readonly code = 'WORKSHOP_LOCAL_PREVIEW_DETAIL_CANCELLED' as const;

  constructor() {
    super('Workshop local preview detail request was cancelled');
    this.name = 'WorkshopLocalPreviewDetailCancelledError';
  }
}
