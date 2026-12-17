import { createWorkshopDymodTransportVerifier } from '@daoyuan/rules/transport/verifier';

import type { WorkshopTavernArtifactVerifier } from '../controller';

/**
 * Scripts adapter for the shared Catalog authority/format verifier. Catalog is
 * the single owner of RegistrySnapshot membership, transferred byte identity,
 * ReleaseDocument, and `.dymod` closure verification.
 */
export function createWorkshopTransportArtifactVerifier(
  publicKeyRegistry: unknown,
): WorkshopTavernArtifactVerifier {
  const verifier = createWorkshopDymodTransportVerifier(publicKeyRegistry);
  return Object.freeze<WorkshopTavernArtifactVerifier>({
    verify: input => verifier.verifyDecoded(input, 'transfer'),
  });
}
