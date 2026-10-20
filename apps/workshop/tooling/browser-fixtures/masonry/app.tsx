import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Menu } from 'lucide-react';
import { Topbar } from '@daoyuan/ui/topbar';
import { useSidebarState } from '@daoyuan/ui/sidebar-state';
import { DirectoryFilters } from '@/modules/registry/ui/DirectoryFilters';
import { VirtualizedPackageMasonry } from '@/modules/registry/ui/client/directory/VirtualizedPackageMasonry';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import type { PublicDirectoryQuery } from '@/modules/registry/domain/presentation';
import 'tailwindcss/preflight.css';
import '@/modules/registry/ui/registry.css';
import './fixture.css';

const items: PublicPackageListItemV1[] = Array.from({ length: 120 }, (_, index) => {
  const height = [300, 600, 500, 720][index % 4];
  return {
    packageId: `dlc:daoyuan.motion_${index}`,
    type: 'dlc',
    publisher: null,
    thumbnail: { url: `https://masonry.example/card/${index}.svg`, width: 400, height,
      blurDataURL: "data:image/webp;base64,UklGRjAAAABXRUJQVlA4ICQAAABQAQCdASoIAAgAAUAmJQBOgDEIAP7udn3Sfqf6Lw7ubr0rAAA=" },
    latestRelease: {
      version: '1.0.0', displayName: `测试内容 ${index + 1}`,
      summary: index % 3 ? '不同图片比例、不同卡片高度的目录条目。' : '较长的内容说明，用于覆盖卡片宽度变化时的文字换行和高度测量，检查连续切换后的布局。',
      tags: [], publishedAt: '2026-09-12T00:00:00.000Z',
    },
  };
});

function App() {
  const [sidebarOpen, setSidebarOpen] = useSidebarState(true);
  const [query, setQuery] = useState<PublicDirectoryQuery>({ query: null, type: 'all', tag: null, cursor: null, limit: 24 });
  return <div className={`c-workshop-shell c-workshop-shell--directory${sidebarOpen ? '' : ' c-workshop-shell--sidebar-collapsed'}`}>
    <Topbar><button type="button" className="c-topbar__icon" aria-label="Toggle directory sidebar"
      aria-controls="workshop-directory-sidebar" aria-expanded={sidebarOpen}
      onClick={() => setSidebarOpen((open) => !open)}><Menu aria-hidden="true" /></button>
      <span>DaoYuan Workshop · Card animation fixture</span></Topbar>
    <div className="c-directory">
      <DirectoryFilters query={query}
        setQuery={(value) => setQuery((current) => ({ ...current, query: value }))}
        setTag={(tag) => setQuery((current) => ({ ...current, tag }))}
        setType={(type) => setQuery((current) => ({ ...current, type }))} />
      <main className="c-directory__main">
        <div className="c-directory__banner"><h1>120 public items</h1></div>
        <VirtualizedPackageMasonry items={items} downloadCounts={null} />
      </main>
    </div>
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);
