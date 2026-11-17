import 'server-only';

import {
  frozenPublicationPlanDataSchemaV4,
  type FrozenPublicationPlan,
  type PublicationBuildProfile,
  type PublicationSourceLineageV1,
} from '@daoyuan/publication/domain/build-plan';
import {
  type PublicationEnvironment,
  type PublicationPublicStoreIdentity,
} from '@daoyuan/publication/domain/shared';
import type { FrozenWorkshopValidationCatalog } from '@daoyuan/validation/server/catalog';

export type WorkshopApprovalPublicationPlanSelection = Readonly<{
  environment: PublicationEnvironment;
  trustDomain: PublicationEnvironment;
  activeKeyId: string;
  publicStoreIdentity: PublicationPublicStoreIdentity;
  publicOrigin: string;
  buildProfile: PublicationBuildProfile;
}>;

type CreateWorkshopApprovalPublicationPlanInput = Readonly<{
  plannedReleaseId: string;
  sourceLineage: PublicationSourceLineageV1;
  approvalCatalog: FrozenWorkshopValidationCatalog['envelope'];
  approvalCatalogHash: string;
  frozenAt: string;
}>;

export type WorkshopApprovalPublicationPlanFactory = Readonly<{
  createPlan: (
    input: CreateWorkshopApprovalPublicationPlanInput,
  ) => FrozenPublicationPlan;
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
      return frozenPublicationPlanDataSchemaV4.parse({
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
