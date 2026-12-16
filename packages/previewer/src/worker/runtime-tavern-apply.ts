import {
  boundedWorkshopTavernEvidenceId,
  workshopTavernApplyEvidenceOmissionV1,
  workshopTavernApplyPlanFailureEvidenceSchemaV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';
import type { createLocalPreviewProjectionV1, LocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';
import type { WorkshopPreviewWorkerFailureReporter } from './failure-reporter';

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
type ProposalPlanInput = Extract<PlanInput, { mode: 'proposal' }>;
type PlanDraft = ReturnType<typeof createWorkshopTavernApplyPlanDraft>;
type PreflightRejection = ReturnType<NonNullable<Parameters<typeof createLocalPreviewProjectionV1>[0]['preflightTavernApplyPlan']>>;

/** The Worker state a Tavern apply plan is built from, read at request time. */
type WorkshopTavernApplyRequestState = Readonly<{
  readOnly: boolean;
  reportFailure: WorkshopPreviewWorkerFailureReporter;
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
  /** What the Worker derived about in-place replacements after the last commit. */
  replacements: PlanInput['replacements'];
  /** Projected only once the request is known to target the current snapshot. */
  createProjection(): LocalPreviewProjectionV1;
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
  preflight: WorkshopTavernApplyPreflight,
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
    let draft: PlanDraft;
    if (capability.mode === 'package-removal') {
      draft = createWorkshopTavernApplyPlanDraft({
        mode: 'remove-packages',
        snapshotId: request.snapshotId,
        descriptor: registry.descriptor,
        index: registry.index.current,
        snapshot,
        recognition,
        evidenceClosure: state.evidenceClosure,
        removePackageIds: capability.removePackageIds,
        replacements: state.replacements,
        packageContent: state.packageContent,
      });
    } else {
      const input = proposalPlanInput(state);
      if (input === null) return reject('not-ready');
      draft = preflight.proposalPlan(input);
    }
    const response = createWorkshopTavernApplyPlanResponse(request, draft);
    return Object.freeze({
      response,
      transfer: response.releaseDocuments.map(({ bytes }) => bytes.buffer)
        .filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer),
    });
  } catch (error) {
    // An expected rejection is reported once, by the page; an unexpected
    // failure is also recorded here, and the page reuses this record's ID.
    const failureId = error instanceof WorkshopTavernApplyPlanFailure
      ? null
      : state.reportFailure(error, {
          subsystem: 'tavern',
          operation: 'worker apply planning',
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

/** The Worker state a Tavern apply preflight reads, at projection time. */
type WorkshopTavernApplyPreflightState = Omit<
  WorkshopTavernApplyRequestState,
  'readOnly' | 'createProjection' | 'reportFailure' | 'latestRevision'
>;

function proposalPlanInput(state: WorkshopTavernApplyPreflightState): ProposalPlanInput | null {
  const { registry, snapshot, recognition, binding, proposal, evidenceClosure, packageContent, replacements } = state;
  if (
    registry === null
    || snapshot?.format !== 'workshop-tavern-snapshot'
    || !snapshot.tavern
    || recognition === null
    || binding === null
    || proposal === null
    || evidenceClosure === null
  ) return null;
  return {
    mode: 'proposal',
    snapshotId: snapshot.tavern.snapshotId,
    descriptor: registry.descriptor,
    index: registry.index.current,
    snapshot,
    recognition,
    binding,
    proposal,
    evidenceClosure,
    packageContent,
    replacements,
  };
}

function proposalPlanDependencies(input: ProposalPlanInput): readonly unknown[] {
  return [
    input.snapshotId,
    input.descriptor,
    input.index,
    input.snapshot,
    input.recognition,
    input.binding,
    input.proposal,
    input.evidenceClosure,
    input.replacements,
    // The runtime updates this map in place. Its values are immutable.
    ...[...input.packageContent].flat(),
  ];
}

/**
 * Shares one validated proposal draft between projection preflight and Save.
 */
export class WorkshopTavernApplyPreflight {
  readonly #reportFailure: WorkshopPreviewWorkerFailureReporter;
  #planMemo: Readonly<{
    dependencies: readonly unknown[];
    draft: PlanDraft | null;
    rejection: PreflightRejection;
  }> | null = null;

  constructor(reportFailure: WorkshopPreviewWorkerFailureReporter) {
    this.#reportFailure = reportFailure;
  }

  /**
   * Builds the same proposal plan Save would request, so the verdict cannot
   * report checks passed for a plan the Worker would then reject.
   */
  plan(
    state: WorkshopTavernApplyPreflightState,
  ): PreflightRejection {
    const input = proposalPlanInput(state);
    if (input === null) {
      this.#planMemo = null;
      return null;
    }
    const dependencies = proposalPlanDependencies(input);
    const previous = this.#matchingPlanMemo(dependencies);
    if (previous !== null) return previous.rejection;
    try {
      this.#rememberProposalPlan(input, dependencies);
      return null;
    } catch (error) {
      if (!(error instanceof WorkshopTavernApplyPlanFailure)) {
        this.#reportFailure(error, {
          subsystem: 'tavern',
          operation: 'worker apply plan preflight',
        });
      }
      const rejection = {
        code: error instanceof WorkshopTavernApplyPlanFailure && error.sourceFailure
          ? 'TAVERN_APPLY_SOURCE_UNVERIFIED' as const
          : 'TAVERN_APPLY_PLAN_INVALID' as const,
        rejection: workshopTavernApplyPlanRejectionV1(error),
      };
      this.#planMemo = { dependencies, draft: null, rejection };
      return rejection;
    }
  }

  proposalPlan(input: ProposalPlanInput): PlanDraft {
    const dependencies = proposalPlanDependencies(input);
    return this.#matchingPlanMemo(dependencies)?.draft
      ?? this.#rememberProposalPlan(input, dependencies);
  }

  #matchingPlanMemo(dependencies: readonly unknown[]) {
    const previous = this.#planMemo;
    return previous?.dependencies.length === dependencies.length
      && previous.dependencies.every((value, index) => value === dependencies[index])
      ? previous
      : null;
  }

  #rememberProposalPlan(input: ProposalPlanInput, dependencies: readonly unknown[]): PlanDraft {
    const draft = createWorkshopTavernApplyPlanDraft(input);
    this.#planMemo = { dependencies, draft, rejection: null };
    return draft;
  }

  clear(): void {
    this.#planMemo = null;
  }
}
