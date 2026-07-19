import 'server-only';

import { createHash } from 'node:crypto';

import {
  createSafeEntryPreview,
  deriveBuiltinEntryManagementPath,
  loadPublishedCardManifestPresentationSnapshot,
  loadPublishedCardManifestSnapshot,
  type BuiltinEntryPresentationV1,
  type PublishedCardManifestPresentationSnapshot,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { and, eq, inArray, or } from 'drizzle-orm';

import {
  workshopConfigurationPresentationSchemaV1,
  WorkshopConfigurationError,
} from '@/modules/configuration/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  packageReleaseAuthoringSnapshotCodec,
  type PackageReleaseAuthoringSnapshotDataV1,
} from '@/modules/publication/domain';
import {
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleaseEntries,
  workshopPackageReleases,
} from '@/platform/database/schema';

import type { WorkshopConfigurationPresentationPort } from './presentation';

function compareBinary(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalHash(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

type PackageAuthoringEntry = PackageReleaseAuthoringSnapshotDataV1[
  'content'
]['data']['entries'][string];

export function packageEntryPresentation(
  entry: PackageAuthoringEntry,
): Readonly<{ sourceName: string; safePreview: string | null }> {
  if (entry.type === 'worldbook') {
    const content = entry.content;
    return {
      sourceName: content.comment || '未命名 Worldbook',
      safePreview: createSafeEntryPreview(content.content),
    };
  }
  if (entry.type === 'character') {
    const content = entry.content;
    return {
      sourceName: content.displayName,
      safePreview: createSafeEntryPreview(content.worldbook.content),
    };
  }
  const content = entry.content;
  return {
    sourceName: content.scriptName,
    safePreview: createSafeEntryPreview(
      `${content.findRegex} → ${content.replaceString}`,
    ),
  };
}

function relations(values: Readonly<Record<string, string>>) {
  return Object.entries(values)
    .map(([targetId, range]) => ({ targetId, range }))
    .sort((left, right) => compareBinary(left.targetId, right.targetId));
}

function sourceBindingsMatch(
  left: BuiltinEntryPresentationV1['sourceBinding'],
  right: BuiltinEntryPresentationV1['sourceBinding'],
): boolean {
  return left.sourceType === right.sourceType
    && left.sourceId === right.sourceId
    && left.sourceName === right.sourceName
    && left.contentHash === right.contentHash;
}

/** Defends the Drizzle projection boundary even if a catalog loader is replaced. */
export function bindBuiltinEntryPresentations(
  card: PublishedCardManifestSnapshot,
  projection: PublishedCardManifestPresentationSnapshot,
): ReadonlyMap<string, BuiltinEntryPresentationV1> {
  if (
    projection.cardManifestHash !== card.cardManifestHash
    || projection.presentation.coreVersion !== card.manifest.coreVersion
    || projection.presentation.sourceContentHash !== card.manifest.source.contentHash
    || projection.presentation.entries.length !== card.manifest.entries.length
  ) {
    throw new TypeError('CardManifest presentation identity changed');
  }

  const projectedByEntryId = new Map(
    projection.presentation.entries.map((entry) => [entry.entryId, entry] as const),
  );
  if (projectedByEntryId.size !== card.manifest.entries.length) {
    throw new TypeError('CardManifest presentation entries are not unique');
  }
  for (const entry of card.manifest.entries) {
    const presented = projectedByEntryId.get(entry.entryId);
    if (
      !presented
      || !sourceBindingsMatch(presented.sourceBinding, entry.sourceBinding)
      || presented.managementPath !== deriveBuiltinEntryManagementPath(entry.sourceBinding)
    ) {
      throw new TypeError(`CardManifest presentation is stale for ${entry.entryId}`);
    }
  }
  return projectedByEntryId;
}

export function createDrizzleWorkshopConfigurationPresentationPort():
WorkshopConfigurationPresentationPort<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async project(transaction, closure) {
      try {
        const [card, cardPresentation] = await Promise.all([
          loadPublishedCardManifestSnapshot(closure.core.version),
          loadPublishedCardManifestPresentationSnapshot(closure.core.version),
        ]);
        if (card.cardManifestHash !== closure.core.cardManifestHash) {
          throw new TypeError('Published CardManifest identity changed');
        }
        const builtinEntryPresentations = bindBuiltinEntryPresentations(
          card,
          cardPresentation,
        );
        const entryState = new Map<string, boolean>(closure.entryStates.map((entry) => (
          [`${entry.owner.kind}:${entry.owner.id}:${entry.entryId}`, entry.enabled] as const
        )));
        const requireEntryState = (key: string): boolean => {
          const enabled = entryState.get(key);
          if (enabled === undefined) {
            throw new TypeError(`Resolved entry state is missing for ${key}`);
          }
          return enabled;
        };
        const cardEntries = new Map(card.manifest.entries.map((entry) => [entry.entryId, entry]));
        const componentById = new Map(card.manifest.components.map((component) => (
          [component.id, component] as const
        )));

        const selectedPackages = [...closure.packages, ...closure.disabledPackages];
        const packageIds = [...new Set(selectedPackages.map(({ id }) => id))];
        const releaseCandidates = packageIds.length === 0
          ? []
          : await transaction.select({
              releaseId: workshopPackageReleases.releaseId,
              packageId: workshopPackageReleases.packageId,
              version: workshopPackageReleases.version,
              artifactSha256: workshopPackageReleases.artifactSha256,
              authoringSnapshotHash: workshopPackageReleases.authoringSnapshotHash,
            }).from(workshopPackageReleases).where(
              or(...selectedPackages.map((selection) => and(
                eq(workshopPackageReleases.packageId, selection.id),
                eq(workshopPackageReleases.version, selection.version),
                eq(workshopPackageReleases.artifactSha256, selection.artifactSha256),
              ))),
            );
        const releaseRows = selectedPackages.map((selection) => {
          const matches = releaseCandidates.filter((release) => (
            release.packageId === selection.id
            && release.version === selection.version
            && release.artifactSha256 === selection.artifactSha256
          ));
          if (matches.length !== 1) {
            throw new TypeError(`Immutable release is unavailable for ${selection.id}`);
          }
          return matches[0]!;
        });
        const releaseIds = releaseRows.map(({ releaseId }) => releaseId);
        const snapshots = releaseIds.length === 0
          ? []
          : await transaction.select().from(workshopPackageReleaseAuthoringSnapshots)
            .where(inArray(workshopPackageReleaseAuthoringSnapshots.releaseId, releaseIds));
        const releaseEntries = releaseIds.length === 0
          ? []
          : await transaction.select().from(workshopPackageReleaseEntries)
            .where(inArray(workshopPackageReleaseEntries.releaseId, releaseIds));
        const snapshotByRelease = new Map(snapshots.map((snapshot) => (
          [snapshot.releaseId, snapshot] as const
        )));
        const entriesByRelease = new Map<string, typeof releaseEntries>();
        for (const entry of releaseEntries) {
          const values = entriesByRelease.get(entry.releaseId);
          if (values) values.push(entry);
          else entriesByRelease.set(entry.releaseId, [entry]);
        }

        const componentNodes = closure.components
          .map((resolved) => {
            const component = componentById.get(resolved.id);
            if (!component) throw new TypeError(`CardComponent ${resolved.id} is missing`);
            return {
              kind: 'component' as const,
              id: component.id,
              displayName: component.displayName,
              description: component.description,
              enabled: resolved.enabled,
              effectiveVersion: resolved.effectiveVersion,
              dependencies: relations(component.dependencies),
              conflicts: relations(component.conflicts),
              entries: component.memberEntryIds.map((entryId) => {
                const entry = cardEntries.get(entryId);
                if (!entry) throw new TypeError(`Card entry ${entryId} is missing`);
                const presentation = builtinEntryPresentations.get(entryId);
                if (!presentation) {
                  throw new TypeError(`Card entry presentation ${entryId} is missing`);
                }
                return {
                  entryId: entry.entryId,
                  kind: entry.kind,
                  sourceName: entry.sourceBinding.sourceName,
                  managementPath: presentation.managementPath,
                  defaultEnabled: entry.defaultEnabled,
                  currentEnabled: requireEntryState(
                    `component:${component.id}:${entry.entryId}`,
                  ),
                  safePreview: presentation.safePreview,
                };
              }),
            };
          })
          .sort((left, right) => compareBinary(left.id, right.id));

        const packageNodes = selectedPackages.map((selection) => {
          const release = releaseRows.find(({ packageId }) => packageId === selection.id);
          const snapshotRow = release ? snapshotByRelease.get(release.releaseId) : undefined;
          if (
            !release
            || !snapshotRow
            || snapshotRow.snapshotHash !== release.authoringSnapshotHash
            || canonicalHash(snapshotRow.snapshotEnvelope) !== snapshotRow.snapshotHash
          ) {
            throw new TypeError(`Release presentation integrity failed for ${selection.id}`);
          }
          const snapshot = packageReleaseAuthoringSnapshotCodec.decode(
            snapshotRow.snapshotEnvelope,
          ).data;
          if (
            snapshot.packageId !== selection.id
            || snapshot.version !== selection.version
            || snapshot.releaseId !== release.releaseId
          ) {
            throw new TypeError(`Release presentation identity failed for ${selection.id}`);
          }
          const contentEntries = snapshot.content.data.entries;
          const entries = (entriesByRelease.get(release.releaseId) ?? [])
            .map((releaseEntry) => {
              const entryId = `entry_${releaseEntry.entryId}`;
              const content = contentEntries[entryId];
              if (!content || content.type !== releaseEntry.kind) {
                throw new TypeError(`Release entry ${entryId} is inconsistent`);
              }
              const presentation = packageEntryPresentation(content);
              return {
                entryId,
                kind: releaseEntry.kind,
                sourceName: presentation.sourceName,
                managementPath: releaseEntry.archivePath,
                defaultEnabled: releaseEntry.defaultEnabled,
                currentEnabled: requireEntryState(`package:${selection.id}:${entryId}`),
                safePreview: presentation.safePreview,
              };
            })
            .sort((left, right) => compareBinary(left.entryId, right.entryId));
          if (entries.length !== Object.keys(contentEntries).length) {
            throw new TypeError(`Release entry projection is incomplete for ${selection.id}`);
          }
          return {
            kind: 'package' as const,
            id: selection.id,
            packageType: selection.type,
            displayName: snapshot.content.data.package.displayName,
            description: snapshot.content.data.summary,
            enabled: closure.packages.some(({ id }) => id === selection.id),
            dependencies: relations(snapshot.content.data.dependencies),
            conflicts: relations(snapshot.content.data.conflicts),
            version: selection.version,
            artifactSha256: selection.artifactSha256,
            entries,
          };
        }).sort((left, right) => compareBinary(left.id, right.id));

        return workshopConfigurationPresentationSchemaV1.parse({
          nodes: [...componentNodes, ...packageNodes],
        });
      } catch (error) {
        if (error instanceof WorkshopConfigurationError) throw error;
        throw new WorkshopConfigurationError(
          'CONFIGURATION_DATA_INVALID',
          'The Workshop configuration presentation is unavailable',
          [],
          { cause: error },
        );
      }
    },
  });
}
