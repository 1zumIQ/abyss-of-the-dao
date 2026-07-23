import 'server-only';

import {
  issueSignedToken,
  presignUrl,
  type IssuedSignedToken,
} from '@vercel/blob';
import { z } from 'zod';

import {
  artifactDownloadCapabilityUrlSchemaV1,
} from '@/modules/registry/domain';
import { publicationObjectPathnameSchema } from '@/modules/publication/domain';

export const ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS = 300_000 as const;

export type PrivateArtifactSigningInput = Readonly<{
  pathname: string;
  issuedAtMs: number;
}>;

export type PrivateArtifactSigningResult = Readonly<{
  url: string;
  validUntil: string;
}>;

export type PrivateArtifactSigner = (
  input: PrivateArtifactSigningInput,
) => Promise<PrivateArtifactSigningResult>;

export type PrivateArtifactSignerOperations = Readonly<{
  issueSignedToken: (options: Readonly<{
    pathname: string;
    operations: readonly ['get'];
    validUntil: number;
    token: string;
  }>) => Promise<IssuedSignedToken>;
  presignUrl: (
    token: Pick<IssuedSignedToken, 'clientSigningToken' | 'delegationToken'>,
    options: Readonly<{
      access: 'private';
      operation: 'get';
      pathname: string;
      validUntil: number;
    }>,
  ) => Promise<Readonly<{ presignedUrl: string }>>;
}>;

const privateBlobTokenSchema = z.string().min(1).max(4_096).regex(/^\S+$/u);

const defaultOperations: PrivateArtifactSignerOperations = Object.freeze({
  issueSignedToken: (options) => issueSignedToken({
    ...options,
    operations: [...options.operations],
  }),
  presignUrl,
});

/**
 * Produces one exact-path, GET-only, five-minute private Blob capability.
 * Delegation/client signing material never leaves this function.
 */
export function createPrivateArtifactSigner(options: Readonly<{
  token: string;
  now?: () => number;
  operations?: PrivateArtifactSignerOperations;
}>): PrivateArtifactSigner {
  const token = privateBlobTokenSchema.parse(options.token);
  const now = options.now ?? Date.now;
  const operations = options.operations ?? defaultOperations;

  return async ({ pathname: rawPathname, issuedAtMs }) => {
    const pathname = publicationObjectPathnameSchema.parse(rawPathname);
    const issuedAt = issuedAtMs;
    if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) {
      throw new TypeError('Artifact signer clock is invalid');
    }
    if (Math.abs(now() - issuedAt) > 5_000) {
      throw new TypeError('Artifact signer request time is stale');
    }
    const validUntilMs = issuedAt + ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS;
    const signed = await operations.issueSignedToken({
      pathname,
      operations: ['get'],
      validUntil: validUntilMs,
      token,
    });
    if (
      signed.validUntil !== validUntilMs
      || typeof signed.clientSigningToken !== 'string'
      || signed.clientSigningToken.length === 0
      || typeof signed.delegationToken !== 'string'
      || signed.delegationToken.length === 0
    ) {
      throw new TypeError('Private Blob delegation does not match requested scope');
    }
    const { presignedUrl } = await operations.presignUrl(signed, {
      access: 'private',
      operation: 'get',
      pathname,
      validUntil: validUntilMs,
    });
    const url = artifactDownloadCapabilityUrlSchemaV1.parse(presignedUrl);
    const parsedUrl = new URL(url);
    if (
      parsedUrl.pathname !== `/${pathname}`
      || parsedUrl.search.length === 0
    ) {
      throw new TypeError('Private Blob capability does not identify the exact artifact');
    }
    return Object.freeze({
      url,
      validUntil: new Date(validUntilMs).toISOString(),
    });
  };
}
