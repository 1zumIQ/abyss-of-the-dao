import { dataPathForVersion, normalizeVersionKey, type VersionKey } from '../../shared/version';
import type { CharacterData } from '../domain/character';

export async function loadCharacterData(version: VersionKey = 'latest'): Promise<CharacterData> {
  const dataPath = dataPathForVersion(version);
  const response = await fetch(new URL(dataPath, document.baseURI).toString());
  if (!response.ok) {
    throw new Error(`无法加载 ${dataPath}: ${response.status}`);
  }

  const data = (await response.json()) as CharacterData;
  if (
    data.schemaVersion !== 1 ||
    normalizeVersionKey(data.sourceVersion) !== version ||
    !Array.isArray(data.characters)
  ) {
    throw new Error(`${dataPath} 格式不正确`);
  }

  return data;
}
