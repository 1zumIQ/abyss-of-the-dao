import 'server-only';

import {
  loadFortuneIndex,
} from '@daoyuan/catalog-data/server';
import {
  normalizeVersionKey,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import {
  fortuneDescriptionsCodec,
  type FortuneDescriptionsData,
} from '@/modules/catalog/client-data/domain';
import {
  createWikiCatalogProjectionResource,
  type WikiCatalogProjectionResource,
} from '@/modules/catalog/client-data/server';
import type { FortuneSummaryData } from '@/modules/catalog/fortune/contracts';

const fortuneDescriptionResources = new Map<
  VersionKey,
  Promise<WikiCatalogProjectionResource<FortuneDescriptionsData>>
>();

export async function getFortuneSummaryData(
  versionValue: unknown,
): Promise<FortuneSummaryData> {
  const version = requireServerVersion(versionValue);
  const [data, descriptionsResource] = await Promise.all([
    loadFortuneIndex(version),
    getFortuneDescriptionsResource(version),
  ]);

  return {
    sourceVersion: version,
    generatedAt: data.generatedAt,
    descriptionsRevision: descriptionsResource.revision,
    stats: data.stats,
    categories: data.categories,
    fortunes: data.fortunes.map((fortune) => ({
      id: fortune.id,
      category: fortune.category,
      categoryLabel: fortune.categoryLabel,
      name: fortune.name,
    })),
  };
}

export async function getFortuneDescriptionsData(
  versionValue: unknown,
): Promise<FortuneDescriptionsData> {
  return (await getFortuneDescriptionsResource(versionValue)).data;
}

export async function getFortuneDescriptionsResource(
  versionValue: unknown,
): Promise<WikiCatalogProjectionResource<FortuneDescriptionsData>> {
  const version = requireServerVersion(versionValue);
  const cached = fortuneDescriptionResources.get(version);
  if (cached) return cached;

  const resource = loadFortuneIndex(version).then((data) => (
    createWikiCatalogProjectionResource(fortuneDescriptionsCodec, {
      sourceVersion: version,
      generatedAt: data.generatedAt,
      descriptions: data.fortunes.map((fortune) => ({
        id: fortune.id,
        description: fortune.description,
      })),
    })
  ));
  fortuneDescriptionResources.set(version, resource);

  return resource;
}

function requireServerVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) throw new Error('Invalid version');
  return version;
}
