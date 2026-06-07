import type { CharacterData } from '../domain/character';

export async function loadCharacterData(): Promise<CharacterData> {
  const response = await fetch(new URL('data.json', document.baseURI).toString());
  if (!response.ok) {
    throw new Error(`无法加载 data.json: ${response.status}`);
  }

  const data = (await response.json()) as CharacterData;
  if (data.schemaVersion !== 1 || data.sourceVersion !== '5.0' || !Array.isArray(data.characters)) {
    throw new Error('data.json 格式不正确');
  }

  return data;
}
