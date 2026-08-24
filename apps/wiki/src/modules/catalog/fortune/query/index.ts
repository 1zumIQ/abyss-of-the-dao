import 'server-only';

import {
  loadFortuneIndex,
} from '@daoyuan/catalog-data/server';
import {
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
import { requireWikiCatalogVersion } from '@/modules/catalog/version/server';

const fortuneDescriptionResources = new Map<
  VersionKey,
  Promise<WikiCatalogProjectionResource<FortuneDescriptionsData>>
>();

export async function getFortuneSummaryData(
  versionValue: unknown,
): Promise<FortuneSummaryData> {
  const version = requireWikiCatalogVersion(versionValue);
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

export async function getFortuneDescriptionsResource(
  versionValue: unknown,
): Promise<WikiCatalogProjectionResource<FortuneDescriptionsData>> {
  const version = requireWikiCatalogVersion(versionValue);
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
