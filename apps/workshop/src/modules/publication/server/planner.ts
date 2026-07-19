import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { normalizedPrivateImageMetadataSchemaV1 } from '@/modules/assets/domain';
import {
  buildReleaseArtifactBlobPathname,
  buildReleaseImageBlobPathname,
} from '@/platform/blob';

import {
  frozenPublicationPlanDataSchemaV2,
  publicationBuildPlanCodec,
  type PublicationObjectDescriptorV1,
} from '@/modules/publication/domain';
import type {
  PublicationPlannedObjectInput,
  PublicationPlanningRead,
} from './persistence';

export type PublicationIdGenerator = () => string;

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

function sameHash(left: string, right: string): boolean {
  try {
    return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
  } catch {
    return false;
  }
}

/** Creates the complete immutable pathname inventory before the first write. */
export function planPublicationObjects(
  input: PublicationPlanningRead,
  generateId: PublicationIdGenerator,
): PlannedPublicationInventory {
  try {
    const plan = frozenPublicationPlanDataSchemaV2.parse(input.buildPlan);
    const encodedPlan = publicationBuildPlanCodec.encode(plan);
    if (!sameHash(sha256Canonical(encodedPlan), input.buildPlanHash)) {
      throw new PublicationPlanningError();
    }
    const content = input.submissionContent;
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
    const planned: PublicationPlannedObjectInput[] = [];
    const sortedAssetIds = Object.keys(content.assets).sort();
    for (const [ordinal, assetId] of sortedAssetIds.entries()) {
      const asset = content.assets[assetId];
      const source = sources.get(assetId);
      if (asset === undefined || source === undefined) {
        throw new PublicationPlanningError();
      }
      const metadata = normalizedPrivateImageMetadataSchemaV1.parse(source.metadata);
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
      const object: PublicationObjectDescriptorV1 = {
        kind: 'asset',
        assetId,
        ...metadata,
      };
      planned.push(Object.freeze({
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

    planned.push(Object.freeze({
      objectId: generateId(),
      ordinal: planned.length,
      pathname: buildReleaseArtifactBlobPathname({
        packageRecordId: lineage.packageRecordId,
        version: lineage.version,
      }),
      object: Object.freeze({
        kind: 'artifact' as const,
        sha256: null,
        byteLength: null,
      }),
    }));
    const objects = Object.freeze(planned);
    return Object.freeze({
      objectInventoryHash: sha256Canonical({
        schemaVersion: 1,
        releasePublicationId: lineage.releasePublicationId,
        buildPlanHash: input.buildPlanHash,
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
