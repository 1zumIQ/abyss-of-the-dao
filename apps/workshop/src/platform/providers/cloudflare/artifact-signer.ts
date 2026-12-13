import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  artifactDownloadCapabilityUrlSchemaV1,
} from '@daoyuan/domain/registry/artifact-download';
import {
  registryArtifactPathnameSchemaV1,
} from '@daoyuan/domain/registry/snapshot';
import {
  ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS,
  type PrivateArtifactSigner,
} from '@daoyuan/registry/server/private-artifact-signer-port';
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
  return ({ pathname: rawPathname, issuedAtMs }) => runPromise(Effect.gen(function* () {
    const pathname = registryArtifactPathnameSchemaV1.parse(rawPathname);
    if (
      !Number.isSafeInteger(issuedAtMs)
      || issuedAtMs < 0
      || Math.abs(now() - issuedAtMs) > 5_000
    ) {
      throw new TypeError('Artifact signer request time is stale');
    }
    const validUntilMs = issuedAtMs + ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS;
    const request = yield* portStep(() => presigner.signGet(pathname, validUntilMs));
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
  }));
}
