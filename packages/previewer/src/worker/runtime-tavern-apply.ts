import {
  boundedWorkshopTavernEvidenceId,
  workshopTavernApplyEvidenceOmissionV1,
  workshopTavernApplyPlanFailureEvidenceSchemaV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';
import type { LocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';
import type { createLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/projection';
import type { WorkshopPreviewWorkerFailureReporter } from './failure-reporter';
import type { WorkshopPreviewRegistryState } from './runtime-registry';

import {
  createWorkshopTavernApplyPlanDraft,
  createWorkshopTavernApplyPlanResponse,
  workshopTavernApplyPlanRejectionV1,
  WorkshopTavernApplyPlanFailure,
} from './tavern-apply-plan';
import { projectWorkshopWorkerException } from './worker-exception';
import type {
  WorkshopTavernApplyWorkerRequest,
  WorkshopTavernApplyWorkerResponse,
} from './tavern-apply-protocol';

type PlanInput = Parameters<typeof createWorkshopTavernApplyPlanDraft>[0];
type ApplyCapability = NonNullable<LocalPreviewProjectionV1['capabilities']['tavernApply']>;
type PlanDraft = ReturnType<typeof createWorkshopTavernApplyPlanDraft>;
type PreflightRejection = ReturnType<NonNullable<Parameters<typeof createLocalPreviewProjectionV1>[0]['preflightTavernApplyPlan']>>;

type ProposalInput = Extract<PlanInput, { mode: 'proposal' }>;
export type WorkshopTavernApplyState = Readonly<{
  registry: Pick<WorkshopPreviewRegistryState, 'descriptor' | 'index'> | null;
  reportFailure: WorkshopPreviewWorkerFailureReporter;
  recognition: PlanInput['recognition'] | null;
  binding: ProposalInput['binding'] | null;
  snapshot: PlanInput['snapshot'] | null;
  proposalState: ProposalInput['proposal'] | null;
  evidenceClosure: PlanInput['evidenceClosure'];
  packageContent: ProposalInput['packageContent'];
  replacements: PlanInput['replacements'] | null;
  latestRevision: number;
  readOnly: boolean;
}>;

type WorkshopTavernApplyRequestState = Pick<WorkshopTavernApplyState,
  'readOnly' | 'latestRevision' | 'reportFailure' | 'registry' | 'snapshot'
> & Readonly<{
  currentDraft(): PlanDraft | null;
}>;

type WorkshopTavernApplyRequestOutcome = Readonly<{
  response: WorkshopTavernApplyWorkerResponse;
  transfer: readonly Transferable[];
}>;

/**
 * Answers one Tavern apply-plan request from the current Worker state. Plans
 * are built only for the exact current snapshot and session revision; every
 * other request receives a typed error instead of a plan.
 */
export function respondToTavernApplyRequest(
  request: WorkshopTavernApplyWorkerRequest,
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
    const draft = state.currentDraft();
    if (!draft) return reject('not-valid');
    const response = createWorkshopTavernApplyPlanResponse(request, draft);
    return Object.freeze({
      response,
      transfer: [...response.releaseDocuments, ...response.historicalDocuments ?? []].map(({ bytes }) => bytes.buffer)
        .filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer),
    });
  } catch (error) {
    // An expected rejection is reported once, by the page; an unexpected
    // failure is also recorded here, and the page reuses this record's ID.
    const failureId = error instanceof WorkshopTavernApplyPlanFailure
      ? null
      : state.reportFailure(error, {
          subsystem: 'session',
          operation: 'tavern_apply_plan',
        });
    return Object.freeze({
      response: workshopTavernApplyPlanErrorResponse(request, error, failureId),
      transfer: [],
    });
  }
}

/**
 * The plan-invalid reply for one rejected request. The rejected subject and
 * evidence are explicit fields: structured clone keeps neither an Error's own
 * fields nor its class name, and WebKit also drops its cause.
 */
export function workshopTavernApplyPlanErrorResponse(
  request: WorkshopTavernApplyWorkerRequest,
  error: unknown,
  failureId: string | null = null,
): Extract<WorkshopTavernApplyWorkerResponse, { type: 'error' }> {
  const rejection = workshopTavernApplyPlanRejectionV1(error);
  const evidence = workshopTavernApplyPlanFailureEvidenceSchemaV1.safeParse(
    rejection.evidence,
  );
  return {
    source: request.source,
    type: 'error',
    requestId: request.requestId,
    sessionRevision: request.sessionRevision,
    code: 'plan-invalid',
    ...(failureId ? { failureId } : {}),
    ...(error instanceof Error ? { exception: projectWorkshopWorkerException(error) } : {}),
    reason: rejection.reason,
    ...(rejection.packageId === null
      ? {}
      : {
          subject: {
            packageId: boundedWorkshopTavernEvidenceId(rejection.packageId),
            entryId: rejection.entryId === null
              ? null
              : boundedWorkshopTavernEvidenceId(rejection.entryId),
          },
        }),
    // Evidence the reply schema refuses is not sent partially; the reply says
    // which evidence was omitted and where its schema failed.
    ...(rejection.evidence === undefined
      ? {}
      : evidence.success
        ? { evidence: evidence.data }
        : { evidenceOmission: workshopTavernApplyEvidenceOmissionV1(rejection.evidence, evidence.error) }),
  };
}

function planInput(
  state: WorkshopTavernApplyState,
  capability: ApplyCapability,
): PlanInput | null {
  const { registry, snapshot, recognition, binding, proposalState: proposal, evidenceClosure, packageContent } = state;
  if (!registry || !snapshot?.tavern || recognition === null || !state.replacements) return null;
  const base = {
    snapshotId: snapshot.tavern.snapshotId,
    descriptor: registry.descriptor,
    index: registry.index.current,
    snapshot,
    recognition,
    evidenceClosure,
    packageContent,
    replacements: state.replacements,
  };
  if (capability.mode === 'package-removal') {
    return { ...base, mode: 'remove-packages', removePackageIds: capability.removePackageIds };
  }
  if (binding === null || proposal === null || evidenceClosure === null) return null;
  return { ...base, mode: 'proposal', binding, proposal };
}

/** A successful projection keeps the exact draft for Save. A rejection withholds the action. */
export function preflightTavernApplyPlan(
  state: WorkshopTavernApplyState,
  capability: ApplyCapability,
): Readonly<{ draft: PlanDraft | null; rejection: PreflightRejection }> {
  try {
    const input = planInput(state, capability);
    if (!input) throw new WorkshopTavernApplyPlanFailure('card-recognition-invalid');
    return { draft: createWorkshopTavernApplyPlanDraft(input), rejection: null };
  } catch (error) {
    if (!(error instanceof WorkshopTavernApplyPlanFailure)) {
      state.reportFailure(error, {
        subsystem: 'session',
        operation: 'tavern_apply_plan_preflight',
      });
    }
    return {
      draft: null,
      rejection: {
        code: error instanceof WorkshopTavernApplyPlanFailure && error.sourceFailure
          ? 'TAVERN_APPLY_SOURCE_UNVERIFIED'
          : 'TAVERN_APPLY_PLAN_INVALID',
        rejection: workshopTavernApplyPlanRejectionV1(error),
      },
    };
  }
}
