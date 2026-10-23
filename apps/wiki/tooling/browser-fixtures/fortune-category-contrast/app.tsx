import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FORTUNE_CATEGORIES } from '@daoyuan/catalog/fortune/domain';
import { WikiCatalogDataProvider } from '@/modules/catalog/client-data/client';
import { FortunePageProvider } from '@/modules/catalog/fortune/ui';
// This isolated fixture renders the owning leaf without adding a public runtime entry.
// oxlint-disable-next-line daoyuan-boundaries/path-imports
import { VirtualizedFortuneGrid } from '@/modules/catalog/fortune/ui/VirtualizedFortuneGrid';
import type { FortuneSummaryData } from '@/modules/catalog/fortune/contracts';
import '@daoyuan/ui/tokens.css';
// oxlint-disable-next-line daoyuan-boundaries/path-imports
import '@/modules/catalog/fortune/ui/fortune.css';

const data: FortuneSummaryData = {
  sourceVersion: 'v53', generatedAt: '2026-08-01T00:00:00.000Z', descriptionsRevision: 'contrast-fixture',
  stats: { fortuneCount: FORTUNE_CATEGORIES.length, byCategory: { true: 1, restricted: 1, female: 1, neutral: 1, male: 1, 'heavy-female': 1, heavy: 1 } },
  categories: FORTUNE_CATEGORIES.map(({ id, label }) => ({ id, label, count: 1 })),
  fortunes: FORTUNE_CATEGORIES.map(({ id, label }, index) => ({ id: index + 1, name: label, category: id, categoryLabel: label })),
};

function Fixture() {
  const [revision, setRevision] = useState(0);
  return <WikiCatalogDataProvider>
    <button type="button" onClick={() => setRevision((value) => value + 1)}>Reset selection</button>
    <FortunePageProvider key={revision} version="v53" initialData={data}>
      <VirtualizedFortuneGrid fortunes={data.fortunes} />
    </FortunePageProvider>
  </WikiCatalogDataProvider>;
}

createRoot(document.getElementById('root')!).render(<Fixture />);
