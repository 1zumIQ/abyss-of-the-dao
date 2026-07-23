import type {
  WorkshopTavernApplyPlanV1,
  WorkshopTavernArtifactTransferV1,
} from '@daoyuan/catalog/embed/protocol';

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
  release: WorkshopTavernArtifactTransferV1['release'],
): string {
  return `${release.packageId}\u0000${release.version}`;
}

/**
 * Transport identity gate used before the format verifier. The complete
 * `.dymod` signature/ZIP/closure verifier is composed at this same port by the
 * controller bundle; this gate makes byte-length/hash binding non-optional.
 */
export function createWorkshopTransportArtifactVerifier(
  verifyDymod?: WorkshopTavernArtifactVerifier['verify'],
): WorkshopTavernArtifactVerifier {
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
          || artifact.artifactBytes.byteLength !== release.artifact.byteLength
          || await sha256(artifact.artifactBytes) !== release.artifact.sha256
          || await sha256(artifact.releaseDocumentBytes)
            !== release.releaseDocumentSha256
        ) {
          throw new TypeError('Artifact transport identity mismatch');
        }
      }
      if (verifyDymod) await verifyDymod(input);
    },
  });
}
