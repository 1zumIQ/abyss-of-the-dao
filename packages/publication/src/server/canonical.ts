import 'server-only';

import * as z from 'zod';

import {
  publicationBuildCodec,
} from '@daoyuan/publication/domain';
import {
  publicationBuildPlanCodec,
} from '@daoyuan/publication/domain/build-plan';
import {
  publicationFailureCodec,
} from '@daoyuan/publication/domain/shared';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

/** Publication retains identities across awaits, not serialized source bodies. */
export function publicationCanonicalIdentity(value: unknown) {
  const { sha256, payloadBytes } = canonicalJsonIdentity(value);
  return Object.freeze({ sha256, payloadBytes });
}

/** The hashed members of a plan or build wire; its codec admits the version afterwards. */
const publicationBuildPlanIdentityWireSchema = z.object({
  data: z.object({
    // Absent from a plan that names its CardManifests by stored hash; that
    // catalog's hash is verified when the plan's reader materializes it.
    approvalCatalog: z.unknown().optional(),
    approvalCatalogHash: z.string(),
    buildProfile: z.unknown(),
  }),
});

const publicationBuildIdentityWireSchema = z.object({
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

type PublicationCanonicalErrorCode =
  | 'PUBLICATION_BUILD_HASH_MISMATCH'
  | 'PUBLICATION_BUILD_PLAN_HASH_MISMATCH'
  | 'PUBLICATION_BUILD_PROFILE_HASH_MISMATCH'
  | 'PUBLICATION_FAILURE_HASH_MISMATCH'
  | 'PUBLICATION_MANIFEST_HASH_MISMATCH'
  | 'PUBLICATION_MANIFEST_PAYLOAD_BYTES_MISMATCH'
  | 'PUBLICATION_APPROVAL_CATALOG_HASH_MISMATCH';

class PublicationCanonicalError extends Error {
  readonly _tag = 'PublicationCanonicalError';

  constructor(readonly code: PublicationCanonicalErrorCode, options?: ErrorOptions) {
    super(code, options);
    this.name = 'PublicationCanonicalError';
  }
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
  if (wire.data.approvalCatalog !== undefined) {
    requireHash(
      wire.data.approvalCatalog,
      wire.data.approvalCatalogHash,
      'PUBLICATION_APPROVAL_CATALOG_HASH_MISMATCH',
    );
  }
  return wire;
}

/** Verifies the persisted wire identity before decoding. */
export function decodePersistedPublicationFailure(
  persisted: unknown,
  expectedHash: string,
) {
  requireHash(persisted, expectedHash, 'PUBLICATION_FAILURE_HASH_MISMATCH');
  return publicationFailureCodec.decode(persisted);
}

/** Decodes a nullable failure column pair; its envelope and hash are present or absent together. */
export function decodeOptionalPersistedPublicationFailure(persisted: unknown, expectedHash: string | null) {
  if (persisted === null && expectedHash === null) return null;
  if (persisted === null || expectedHash === null) {
    throw new TypeError('Publication attempt failure identity is invalid');
  }
  return decodePersistedPublicationFailure(persisted, expectedHash);
}

/** Verifies the current plan and any embedded catalog before decoding. */
export function decodePersistedPublicationBuildPlan(
  persisted: unknown,
  expectedHash: string,
) {
  requireCurrentBuildPlanWire(persisted, expectedHash);
  return publicationBuildPlanCodec.decode(persisted);
}

/** Verifies the build, nested plan/profile, and signed manifest wire identities. */
export function decodePersistedPublicationBuild(
  persisted: unknown,
  expectedHash: string,
) {
  requireHash(persisted, expectedHash, 'PUBLICATION_BUILD_HASH_MISMATCH');
  verifyPublicationBuildIdentities(persisted);
  return publicationBuildCodec.decode(persisted);
}

/** Bind nested original wire values, including additive fields, to the sealed build. */
function verifyPublicationBuildIdentities(persisted: unknown): void {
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
}
