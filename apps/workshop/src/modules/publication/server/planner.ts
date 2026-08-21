import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { normalizedPrivateImageMetadataSchemaV2 } from '@/modules/assets/domain';
import {
  buildReleaseArtifactBlobPathname,
  buildReleaseImageBlobPathname,
} from '@/platform/blob';

import {
  requireExecutablePublicationBuildPlan,
  type PublicationArtifactIdentityV1,
  type PublicationObjectDescriptor,
} from '@/modules/publication/domain';
import { decodePersistedPublicationBuildPlan } from './canonical';
import type {
  PublicationPlannedObjectInput,
  PublicationPlanningRead,
} from './persistence';

export type PublicationIdGenerator = () => string;

export type PlannedPublicationBuildInput = Readonly<{
  assets: readonly PublicationPlannedObjectInput[];
  artifact: Readonly<Omit<PublicationPlannedObjectInput, 'object'>>;
}>;

export type PlannedPublicationInventory = Readonly<{
  objectInventoryHash: string;
  objects: readonly PublicationPlannedObjectInput[];
}>;

export class PublicationPlanningError extends Error {
  readonly code = 'PUBLICATION_OBJECT_PLAN_INVALID';

  constructor(options?: ErrorOptions) {
    super('Publication object inventory is inconsistent', options);
    this.name = 'PublicationPlanningError';
  }
}

function sha256Canonical(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

/** Derives every build input and pathname without persisting an incomplete object. */
export function planPublicationBuild(
  input: PublicationPlanningRead,
  generateId: PublicationIdGenerator,
): PlannedPublicationBuildInput {
  try {
    const plan = requireExecutablePublicationBuildPlan(
      decodePersistedPublicationBuildPlan(
        input.buildPlan.envelope,
        input.buildPlan.hash,
      ).data,
    );
    const content = input.submissionContent.data;
    const lineage = plan.sourceLineage;
    if (
      content.package.id !== lineage.packageId
      || content.package.version !== lineage.version
      || input.assets.length !== Object.keys(content.assets).length
    ) {
      throw new PublicationPlanningError();
    }

    const sources = new Map(input.assets.map((source) => [source.assetId, source]));
    const blobIds = new Set<string>();
    const hashes = new Set<string>();
    const assets: PublicationPlannedObjectInput[] = [];
    const sortedAssetIds = Object.keys(content.assets).sort();
    for (const [ordinal, assetId] of sortedAssetIds.entries()) {
      const asset = content.assets[assetId];
      const source = sources.get(assetId);
      if (asset === undefined || source === undefined) {
        throw new PublicationPlanningError();
      }
      const metadata = normalizedPrivateImageMetadataSchemaV2.parse(source.metadata);
      if (
        asset.blobId !== metadata.blobId
        || asset.source.blobId !== metadata.blobId
        || blobIds.has(metadata.blobId)
        || hashes.has(metadata.sha256)
        || source.environment !== plan.environment
      ) {
        throw new PublicationPlanningError();
      }
      blobIds.add(metadata.blobId);
      hashes.add(metadata.sha256);
      const object: PublicationObjectDescriptor = {
        kind: 'asset',
        assetId,
        ...metadata,
      };
      assets.push(Object.freeze({
        objectId: generateId(),
        ordinal,
        pathname: buildReleaseImageBlobPathname({
          packageRecordId: lineage.packageRecordId,
          version: lineage.version,
          sha256: metadata.sha256,
        }),
        object,
      }));
    }

    return Object.freeze({
      assets: Object.freeze(assets),
      artifact: Object.freeze({
        objectId: generateId(),
        ordinal: assets.length,
        pathname: buildReleaseArtifactBlobPathname({
          packageRecordId: lineage.packageRecordId,
          version: lineage.version,
        }),
      }),
    });
  } catch (error) {
    if (error instanceof PublicationPlanningError) throw error;
    throw new PublicationPlanningError({ cause: error });
  }
}

/** Seals the canonical inventory only after the artifact has a complete identity. */
export function completePublicationObjectInventory(
  input: PublicationPlanningRead,
  planned: PlannedPublicationBuildInput,
  artifactIdentity: PublicationArtifactIdentityV1,
): PlannedPublicationInventory {
  try {
    const lineage = input.buildPlan.data.sourceLineage;
    const artifact: PublicationPlannedObjectInput = Object.freeze({
      ...planned.artifact,
      object: Object.freeze({
        kind: 'artifact' as const,
        ...artifactIdentity,
      }),
    });
    const objects = Object.freeze([...planned.assets, artifact]);
    return Object.freeze({
      objectInventoryHash: sha256Canonical({
        schemaVersion: 1,
        releasePublicationId: lineage.releasePublicationId,
        buildPlanHash: input.buildPlan.hash,
        objects: objects.map(({ ordinal, pathname, object }) => ({
          ordinal,
          pathname,
          object,
        })),
      }),
      objects,
    });
  } catch (error) {
    if (error instanceof PublicationPlanningError) throw error;
    throw new PublicationPlanningError({ cause: error });
  }
}
