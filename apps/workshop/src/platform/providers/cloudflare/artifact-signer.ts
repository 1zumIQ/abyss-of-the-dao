import 'server-only';

import {
  artifactDownloadCapabilityUrlSchemaV1,
} from '@daoyuan/domain/registry/artifact-download';
import {
  registryArtifactPathnameSchemaV1,
} from '@daoyuan/domain/registry/snapshot';
import {
  ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS,
  type PrivateArtifactSigner,
} from '@/modules/registry/server/private-artifact-signer-port';
import {
  createWorkshopR2Presigner,
} from '@daoyuan/blob/workshop/server/r2-presigner';
import {
  resolveWorkshopR2RuntimeConfig,
} from '@daoyuan/blob/workshop/server/r2-runtime-config';

export function createWorkshopPrivateArtifactSigner(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  now: () => number = Date.now,
): PrivateArtifactSigner {
  const presigner = createWorkshopR2Presigner(
    resolveWorkshopR2RuntimeConfig(environment),
  );
  return async ({ pathname: rawPathname, issuedAtMs }) => {
    const pathname = registryArtifactPathnameSchemaV1.parse(rawPathname);
    if (
      !Number.isSafeInteger(issuedAtMs)
      || issuedAtMs < 0
      || Math.abs(now() - issuedAtMs) > 5_000
    ) {
      throw new TypeError('Artifact signer request time is stale');
    }
    const validUntilMs = issuedAtMs + ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS;
    const request = await presigner.signGet(pathname, validUntilMs);
    const url = artifactDownloadCapabilityUrlSchemaV1.parse(request.url);
    const parsed = new URL(url);
    if (
      !parsed.pathname.endsWith(`/${pathname}`)
      || parsed.search.length === 0
    ) {
      throw new TypeError('R2 capability does not identify the exact artifact');
    }
    return Object.freeze({
      url,
      validUntil: new Date(validUntilMs).toISOString(),
    });
  };
}
