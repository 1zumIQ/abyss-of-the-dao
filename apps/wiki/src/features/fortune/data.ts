import 'server-only';

import type { DatasetFortuneIndex } from '@daoyuan/data/server';
import type { VersionKey } from '@daoyuan/content/versioning';
import { wikiCatalogSource } from '@/platform/catalog';
import { fortuneDescriptionsCodec, type FortuneDescriptionsData, type FortuneSummaryData } from './contracts';
import {
  createWikiCatalogProjectionResource,
  type WikiCatalogProjectionResource,
} from '@/shared/catalog/projection-resource';
import { requireWikiCatalogVersion } from '@/shared/catalog/version';

function projectFortuneDescriptions(
  version: VersionKey,
  data: DatasetFortuneIndex,
): WikiCatalogProjectionResource<FortuneDescriptionsData> {
  return createWikiCatalogProjectionResource(fortuneDescriptionsCodec, {
    sourceVersion: version,
    generatedAt: data.generatedAt,
    descriptions: data.fortunes.map((fortune) => ({
      id: fortune.id,
      description: fortune.description,
    })),
  });
}

export async function getFortuneSummaryData(
  versionValue: unknown,
): Promise<FortuneSummaryData> {
  const version = requireWikiCatalogVersion(versionValue);
  const data = await wikiCatalogSource.loadFortuneIndex(version);
  const descriptionsResource = projectFortuneDescriptions(version, data);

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
  return projectFortuneDescriptions(version, await wikiCatalogSource.loadFortuneIndex(version));
}
