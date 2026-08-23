import {
  createWorkshopDymodTransportVerifier,
  type WorkshopDymodVerifiedTransport,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier';

import type { WorkshopTavernArtifactVerifier } from '../controller';

type WorkshopTransportArtifactVerifierInput = Parameters<
  WorkshopTavernArtifactVerifier['verify']
>[0];

/**
 * Scripts adapter for the shared Catalog authority/format verifier. Catalog is
 * the single owner of RegistrySnapshot membership, transferred byte identity,
 * ReleaseDocument, and `.dymod` closure verification.
 */
export function createWorkshopTransportArtifactVerifier(
  publicKeyRegistry: unknown,
): WorkshopTavernArtifactVerifier {
  const dymodVerifier = createWorkshopDymodTransportVerifier(
    publicKeyRegistry,
  );
  return Object.freeze({
    async verify(
      input: WorkshopTransportArtifactVerifierInput,
    ): Promise<WorkshopDymodVerifiedTransport> {
      const verification = await dymodVerifier.verify({
        plan: input.plan,
        registrySnapshot: input.registrySnapshot,
        artifacts: input.artifacts,
      });
      return verification;
    },
  });
}
