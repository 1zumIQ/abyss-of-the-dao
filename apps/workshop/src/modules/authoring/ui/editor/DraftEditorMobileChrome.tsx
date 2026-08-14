'use client';

import { ArrowLeft, Check } from 'lucide-react';
import type { Route } from 'next';
import { usePathname, useRouter } from 'next/navigation';
import { useMemo } from 'react';

import {
  MobileShellChrome,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';

import {
  authoringDashboardPath,
  draftEditorPath,
  EDITOR_SECTION_GROUPS,
  editorSectionFromPathname,
} from '../routes';
import { useDraftProtectedNavigation } from '../state';

export interface DraftEditorMobileChromeProps {
  draftId: string;
  title: string;
}

/** Mobile-only editor navigation registered into the shared Workshop shell. */
export function DraftEditorMobileChrome({
  draftId,
  title,
}: DraftEditorMobileChromeProps) {
  const pathname = usePathname();
  const router = useRouter();
  const prepareProtectedNavigation = useDraftProtectedNavigation();
  const selectedSection = editorSectionFromPathname(pathname).id;

  const menuItems = useMemo<readonly MobileShellMenuItem[]>(() => {
    const navigate = (href: Route) => {
      router.prefetch(href);
      router.push(href);
    };
    const leaveEditor = async () => {
      if (!await prepareProtectedNavigation()) return;
      navigate(authoringDashboardPath);
    };

    return [
      {
        kind: 'action',
        key: 'authoring-dashboard',
        label: '返回创作中心',
        icon: ArrowLeft,
        onSelect: () => void leaveEditor(),
      },
      { kind: 'separator', key: 'editor-navigation' },
      ...EDITOR_SECTION_GROUPS.flatMap((group) => [
        { kind: 'label' as const, key: `group-${group.label}`, label: group.label },
        ...group.sections.map(({ id, label }) => {
          const href = draftEditorPath(draftId, id);
          return {
            kind: 'action' as const,
            key: id,
            label,
            ariaLabel: selectedSection === id ? `${label}，当前分区` : undefined,
            trailing: selectedSection === id ? <Check aria-hidden="true" /> : undefined,
            onSelect: () => navigate(href),
          };
        }),
      ]),
    ];
  }, [draftId, prepareProtectedNavigation, router, selectedSection]);

  return (
    <MobileShellChrome
      title={title}
      menu={{
        label: '草稿编辑导航与设置',
        items: menuItems,
      }}
    />
  );
}
