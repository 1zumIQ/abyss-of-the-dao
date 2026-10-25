import {
  boundedWorkshopTavernEvidenceId,
  workshopTavernApplyEvidenceOmissionV1,
  workshopTavernApplyPlanFailureEvidenceSchemaV1,
  type LocalPreviewTavernApplyRejectionV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';
import type { LocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';
import type { WorkshopPreviewWorkerFailureReporter } from './failure-reporter';

import {
  createWorkshopTavernApplyPlanDraft,
  preflightWorkshopTavernApplySourceV1,
  workshopTavernApplyPlanRejectionV1,
  WorkshopTavernApplyPlanFailure,
  type WorkshopTavernApplySourceInputV1,
} from './tavern-apply-plan';
import { workshopTavernUnavailableInputEvidence } from './tavern-apply-evidence';
import { projectWorkshopWorkerException } from './worker-exception';
import type {
  WorkshopTavernApplyWorkerRequestV1,
  WorkshopTavernApplyWorkerResponseV3,
} from './tavern-apply-protocol';

type PlanInput = Parameters<typeof createWorkshopTavernApplyPlanDraft>[0];
type ProposalPlanInput = Extract<PlanInput, { mode: 'proposal' }>;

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
  /** Projected only once the request is known to target the current snapshot. */
  createProjection(): LocalPreviewProjectionV1;
}>;

type WorkshopTavernApplyRequestOutcome = Readonly<{
  response: WorkshopTavernApplyWorkerResponseV3;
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
    let response: WorkshopTavernApplyWorkerResponseV3;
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
  request: WorkshopTavernApplyWorkerRequestV1,
  error: unknown,
  failureId: string | null = null,
): Extract<WorkshopTavernApplyWorkerResponseV3, { type: 'error' }> {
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
  'readOnly' | 'createProjection' | 'reportFailure'
>;

/**
 * Memoizes the Tavern apply preflights the projection reads, so the verdict
 * reflects the plan Save would request without rebuilding it per projection.
 */
export class WorkshopTavernApplyPreflight {
  readonly #reportFailure: WorkshopPreviewWorkerFailureReporter;
  #sourceReadinessMemo: Readonly<{
    input: WorkshopTavernApplySourceInputV1;
    rejection: LocalPreviewTavernApplyRejectionV1 | null;
  }> | null = null;
  #planMemo: Readonly<{
    dependencies: readonly unknown[];
    rejection: LocalPreviewTavernApplyRejectionV1 | null;
  }> | null = null;

  constructor(reportFailure: WorkshopPreviewWorkerFailureReporter) {
    this.#reportFailure = reportFailure;
  }

  source(
    state: WorkshopTavernApplyPreflightState,
  ): LocalPreviewTavernApplyRejectionV1 | null {
    const { registry, snapshot, recognition } = state;
    if (
      registry === null
      || snapshot?.format !== 'workshop-tavern-snapshot'
      || recognition === null
    ) {
      this.#sourceReadinessMemo = null;
      const evidence = workshopTavernUnavailableInputEvidence(
        snapshot?.format === 'workshop-tavern-snapshot' ? snapshot : null,
        [
          ...(registry === null ? ['registry-snapshot' as const] : []),
          ...(snapshot?.format === 'workshop-tavern-snapshot' ? [] : ['tavern-snapshot' as const]),
          ...(recognition === null ? ['installation-recognition' as const] : []),
        ],
      );
      return Object.freeze({
        reason: 'source-evidence-unavailable',
        packageId: null,
        entryId: null,
        ...(evidence === undefined ? {} : { evidence }),
      });
    }
    const index = registry.index.current;
    const evidenceClosure = state.evidenceClosure;
    const previous = this.#sourceReadinessMemo;
    if (
      previous?.input.index === index
      && previous.input.snapshot === snapshot
      && previous.input.recognition === recognition
      && previous.input.evidenceClosure === evidenceClosure
    ) {
      return previous.rejection;
    }
    const input: WorkshopTavernApplySourceInputV1 = {
      index,
      snapshot,
      recognition,
      evidenceClosure,
    };
    const rejection = preflightWorkshopTavernApplySourceV1(input);
    // Capture inputs are immutable. Apply planning still repeats validation.
    this.#sourceReadinessMemo = { input, rejection };
    return rejection;
  }

  /**
   * Builds the same proposal plan Save would request, so the verdict cannot
   * report checks passed for a plan the Worker would then reject.
   */
  plan(
    state: WorkshopTavernApplyPreflightState,
  ): LocalPreviewTavernApplyRejectionV1 | null {
    const {
      registry,
      snapshot,
      recognition,
      binding,
      proposal,
      evidenceClosure,
    } = state;
    if (
      registry === null
      || snapshot?.format !== 'workshop-tavern-snapshot'
      || !snapshot.tavern
      || recognition === null
      || binding === null
      || proposal === null
      || evidenceClosure === null
    ) return null;
    const dependencies = [
      registry.descriptor,
      registry.index.current,
      snapshot,
      recognition,
      binding,
      proposal,
      evidenceClosure,
      ...[...state.packageContent].flat(),
    ];
    const previous = this.#planMemo;
    if (
      previous?.dependencies.length === dependencies.length
      && previous.dependencies.every((value, index) => value === dependencies[index])
    ) {
      return previous.rejection;
    }
    let rejection: LocalPreviewTavernApplyRejectionV1 | null = null;
    try {
      createWorkshopTavernApplyPlanDraft({
        mode: 'proposal',
        requestId: 'local-preview-plan-preflight',
        snapshotId: snapshot.tavern.snapshotId,
        sessionRevision: Math.max(0, state.latestRevision),
        descriptor: registry.descriptor,
        index: registry.index.current,
        snapshot,
        binding,
        recognition,
        proposal,
        evidenceClosure,
        packageContent: state.packageContent,
      });
    } catch (error) {
      if (!(error instanceof WorkshopTavernApplyPlanFailure)) {
        this.#reportFailure(error, {
          subsystem: 'tavern',
          operation: 'worker apply plan preflight',
        });
      }
      rejection = workshopTavernApplyPlanRejectionV1(error);
    }
    // Plan inputs are immutable; Save still rebuilds the plan at request time.
    this.#planMemo = { dependencies, rejection };
    return rejection;
  }

  clear(): void {
    this.#sourceReadinessMemo = null;
    this.#planMemo = null;
  }
}
