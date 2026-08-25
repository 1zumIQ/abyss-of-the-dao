import 'server-only';

import {
  frozenPublicationPlanDataSchemaV1,
  type FrozenPublicationPlanV1,
  type PublicationBuildProfileV1,
  type PublicationEnvironment,
  type PublicationPublicStoreIdentity,
  type PublicationSourceLineageV1,
} from '@/modules/publication/domain';
import type {
  FrozenWorkshopValidationCatalog,
} from '@/modules/validation/server';

export type WorkshopApprovalPublicationPlanSelection = Readonly<{
  environment: PublicationEnvironment;
  trustDomain: PublicationEnvironment;
  activeKeyId: string;
  publicStoreIdentity: PublicationPublicStoreIdentity;
  publicOrigin: string;
  buildProfile: PublicationBuildProfileV1;
}>;

export type CreateWorkshopApprovalPublicationPlanInput = Readonly<{
  plannedReleaseId: string;
  sourceLineage: PublicationSourceLineageV1;
  approvalCatalog: FrozenWorkshopValidationCatalog['envelope'];
  approvalCatalogHash: string;
  frozenAt: string;
}>;

export type WorkshopApprovalPublicationPlanFactory = Readonly<{
  createPlan: (
    input: CreateWorkshopApprovalPublicationPlanInput,
  ) => FrozenPublicationPlanV1;
}>;

/**
 * Captures only the runtime's non-secret active selection. The resulting plan
 * is a strict current domain value and remains immutable across every retry even if
 * deployment configuration rotates later.
 */
export function createWorkshopApprovalPublicationPlanFactory(
  selection: WorkshopApprovalPublicationPlanSelection,
): WorkshopApprovalPublicationPlanFactory {
  return Object.freeze({
    createPlan(input) {
      return frozenPublicationPlanDataSchemaV1.parse({
        configuration: 'configured',
        plannedReleaseId: input.plannedReleaseId,
        sourceLineage: input.sourceLineage,
        environment: selection.environment,
        trustDomain: selection.trustDomain,
        keyId: selection.activeKeyId,
        buildProfile: selection.buildProfile,
        publicStoreIdentity: selection.publicStoreIdentity,
        publicOrigin: selection.publicOrigin,
        approvalCatalog: input.approvalCatalog,
        approvalCatalogHash: input.approvalCatalogHash,
        frozenAt: input.frozenAt,
      });
    },
  });
}
