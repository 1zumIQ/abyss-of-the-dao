import { fireEvent, render, screen } from '@testing-library/react';
import type { FortuneData } from '../domain/fortune';
import { FortuneGallery } from './FortuneGallery';

const sampleData: FortuneData = {
  schemaVersion: 1,
  sourceVersion: 'v52',
  generatedAt: '2026-07-03T00:00:00.000Z',
  stats: {
    fortuneCount: 3,
    byCategory: {
      true: 1,
      restricted: 1,
      female: 1,
      neutral: 0,
      male: 0,
      heavy: 0,
      'heavy-female': 0,
    },
  },
  categories: [
    { id: 'true', label: '真气运', count: 1 },
    { id: 'restricted', label: '普通气运', count: 1 },
    { id: 'female', label: '女性向', count: 1 },
  ],
  fortunes: [
    {
      id: 1,
      category: 'true',
      categoryLabel: '真气运',
      sourcePool: 'trueFortunePresets',
      name: '真·机缘',
      description: '更容易撞见高阶机缘。',
    },
    {
      id: 2,
      category: 'restricted',
      categoryLabel: '普通气运',
      sourcePool: 'restrictedFortunePresets',
      name: '稳扎稳打',
      description: '修行速度稳定。',
    },
    {
      id: 3,
      category: 'female',
      categoryLabel: '女性向',
      sourcePool: 'femaleEroPresets',
      name: '桃花照命',
      description: '社交剧情更易展开。',
    },
  ],
};

describe('FortuneGallery', () => {
  it('renders searchable fortune cards grouped by category metadata', () => {
    render(<FortuneGallery data={sampleData} />);

    expect(screen.getByRole('searchbox', { name: '搜索气运' })).toBeInTheDocument();
    expect(screen.getByText('3 条气运')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '真气运 1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '真·机缘' })).toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox', { name: '搜索气运' }), {
      target: { value: '稳定' },
    });

    expect(screen.queryByRole('heading', { name: '真·机缘' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
  });

  it('filters by one category and can reset filters', () => {
    render(<FortuneGallery data={sampleData} />);

    fireEvent.click(screen.getByRole('button', { name: '女性向 1' }));

    expect(screen.getByRole('heading', { name: '桃花照命' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '真·机缘' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重置筛选' }));

    expect(screen.getByRole('heading', { name: '真·机缘' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '桃花照命' })).toBeInTheDocument();
  });
});
