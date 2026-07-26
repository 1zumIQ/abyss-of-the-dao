import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import FortunePage, { generateMetadata, generateStaticParams } from './page';
import { FortunePageProvider } from '@/modules/catalog/fortune/ui';
import { getFortuneData } from '@/modules/catalog/fortune/query';
import type { DatasetFortuneIndex } from '@daoyuan/catalog-data/artifacts';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', () => ({
  notFound: () => notFoundMock(),
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

describe('fortune route page', () => {
  let initialData: DatasetFortuneIndex;

  beforeAll(async () => {
    initialData = await getFortuneData('v52');
  });

  beforeEach(() => {
    notFoundMock.mockClear();
  });

  it('generates static params for concrete versions', () => {
    expect(generateStaticParams()).toContainEqual({ version: 'v52' });
  });

  it('renders server-provided fortune data on the first render', async () => {
    const page = await FortunePage({ params: Promise.resolve({ version: 'v52' }) });
    render(
      <MobileShell tabs={[]} title="气运库" linkComponent={TestLink}>
        <FortunePageProvider version="v52" initialData={initialData}>{page}</FortunePageProvider>
      </MobileShell>,
    );

    expect(screen.getByRole('button', { name: '搜索气运' })).toBeInTheDocument();
    expect(screen.queryByText('正在加载气运库…')).not.toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole('button', { name: '打开筛选与设置菜单' }), { button: 0, ctrlKey: false });
    const filterActions = await screen.findByRole('group', { name: '气运筛选操作' });
    fireEvent.click(within(filterActions).getByRole('button', { name: '筛选' }));
    expect(await screen.findByText('当前显示 749 / 749 条气运')).toBeInTheDocument();
  });

  it('returns not found for invalid versions', async () => {
    await expect(FortunePage({ params: Promise.resolve({ version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates metadata for the fortune gallery', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v52' }) });

    expect(metadata.title).toBe('气运库 - 5.2 - 《道渊》人物小全');
    expect(metadata.alternates?.canonical).toBe('/v52/fortunes');
    expect(metadata.openGraph?.url).toBe('/v52/fortunes');
  });
});
