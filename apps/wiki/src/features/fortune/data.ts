import 'server-only';

import type { DatasetFortuneIndex } from '@daoyuan/data/artifacts';
import type { VersionKey } from '@daoyuan/content/versioning';
import { wikiCatalogSource } from '@/platform/catalog';
import { fortuneDescriptionsCodec, type FortuneDescriptionsData, type FortuneSummaryData } from './contracts';
import {
  createWikiCatalogProjectionResource,
  type WikiCatalogProjectionResource,
} from '@/shared/catalog/projection-resource';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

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

export function getFortuneSummaryData(
  version: VersionKey,
): Promise<FortuneSummaryData> {
  return runPromise(Effect.gen(function* () {
    const data = yield* portStep(() => wikiCatalogSource.loadFortuneIndex(version));
    const descriptionsResource = projectFortuneDescriptions(version, data);

    return {
      descriptionsRevision: descriptionsResource.revision,
      stats: data.stats,
      categories: data.categories,
      fortunes: data.fortunes.map((fortune) => ({
        id: fortune.id,
        category: fortune.category,
        name: fortune.name,
        ...(fortune.spiritRoot && { spiritRoot: fortune.spiritRoot }),
      })),
    };
  }));
}

export function getFortuneDescriptionsResource(
  version: VersionKey,
): Promise<WikiCatalogProjectionResource<FortuneDescriptionsData>> {
  return runPromise(Effect.gen(function* () {
    return projectFortuneDescriptions(version, (yield* portStep(() => wikiCatalogSource.loadFortuneIndex(version))));
  }));
}
