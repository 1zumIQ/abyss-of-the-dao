import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';
import { FORTUNE_CATEGORIES } from '@daoyuan/content/fortune/domain';
import { WikiCatalogDataProvider } from '@/shared/catalog/provider';
import { FortunePageProvider } from '@/app/[locale]/[version]/fortunes/_components/FortunePageProvider';
import { VirtualizedFortuneGrid } from '@/app/[locale]/[version]/fortunes/_components/VirtualizedFortuneGrid';
import type { FortuneSummaryData } from "@/features/fortune/contracts";
import '@daoyuan/ui/tokens.css';
import "@/app/[locale]/[version]/fortunes/_components/fortune.css";

const large = new URLSearchParams(window.location.search).has('large');
const fortunes = Array.from({ length: large ? 200 : FORTUNE_CATEGORIES.length }, (_, index) => {
  const category = FORTUNE_CATEGORIES[index % FORTUNE_CATEGORIES.length];
  return {
    id: index + 1,
    name: large ? `Fortune ${index + 1}` : category.label,
    category: category.id,
  };
});
const categories = FORTUNE_CATEGORIES.map(({ id, label }) => ({
  id,
  label,
  count: fortunes.filter((fortune) => fortune.category === id).length,
}));
const data: FortuneSummaryData = {
  sourceVersion: 'v53', generatedAt: '2026-08-01T00:00:00.000Z', descriptionsRevision: 'contrast-fixture',
  stats: {
    fortuneCount: fortunes.length,
    byCategory: Object.fromEntries(categories.map(({ id, count }) => [id, count])) as FortuneSummaryData['stats']['byCategory'],
  },
  categories,
  fortunes,
};

function Fixture() {
  const [revision, setRevision] = useState(0);
  // The fortune search state reads the App Router, as it does in the shipped page.
  return <AppRouterContext.Provider value={createFixtureAppRouter('fortune-category-contrast')}>
    <WikiCatalogDataProvider>
      <button type="button" onClick={() => setRevision((value) => value + 1)}>Reset selection</button>
      <FortunePageProvider key={revision} version="v53" initialData={data}>
        <VirtualizedFortuneGrid fortunes={data.fortunes} />
      </FortunePageProvider>
    </WikiCatalogDataProvider>
  </AppRouterContext.Provider>;
}

createRoot(document.getElementById('root')!).render(<Fixture />);
