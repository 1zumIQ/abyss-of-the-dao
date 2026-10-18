import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  publicationBuildCodec,
  publicationBuildPlanReadCodec,
  publicationFailureCodec,
} from '@/modules/publication/domain';

const publicationBuildPlanIdentityWireSchema = z.object({
  schemaVersion: z.literal(2),
  data: z.object({
    approvalCatalog: z.unknown(),
    approvalCatalogHash: z.string(),
    buildProfile: z.unknown(),
  }),
});

const publicationBuildIdentityWireSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    buildPlan: z.unknown(),
    buildPlanHash: z.string(),
    buildProfileHash: z.string(),
    signedManifest: z.object({
      manifest: z.unknown(),
      sha256: z.string(),
      byteLength: z.number().int().positive().safe(),
    }),
  }),
});

export type PublicationCanonicalErrorCode =
  | 'PUBLICATION_BUILD_HASH_MISMATCH'
  | 'PUBLICATION_BUILD_PLAN_HASH_MISMATCH'
  | 'PUBLICATION_BUILD_PROFILE_HASH_MISMATCH'
  | 'PUBLICATION_FAILURE_HASH_MISMATCH'
  | 'PUBLICATION_MANIFEST_HASH_MISMATCH'
  | 'PUBLICATION_MANIFEST_PAYLOAD_BYTES_MISMATCH'
  | 'PUBLICATION_APPROVAL_CATALOG_HASH_MISMATCH';

export class PublicationCanonicalError extends Error {
  constructor(readonly code: PublicationCanonicalErrorCode) {
    super(code);
    this.name = 'PublicationCanonicalError';
  }
}

export function publicationCanonicalIdentity(value: unknown): Readonly<{
  canonicalJson: string;
  sha256: string;
  payloadBytes: number;
}> {
  const canonicalJson = requireCanonicalJson(value);
  return Object.freeze({
    canonicalJson,
    sha256: createHash('sha256').update(canonicalJson, 'utf8').digest('hex'),
    payloadBytes: Buffer.byteLength(canonicalJson, 'utf8'),
  });
}

function requireHash(
  value: unknown,
  expectedHash: string,
  code: PublicationCanonicalErrorCode,
) {
  const identity = publicationCanonicalIdentity(value);
  if (identity.sha256 !== expectedHash) throw new PublicationCanonicalError(code);
  return identity;
}

function requireCurrentBuildPlanWire(persisted: unknown, expectedHash: string) {
  requireHash(
    persisted,
    expectedHash,
    'PUBLICATION_BUILD_PLAN_HASH_MISMATCH',
  );
  const wire = publicationBuildPlanIdentityWireSchema.parse(persisted);
  requireHash(
    wire.data.approvalCatalog,
    wire.data.approvalCatalogHash,
    'PUBLICATION_APPROVAL_CATALOG_HASH_MISMATCH',
  );
  return wire;
}

/** Verifies historical wire identity before any additive-field stripping. */
export function decodePersistedPublicationFailure(
  persisted: unknown,
  expectedHash: string,
) {
  requireHash(persisted, expectedHash, 'PUBLICATION_FAILURE_HASH_MISMATCH');
  return publicationFailureCodec.decode(persisted);
}

/**
 * V1 has no nested catalog identity. V2 verifies its raw catalog before the
 * build-plan codec may strip same-version additions from either envelope.
 */
export function decodePersistedPublicationBuildPlan(
  persisted: unknown,
  expectedHash: string,
) {
  requireHash(
    persisted,
    expectedHash,
    'PUBLICATION_BUILD_PLAN_HASH_MISMATCH',
  );
  const version = z.object({ schemaVersion: z.number().int() }).parse(persisted).schemaVersion;
  if (version === 2) {
    const wire = publicationBuildPlanIdentityWireSchema.parse(persisted);
    requireHash(
      wire.data.approvalCatalog,
      wire.data.approvalCatalogHash,
      'PUBLICATION_APPROVAL_CATALOG_HASH_MISMATCH',
    );
  }
  return publicationBuildPlanReadCodec.decode(persisted);
}

/** Verifies the build, nested plan/profile, and signed manifest wire identities. */
export function decodePersistedPublicationBuild(
  persisted: unknown,
  expectedHash: string,
) {
  requireHash(persisted, expectedHash, 'PUBLICATION_BUILD_HASH_MISMATCH');
  const wire = publicationBuildIdentityWireSchema.parse(persisted);
  const buildPlanWire = requireCurrentBuildPlanWire(
    wire.data.buildPlan,
    wire.data.buildPlanHash,
  );
  requireHash(
    buildPlanWire.data.buildProfile,
    wire.data.buildProfileHash,
    'PUBLICATION_BUILD_PROFILE_HASH_MISMATCH',
  );
  const manifestIdentity = requireHash(
    wire.data.signedManifest.manifest,
    wire.data.signedManifest.sha256,
    'PUBLICATION_MANIFEST_HASH_MISMATCH',
  );
  if (manifestIdentity.payloadBytes !== wire.data.signedManifest.byteLength) {
    throw new PublicationCanonicalError('PUBLICATION_MANIFEST_PAYLOAD_BYTES_MISMATCH');
  }
  return publicationBuildCodec.decode(persisted);
}
