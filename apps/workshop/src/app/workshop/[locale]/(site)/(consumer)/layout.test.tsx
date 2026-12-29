/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import RegistryLayout from './(registry)/layout';
import WorkshopConsumerLayout from './layout';

const lifecycle = vi.hoisted(() => ({
  registryMounted: vi.fn(),
  registryUnmounted: vi.fn(),
  mounted: vi.fn(),
  unmounted: vi.fn(),
}));

vi.mock(
  '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryProvider',
  async () => {
    const { useEffect } = await import('react');
    return {
      WorkshopConsumerRegistryProvider: ({
        children,
      }: Readonly<{ children: ReactNode }>) => {
        useEffect(() => {
          lifecycle.registryMounted();
          return () => lifecycle.registryUnmounted();
        }, []);
        return children;
      },
    };
  },
);

vi.mock(
  '@/app/workshop/[locale]/(site)/(consumer)/_components/WorkshopPreviewProvider',
  async () => {
    const { useEffect } = await import('react');
    return {
      WorkshopPreviewProvider: ({
        children,
      }: Readonly<{ children: ReactNode }>) => {
        useEffect(() => {
          lifecycle.mounted();
          return () => lifecycle.unmounted();
        }, []);
        return children;
      },
    };
  },
);

vi.mock(
  '@/app/workshop/[locale]/(site)/(consumer)/_components/RegistryActionsProvider',
  () => ({
    RegistryActionsProvider: ({
      children,
    }: Readonly<{ children: ReactNode }>) => children,
  }),
);

vi.mock(
  '@/app/workshop/[locale]/(site)/(consumer)/_components/WorkshopSharingProvider',
  () => ({
    WorkshopSharingProvider: ({
      children,
    }: Readonly<{ children: ReactNode }>) => children,
  }),
);

vi.mock(
  '@daoyuan/previewer/workshop/panel/PreviewPanel',
  () => ({
    PreviewPanel: () => <aside aria-label="共享预览面板" />,
  }),
);

describe('WorkshopConsumerLayout', () => {
  it('keeps the dock across Registry pages and only the shared sessions on Configurations', () => {
    const rendered = render(
      <WorkshopConsumerLayout><RegistryLayout><p>目录</p></RegistryLayout></WorkshopConsumerLayout>,
    );

    expect(screen.getByText('目录')).toBeInTheDocument();
    const dock = screen.getByRole('complementary', { name: '共享预览面板' });
    expect(lifecycle.mounted).toHaveBeenCalledTimes(1);
    expect(lifecycle.registryMounted).toHaveBeenCalledTimes(1);

    rendered.rerender(
      <WorkshopConsumerLayout><RegistryLayout><p>发布者</p></RegistryLayout></WorkshopConsumerLayout>,
    );
    expect(screen.getByText('发布者')).toBeInTheDocument();
    expect(screen.getByRole('complementary')).toBe(dock);
    expect(lifecycle.mounted).toHaveBeenCalledTimes(1);
    expect(lifecycle.registryMounted).toHaveBeenCalledTimes(1);
    expect(lifecycle.unmounted).not.toHaveBeenCalled();
    expect(lifecycle.registryUnmounted).not.toHaveBeenCalled();

    rendered.rerender(
      <WorkshopConsumerLayout><p>Configurations</p></WorkshopConsumerLayout>,
    );
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(lifecycle.unmounted).not.toHaveBeenCalled();
    expect(lifecycle.registryUnmounted).not.toHaveBeenCalled();

    rendered.unmount();
    expect(lifecycle.unmounted).toHaveBeenCalledTimes(1);
    expect(lifecycle.registryUnmounted).toHaveBeenCalledTimes(1);
  });
});
