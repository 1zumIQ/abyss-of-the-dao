import {
  createWorkshopDymodTransportVerifier,
  type WorkshopDymodVerifiedTransport,
} from '@daoyuan/rules/transport/verifier';
import * as Effect from 'effect/Effect';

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
    verify(
      input: WorkshopTransportArtifactVerifierInput,
    ): Effect.Effect<WorkshopDymodVerifiedTransport, unknown> {
      // Catalog's verifier is Promise-based; its failures stay as raised.
      return Effect.tryPromise({
        try: () => dymodVerifier.verify({
          plan: input.plan,
          registrySnapshot: input.registrySnapshot,
          artifacts: input.artifacts,
        }),
        catch: (cause) => cause,
      });
    },
  });
}
