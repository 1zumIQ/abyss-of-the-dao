'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_VERSION_KEY } from './config/versions';
import { loadCharacterData } from './data/loadCharacterData';
import type { CharacterData } from './domain/character';
import { GalleryClient } from './components/GalleryClient';
import { ErrorState, LoadingState } from './components/StateViews';

export function App() {
  const [data, setData] = useState<CharacterData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    loadCharacterData(DEFAULT_VERSION_KEY)
      .then((loadedData) => {
        if (!cancelled) setData(loadedData);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : '人物数据加载失败');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  if (!data) return <LoadingState />;

  return <GalleryClient initialData={data} initialVersion={DEFAULT_VERSION_KEY} />;
}
