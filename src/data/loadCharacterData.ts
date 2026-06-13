import { normalizeVersionKey, type VersionKey } from '../config/versions';
import type { CharacterData } from '../domain/character';
import { datasetCharacterLoaders, datasetIndexLoaders } from '../gen/datasets/manifest';

export async function loadCharacterData(version: VersionKey): Promise<CharacterData> {
  const index = await datasetIndexLoaders[version]();
  if (index.schemaVersion !== 1 || normalizeVersionKey(index.sourceVersion) !== version || !Array.isArray(index.characters)) {
    throw new Error(`${version} 数据索引格式不正确`);
  }

  const characters = await Promise.all(
    index.characters.map(async (entry) => {
      const file = await datasetCharacterLoaders[version][entry.id]?.();
      if (file?.schemaVersion !== 1 || normalizeVersionKey(file.sourceVersion) !== version || file.character?.id !== entry.id) {
        throw new Error(`${version} 角色数据格式不正确`);
      }
      return file.character;
    }),
  );

  return {
    schemaVersion: 2,
    sourceVersion: version,
    generatedAt: index.generatedAt,
    stats: index.stats,
    characters,
  };
}
