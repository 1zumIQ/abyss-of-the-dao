import type {
  WorkshopTavernApplyPlanV1,
  WorkshopTavernArtifactTransferV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { createWorkshopDymodTransportVerifier } from '@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier';

import type { WorkshopTavernArtifactVerifier } from '../controller';

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const snapshot = new Uint8Array(bytes.byteLength);
  snapshot.set(bytes);
  return bytesToHex(
    new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', snapshot.buffer)),
  );
}

function releaseKey(
  release: Pick<
    WorkshopTavernArtifactTransferV1['release'],
    'packageId' | 'version'
  >,
): string {
  return `${release.packageId}\u0000${release.version}`;
}

/**
 * Transport identity gate used before the format verifier. The complete
 * `.dymod` signature/ZIP/closure verifier is composed at this same port by the
 * controller bundle; this gate makes byte-length/hash binding non-optional.
 */
export function createWorkshopTransportArtifactVerifier(
  publicKeyRegistry: unknown,
  verifyDymod?: WorkshopTavernArtifactVerifier['verify'],
): WorkshopTavernArtifactVerifier {
  const dymodVerifier = createWorkshopDymodTransportVerifier(
    publicKeyRegistry,
  );
  return Object.freeze({
    async verify(input: Readonly<{
      plan: WorkshopTavernApplyPlanV1;
      artifacts: readonly WorkshopTavernArtifactTransferV1[];
    }>): Promise<void> {
      const selected = new Map(input.plan.packages.map(({ release }) => [
        releaseKey(release),
        release,
      ]));
      for (const artifact of input.artifacts) {
        const release = selected.get(releaseKey(artifact.release));
        if (
          !release
          || artifact.release.packageId !== release.packageId
          || artifact.release.version !== release.version
          || artifact.release.artifact.sha256 !== release.artifact.sha256
          || artifact.release.artifact.byteLength !== release.artifact.byteLength
          || artifact.release.artifact.mediaType !== release.artifact.mediaType
          || artifact.release.releaseDocumentSha256
            !== release.releaseDocumentSha256
          || artifact.artifactBytes.byteLength !== release.artifact.byteLength
          || await sha256(artifact.artifactBytes) !== release.artifact.sha256
          || await sha256(artifact.releaseDocumentBytes)
            !== release.releaseDocumentSha256
        ) {
          throw new TypeError('Artifact transport identity mismatch');
        }
      }
      await dymodVerifier.verify(input);
      if (verifyDymod) await verifyDymod(input);
    },
  });
}
