import { Profiler, useCallback, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';

import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import type { PublicDirectorySort } from '@/modules/registry/domain/directory-sort';
import { ConsumerPackageDirectory } from '@/modules/registry/ui/client/ConsumerPackageDirectory';

import { beginSample, installDownloadCountsStub } from './instrumentation';

import 'tailwindcss/preflight.css';
import '@/modules/registry/ui/registry.css';
import './fixture.css';

const parameters = new URLSearchParams(location.search);
const totalItems = Number(parameters.get('items') ?? 120);
const countsRttMs = Number(parameters.get('rtt') ?? 150);

/** Mirrors the production spread of card heights (portrait / landscape / square). */
const allItems: PublicPackageListItemV1[] = Array.from({ length: totalItems }, (_, index) => {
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

  // 采样从点击处理函数里开始:它在 React 的根监听器之前运行,因此整段重排
  // (渲染、布局、动画)都落在采样窗口内。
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
      <div className="fixture-controls">
        <button type="button" onClick={() => beginSample('noop')}>noop</button>
        <button type="button" onClick={() => changeSort('latest')}>sort-latest</button>
        <button type="button" onClick={() => changeSort('random')}>sort-random</button>
        <button type="button" onClick={() => changeSort('downloads')}>sort-downloads</button>
        <button type="button" onClick={toggleSubset}>filter-toggle</button>
      </div>
      <Profiler id="directory" onRender={(_id, phase, actualDuration) => {
        (window.__directoryCommits ??= []).push({ phase, actualDuration });
      }}>
        <ConsumerPackageDirectory
          items={items}
          sort={sort}
          onSortChange={changeSort}
          layout="gallery"
          title="目录内容"
          titleId="fixture-directory-title"
        />
      </Profiler>
    </>
  );
}

installDownloadCountsStub(countsRttMs);
createRoot(document.getElementById('root')!).render(<App />);
