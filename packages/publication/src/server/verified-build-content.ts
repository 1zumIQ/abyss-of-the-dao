import 'server-only';

import { deepFreeze } from '@daoyuan/schema/deep-freeze';

import { createHash } from 'node:crypto';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { inspectDymodRawZipProfile } from '@daoyuan/domain/dymod/archive-profile';
import { workshopReleaseDocumentEntrySchemaAt } from '@daoyuan/domain/dymod/contracts';
import {
  dymodEntriesByPath,
  dymodManifestContentVersion,
  withDymodCryptographicJsonPrecondition,
} from '@daoyuan/domain/dymod/manifest-wire';
import { workshopReplacementDocument } from '@daoyuan/domain/entry-patch';
import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import type { DymodManifestVerifier } from '@daoyuan/domain/dymod/signing';
import { normalizedTextSchema, compareUtf16CodeUnits } from '@daoyuan/schema/text';
import type { CompiledDymodContent } from '@daoyuan/domain/dymod/compiler';
import type {
  PublicationFinalizationCheckpoint,
  PublicationFinalizationIdentityFacts,
  PublicationFinalizationRead,
} from './persistence';
import type { PublicationBuildData } from '@daoyuan/publication/domain';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { PublicationArtifactInputError } from './artifact-input-error';

export type PublicationArtifactContent = Pick<CompiledDymodContent, 'entries' | 'readme' | 'styles'>;

/**
 * Reads the exact artifact already admitted by the build's hostile reader and
 * verified object ledger. The signed file inventory is the reusable compiler
 * output: publication must not run the source compiler again to reconstruct it.
 * This is deliberately not a reader for arbitrary, not-yet-verified archives.
 */
export function readVerifiedPublicationArtifact(
  bytes: Uint8Array,
  build: Pick<PublicationBuildData, 'verification' | 'artifact' | 'signedManifest'>,
  verifier: DymodManifestVerifier,
): PublicationArtifactContent {
  try {
    const manifest = build.signedManifest.manifest;
    if (build.verification !== 'hostile_reader_verified'
      || bytes.byteLength !== build.artifact.byteLength
      || createHash('sha256').update(bytes).digest('hex') !== build.artifact.sha256) {
      throw new PublicationArtifactInputError();
    }
    verifier.verify(manifest);
    const raw = inspectDymodRawZipProfile(bytes);
    const manifestEntry = raw.entries[0];
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    const decode = (entry: typeof raw.entries[number]) => decoder.decode(
      bytes.subarray(entry.dataOffset, entry.dataOffset + entry.byteLength),
    );
    if (manifestEntry?.path !== 'manifest.json'
      || decode(manifestEntry) !== canonicalizeJson(manifest)
      || raw.entries.length !== manifest.payload.files.length + 1) {
      throw new PublicationArtifactInputError();
    }
    const entryByPath = dymodEntriesByPath(manifest.payload);
    const releaseEntry = withDymodCryptographicJsonPrecondition(
      workshopReleaseDocumentEntrySchemaAt(dymodManifestContentVersion(manifest.payload)),
    );
    const entries: Record<string, PublicationArtifactContent['entries'][string]> = {};
    const styles: Record<string, string> = {};
    let readme: string | null = null;
    for (let index = 1; index < raw.entries.length; index += 1) {
      const file = raw.entries[index]!;
      const declared = manifest.payload.files[index - 1];
      const body = bytes.subarray(file.dataOffset, file.dataOffset + file.byteLength);
      if (declared?.path !== file.path || declared.byteLength !== file.byteLength
        || createHash('sha256').update(body).digest('hex') !== declared.sha256) {
        throw new PublicationArtifactInputError();
      }
      const text = decode(file);
      const indexed = entryByPath.get(file.path);
      if (indexed !== undefined) {
        const { path: _path, ...declaration } = indexed.entry;
        const body: unknown = JSON.parse(text);
        if (isWorkshopReplacementEntry(declaration)) {
          if (typeof body !== 'object') throw new PublicationArtifactInputError();
          const replacement = releaseEntry.parse({ ...body, ...declaration });
          if (!isWorkshopReplacementEntry(replacement) || canonicalizeJson(workshopReplacementDocument(replacement)) !== text) {
            throw new PublicationArtifactInputError();
          }
          entries[indexed.entryId] = replacement;
          continue;
        }
        // Check the body with its signed kind and default before adding a historical operation.
        const addition = releaseEntry.parse({ ...declaration, content: body });
        if (isWorkshopReplacementEntry(addition) || canonicalizeJson(addition.content) !== text) {
          throw new PublicationArtifactInputError();
        }
        entries[indexed.entryId] = { ...addition, operation: 'add' };
      } else if (file.path === 'README.md') {
        readme = normalizedTextSchema.parse(text);
      } else {
        styles[file.path] = normalizedTextSchema.parse(text);
      }
    }
    return Object.freeze({ entries, readme, styles });
  } catch (error) {
    if (error instanceof PublicationArtifactInputError) throw error;
    throw new PublicationArtifactInputError({ cause: error });
  }
}

/** Immutable identities sufficient to bind a projection to a later locked read. */
export function publicationFinalizationIdentity(read: PublicationFinalizationIdentityFacts): string {
  return canonicalJsonSha256({
    buildHash: read.build.hash,
    contentHash: read.submissionContent.hash,
    payloadBytes: read.submissionContent.payloadBytes,
    artifact: read.artifact,
    assets: [...read.assets].sort((left, right) => compareUtf16CodeUnits(left.objectId, right.objectId)),
    relationPackageRecords: read.relationPackageRecords,
  });
}

/**
 * Keeps only what the locked rechecks of this invocation need. It copies no
 * envelope, catalog, submission or ledger, so the verified read it came from
 * can be collected while later stages run.
 */
export function publicationFinalizationCheckpoint(
  read: PublicationFinalizationRead,
): PublicationFinalizationCheckpoint {
  const build = read.build.data;
  const plan = build.buildPlan.data;
  const manifest = build.signedManifest.manifest.payload;
  return deepFreeze(structuredClone({
    build: {
      hash: read.build.hash,
      data: {
        buildId: build.buildId,
        buildPlanHash: build.buildPlanHash,
        objectInventoryHash: build.objectInventoryHash,
        artifactObjectId: build.artifactObjectId,
        assetObjectIds: build.assetObjectIds,
        artifact: build.artifact,
        buildPlan: {
          data: {
            plannedReleaseId: plan.plannedReleaseId,
            sourceLineage: plan.sourceLineage,
          },
        },
        signedManifest: {
          manifest: {
            payload: {
              package: manifest.package,
              dependencies: manifest.dependencies,
              conflicts: manifest.conflicts,
            },
          },
        },
      },
    },
    relationPackageRecords: read.relationPackageRecords,
    identity: publicationFinalizationIdentity(read),
  }));
}
