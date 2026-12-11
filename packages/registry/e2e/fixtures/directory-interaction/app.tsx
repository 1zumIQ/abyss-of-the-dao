import { Profiler, useCallback, useMemo, useState } from 'react';
// The production build that keeps <Profiler> timings for the commit report.
import { createRoot } from 'react-dom/profiling';

import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import type { PublicDirectorySort } from '@daoyuan/registry/domain/directory-sort';
import { ConsumerPackageDirectory } from '@daoyuan/registry/ui/client/directory/ConsumerPackageDirectory';
import { DirectorySortControl } from '@daoyuan/registry/ui/client/directory/DirectorySortControl';
import { WorkshopConsumerRegistryContext, type WorkshopConsumerRegistryContextValue } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { beginSample, installDownloadCountsStub, recordDirectoryCommit } from './instrumentation';

import 'tailwindcss/preflight.css';
import '@daoyuan/registry/ui/registry.css';
import './fixture.css';

/**
 * Fixed scale and delay make the tested behavior reproducible. Count latency
 * models a mobile cold start so the loading animation remains observable.
 */
const TOTAL_ITEMS = 120;
const fixtureParams = new URLSearchParams(window.location.search);
const COUNTS_RTT_MS = fixtureParams.has('holdCounts') ? 3_000 : 600;

/** Mirrors the production spread of card heights (portrait / landscape / square). */
const allItems: PublicPackageListItemV1[] = Array.from({ length: fixtureParams.has('small') ? 4 : TOTAL_ITEMS }, (_, index) => {
  const height = [300, 600, 500, 720][index % 4];
  return {
    packageId: `dlc:daoyuan.motion_${index}`,
    type: 'dlc',
    publisher: null,
    thumbnail: {
      url: `https://directory.example/card/${index}.svg`,
      width: 400,
      height,
      blurDataURL: 'data:image/webp;base64,UklGRjAAAABXRUJQVlA4ICQAAABQAQCdASoIAAgAAUAmJQBOgDEIAP7udn3Sfqf6Lw7ubr0rAAA=',
    },
    latestRelease: {
      version: '1.0.0',
      displayName: `测试内容 ${index + 1}`,
      summary: index % 3
        ? '不同图片比例、不同卡片高度的目录条目。'
        : '较长的内容说明，用于覆盖卡片宽度变化时的文字换行和高度测量，检查连续切换后的布局。',
      tags: [],
      publishedAt: '2026-09-12T00:00:00.000Z',
    },
  } as PublicPackageListItemV1;
});

function App() {
  const [sort, setSort] = useState<PublicDirectorySort>('random');
  const [subset, setSubset] = useState(false);
  const items = useMemo(
    () => (subset ? allItems.filter((_, index) => index % 3 === 0) : allItems),
    [subset],
  );

  // Capture begins before React root handling, including render, layout and animation.
  const changeSort = useCallback((next: PublicDirectorySort) => {
    beginSample(`sort-${next}`);
    setSort(next);
  }, []);
  const toggleSubset = useCallback(() => {
    beginSample('filter-toggle');
    setSubset((value) => !value);
  }, []);

  return (
    <>
      <div className="fixture-mobile-sort">
        <DirectorySortControl sort={sort} onSortChange={changeSort} mobile />
      </div>
      <div className="fixture-controls">
        <button type="button" onClick={() => changeSort('latest')}>sort-latest</button>
        <button type="button" onClick={() => changeSort('random')}>sort-random</button>
        <button type="button" onClick={() => changeSort('downloads')}>sort-downloads</button>
        <button type="button" onClick={toggleSubset}>filter-toggle</button>
      </div>
      <Profiler id="directory" onRender={(_id, _phase, actualDuration) => {
        recordDirectoryCommit(actualDuration);
      }}>
        <ConsumerPackageDirectory
          items={items}
          sort={sort}
          onSortChange={changeSort}
          title="Directory content"
          titleId="fixture-directory-title"
        />
      </Profiler>
    </>
  );
}

installDownloadCountsStub(COUNTS_RTT_MS);
const unsupported = async (): Promise<never> => { throw new Error('Fixture only reads download counts'); };
const registry: WorkshopConsumerRegistryContextValue = {
  status: 'ready',
  failureReason: null,
  registrySnapshotSource: 'current',
  readOnly: false,
  consumerRegistry: { query: unsupported },
  releaseContent: { matchesEntries: unsupported, open: unsupported, query: unsupported },
  retry: unsupported,
  copyPinnedBytesForPreview: unsupported,
};
createRoot(document.getElementById('root')!).render(
  <WorkshopConsumerRegistryContext.Provider value={registry}>
    <App />
  </WorkshopConsumerRegistryContext.Provider>,
);
