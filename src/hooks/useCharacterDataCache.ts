import { useCallback, useEffect, useRef, useState } from 'react';
import type { VersionKey } from '../config/versions';
import type { CharacterData } from '../domain/character';
import { loadCharacterData } from '../data/loadCharacterData';

type CharacterDataCache = Partial<Record<VersionKey, CharacterData>>;

export function useCharacterDataCache(initialVersion?: VersionKey, initialData?: CharacterData) {
  const initialCache = initialVersion && initialData ? { [initialVersion]: initialData } : {};
  const [cache, setCache] = useState<CharacterDataCache>(initialCache);
  const cacheRef = useRef<CharacterDataCache>(initialCache);

  useEffect(() => {
    cacheRef.current = cache;
  }, [cache]);

  const seedVersion = useCallback((version: VersionKey, data: CharacterData) => {
    setCache((current) => {
      if (current[version] === data) {
        cacheRef.current = current;
        return current;
      }
      const next = { ...current, [version]: data };
      cacheRef.current = next;
      return next;
    });
  }, []);

  const loadVersion = useCallback(async (version: VersionKey): Promise<CharacterData> => {
    const cached = cacheRef.current[version];
    if (cached) return cached;

    const data = await loadCharacterData(version);
    setCache((current) => {
      if (current[version]) {
        cacheRef.current = current;
        return current;
      }
      const next = { ...current, [version]: data };
      cacheRef.current = next;
      return next;
    });
    return data;
  }, []);

  const getCachedVersion = useCallback((version: VersionKey): CharacterData | null => {
    return cacheRef.current[version] ?? null;
  }, []);

  return { cache, loadVersion, getCachedVersion, seedVersion };
}
