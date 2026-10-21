import type { LocalPreviewProjectionV1 } from '@/modules/local-preview/view-model';
import { reportCaughtWorkshopBrowserFailure } from '@/platform/observability';

import {
  createWorkshopTavernApplyPlanDraft,
  WorkshopTavernApplyPlanFailure,
} from './tavern-apply-plan';
import type {
  WorkshopTavernApplyWorkerRequestV1,
  WorkshopTavernApplyWorkerResponseV2,
} from './tavern-apply-protocol';

type PlanInput = Parameters<typeof createWorkshopTavernApplyPlanDraft>[0];
type ProposalPlanInput = Extract<PlanInput, { mode: 'proposal' }>;

/** The Worker state a Tavern apply plan is built from, read at request time. */
export type WorkshopTavernApplyRequestState = Readonly<{
  readOnly: boolean;
  latestRevision: number;
  registry: Readonly<{
    descriptor: PlanInput['descriptor'];
    index: Readonly<{ current: PlanInput['index'] }>;
  }> | null;
  snapshot: PlanInput['snapshot'] | null;
  recognition: PlanInput['recognition'] | null;
  binding: ProposalPlanInput['binding'] | null;
  proposal: ProposalPlanInput['proposal'] | null;
  evidenceClosure: PlanInput['evidenceClosure'];
  packageContent: ProposalPlanInput['packageContent'];
  /** Projected only once the request is known to target the current snapshot. */
  createProjection(): LocalPreviewProjectionV1;
}>;

export type WorkshopTavernApplyRequestOutcome = Readonly<{
  response: WorkshopTavernApplyWorkerResponseV2;
  transfer: readonly Transferable[];
}>;

/**
 * Answers one Tavern apply-plan request from the current Worker state. Plans
 * are built only for the exact current snapshot and session revision; every
 * other request receives a typed error instead of a plan.
 */
export function respondToTavernApplyRequest(
  request: WorkshopTavernApplyWorkerRequestV1,
  state: WorkshopTavernApplyRequestState,
): WorkshopTavernApplyRequestOutcome {
  const reject = (
    code: 'not-ready' | 'snapshot-invalid' | 'not-valid',
  ): WorkshopTavernApplyRequestOutcome => Object.freeze({
    response: {
      source: request.source,
      type: 'error',
      requestId: request.requestId,
      sessionRevision: request.sessionRevision,
      code,
    },
    transfer: [],
  });
  const { registry, snapshot } = state;
  if (
    state.readOnly
    || request.sessionRevision !== state.latestRevision
    || registry === null
    || snapshot === null
    || snapshot.format !== 'workshop-tavern-snapshot'
    || snapshot.tavern?.snapshotId !== request.snapshotId
  ) {
    return reject(
      request.sessionRevision === state.latestRevision
        ? 'not-ready'
        : 'snapshot-invalid',
    );
  }

  try {
    const capability = state.createProjection().capabilities.tavernApply;
    if (capability === null) return reject('not-valid');
    const recognition = state.recognition;
    if (recognition === null) return reject('not-ready');
    let response: WorkshopTavernApplyWorkerResponseV2;
    if (capability.mode === 'package-removal') {
      response = createWorkshopTavernApplyPlanDraft({
        mode: 'remove-packages',
        requestId: request.requestId,
        snapshotId: request.snapshotId,
        sessionRevision: request.sessionRevision,
        descriptor: registry.descriptor,
        index: registry.index.current,
        snapshot,
        recognition,
        evidenceClosure: state.evidenceClosure,
        removePackageIds: capability.removePackageIds,
      });
    } else {
      const { binding, proposal, evidenceClosure } = state;
      if (binding === null || proposal === null || evidenceClosure === null) {
        return reject('not-ready');
      }
      response = createWorkshopTavernApplyPlanDraft({
        mode: 'proposal',
        requestId: request.requestId,
        snapshotId: request.snapshotId,
        sessionRevision: request.sessionRevision,
        descriptor: registry.descriptor,
        index: registry.index.current,
        snapshot,
        binding,
        recognition,
        proposal,
        evidenceClosure,
        packageContent: state.packageContent,
      });
    }
    return Object.freeze({
      response,
      transfer: response.releaseDocuments.map(({ bytes }) => bytes.buffer)
        .filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer),
    });
  } catch (error) {
    if (!(error instanceof WorkshopTavernApplyPlanFailure)) {
      reportCaughtWorkshopBrowserFailure(error, {
        subsystem: 'tavern',
        operation: 'worker apply planning',
      });
    }
    return Object.freeze({
      response: {
        source: request.source,
        type: 'error',
        requestId: request.requestId,
        sessionRevision: request.sessionRevision,
        code: 'plan-invalid',
        ...(error instanceof Error ? { exception: error } : {}),
        reason: error instanceof WorkshopTavernApplyPlanFailure
          ? error.reason
          : 'plan-contract-invalid',
      },
      transfer: [],
    });
  }
}
