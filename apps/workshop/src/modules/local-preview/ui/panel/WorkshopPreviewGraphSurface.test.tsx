/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { createEmptyLocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model';

import { WorkshopPreviewGraphSurface } from './WorkshopPreviewGraphSurface';

const graphModuleLoaded = vi.hoisted(() => vi.fn());
const componentsBarrelLoaded = vi.hoisted(() => vi.fn());

vi.mock('@/modules/local-preview/ui/components/LocalPreviewGraphSurface', () => {
  graphModuleLoaded();
  return {
    LocalPreviewGraph: () => (
      <section aria-label="延迟依赖图">
        <h2>依赖关系</h2>
      </section>
    ),
  };
});

vi.mock('@/modules/local-preview/ui/components', () => {
  componentsBarrelLoaded();
  return {};
});

describe('WorkshopPreviewGraphSurface', () => {
  it('loads the exact graph leaf only while active', async () => {
    const projection = createEmptyLocalPreviewProjectionV1();
    const { rerender } = render(
      <WorkshopPreviewGraphSurface active={false} projection={projection} />,
    );

    await Promise.resolve();
    expect(graphModuleLoaded).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: '延迟依赖图' })).not.toBeInTheDocument();

    rerender(<WorkshopPreviewGraphSurface active projection={projection} />);

    expect(await screen.findByRole('region', { name: '延迟依赖图' }))
      .toBeInTheDocument();
    expect(graphModuleLoaded).toHaveBeenCalledTimes(1);
    expect(componentsBarrelLoaded).not.toHaveBeenCalled();
  });
});
