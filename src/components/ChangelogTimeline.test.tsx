import { render, screen } from '@testing-library/react';
import { ChangelogTimeline, type ChangelogItem } from './ChangelogTimeline';

const mockPush = jest.fn();
const mockUseWindowVirtualizer = jest.fn();
const mockMeasureElement = jest.fn();
const mockMeasure = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@tanstack/react-virtual', () => ({
  useWindowVirtualizer: (options: unknown) => mockUseWindowVirtualizer(options),
}));

function makeAddedCharacter(index: number): ChangelogItem['added'][number] {
  return {
    name: `新增角色${index}`,
    gender: '女',
    realm: '筑基期',
    realmTier: '筑基期',
    affiliation: '玉灵宫',
    imageThumb: `https://cdn.example.com/added-${index}.thumb.webp`,
  };
}

function makeUpdatedCharacter(index: number): ChangelogItem['updated'][number] {
  return {
    name: `更新角色${index}`,
    settings: [],
    textUpdatedFields: ['description'],
    gender: '男',
    realm: '金丹期',
    realmTier: '金丹期',
    affiliation: '青云门',
    imageThumb: `https://cdn.example.com/updated-${index}.thumb.webp`,
  };
}

function makeChangelogItem(
  overrides: Partial<ChangelogItem> = {},
): ChangelogItem {
  return {
    version: 'v51',
    label: '5.1',
    added: [],
    removed: [],
    updated: [],
    ...overrides,
  };
}

describe('ChangelogTimeline', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockMeasureElement.mockClear();
    mockMeasure.mockClear();
    mockUseWindowVirtualizer.mockReset();
    mockUseWindowVirtualizer.mockImplementation(() => ({
      getVirtualItems: () => [{ index: 0, key: 'row-0', start: 0 }],
      getTotalSize: () => 100,
      measureElement: mockMeasureElement,
      measure: mockMeasure,
      options: { scrollMargin: 0 },
    }));
  });

  it('renders long changelog character lists through virtual rows', () => {
    const added = Array.from({ length: 30 }, (_, index) => makeAddedCharacter(index));
    const updated = Array.from({ length: 14 }, (_, index) => makeUpdatedCharacter(index));

    render(<ChangelogTimeline items={[makeChangelogItem({ added, updated })]} />);

    expect(mockUseWindowVirtualizer).toHaveBeenCalledWith(
      expect.objectContaining({
        count: added.length,
        enabled: true,
      }),
    );
    expect(mockUseWindowVirtualizer).toHaveBeenCalledWith(
      expect.objectContaining({
        count: updated.length,
        enabled: true,
      }),
    );
    expect(screen.getByText('新增角色0')).toBeInTheDocument();
    expect(screen.queryByText('新增角色29')).not.toBeInTheDocument();
    expect(screen.getByText('更新角色0')).toBeInTheDocument();
    expect(screen.queryByText('更新角色13')).not.toBeInTheDocument();
  });

  it('keeps short changelog character lists fully rendered', () => {
    const added = Array.from({ length: 4 }, (_, index) => makeAddedCharacter(index));

    render(<ChangelogTimeline items={[makeChangelogItem({ added })]} />);

    expect(screen.getByText('新增角色0')).toBeInTheDocument();
    expect(screen.getByText('新增角色3')).toBeInTheDocument();
  });
});
