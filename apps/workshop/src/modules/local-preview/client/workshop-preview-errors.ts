'use client';

import type {
  WorkshopLocalPreviewDetailErrorCodeV1,
  WorkshopPreviewWorkerErrorCodeV2,
  WorkshopTavernApplyWorkerResponseV1,
} from '@/modules/local-preview/worker/protocol';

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
