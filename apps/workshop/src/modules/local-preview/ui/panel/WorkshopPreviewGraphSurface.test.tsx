/** @vitest-environment jsdom */

import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { createEmptyLocalPreviewProjectionV3 } from '@/modules/local-preview/ui/view-model';

import { WorkshopPreviewGraphSurface } from './WorkshopPreviewGraphSurface';

const graphModuleLoaded = vi.hoisted(() => vi.fn());
const componentsBarrelLoaded = vi.hoisted(() => vi.fn());
const graphProps = vi.hoisted(() => ({
  current: null as null | Readonly<{
    onConflictAction?(action: Readonly<Record<string, string>>): Promise<boolean>;
  }>,
}));

vi.mock('@/modules/local-preview/ui/components/LocalPreviewGraph', () => {
  graphModuleLoaded();
  return {
    LocalPreviewGraph: (props: Readonly<{
      onConflictAction?(action: Readonly<Record<string, string>>): Promise<boolean>;
    }>) => {
      graphProps.current = props;
      return (
        <section aria-label="延迟依赖图">
          <h2>依赖关系</h2>
        </section>
      );
    },
  };
});

vi.mock('@/modules/local-preview/ui/components', () => {
  componentsBarrelLoaded();
  return {};
});

describe('WorkshopPreviewGraphSurface', () => {
  it('loads the exact graph leaf only while active', async () => {
    const projection = createEmptyLocalPreviewProjectionV3();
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

  it('adapts shared session actions for package and component conflict exits', async () => {
    const actions = {
      setPackageIntent: vi.fn(async () => true),
      applyDirectSwitch: vi.fn(async () => true),
    };
    render(
      <WorkshopPreviewGraphSurface
        active
        conflictActions={actions}
        projection={createEmptyLocalPreviewProjectionV3()}
      />,
    );
    await screen.findByRole('region', { name: '延迟依赖图' });

    await act(async () => {
      await graphProps.current?.onConflictAction?.({
        kind: 'remove-package',
        packageId: 'mod:publisher.installed',
      });
      await graphProps.current?.onConflictAction?.({
        kind: 'cancel-package-install',
        packageId: 'mod:publisher.pending',
      });
      await graphProps.current?.onConflictAction?.({
        kind: 'deactivate-component',
        componentId: 'daoyuan.statusbar',
      });
    });

    expect(actions.setPackageIntent).toHaveBeenNthCalledWith(
      1,
      'mod:publisher.installed',
      { operation: 'remove' },
    );
    expect(actions.setPackageIntent).toHaveBeenNthCalledWith(
      2,
      'mod:publisher.pending',
      { operation: 'clear' },
    );
    expect(actions.applyDirectSwitch).toHaveBeenCalledWith({
      kind: 'set-owner-activation',
      target: { kind: 'component', id: 'daoyuan.statusbar' },
      enabled: false,
    });
  });
});
