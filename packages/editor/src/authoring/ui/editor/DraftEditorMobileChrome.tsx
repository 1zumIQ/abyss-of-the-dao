'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { publicPathname } from '@daoyuan/i18n/routing';
import { messages } from './messages';


import { ArrowLeft, Check } from 'lucide-react';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { usePageRouter } from '@daoyuan/ui/page-link';
import { useMemo } from 'react';

import {
  MobileShellChrome,
  type MobileShellMenuRegistration,
} from '@daoyuan/ui/mobile-shell';
import { traverseToEarlierEntry } from '@daoyuan/ui/return-navigation';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  authoringDashboardPath,
  draftEditorPath,
  getEditorSectionGroups,
  editorSectionFromPathname,
  type DraftEditorSectionGroup,
} from '../routes';
import { useDraftProtectedNavigation } from '../state';

export interface DraftEditorMobileChromeProps {
  draftId: string;
  groups?: readonly DraftEditorSectionGroup[];
  title: string;
}

/** Mobile-only editor navigation registered into the shared Workshop shell. */
export function DraftEditorMobileChrome({
  draftId,
  groups,
  title,
}: DraftEditorMobileChromeProps) {
  const translateCopy = useTranslations(messages);
  const { locale, localizeHref } = useLocale();
  const sectionGroups = useMemo(() => groups ?? getEditorSectionGroups(locale), [groups, locale]);
  const pathname = publicPathname(usePathname() ?? '', '/workshop');
  const router = usePageRouter();
  const prepareProtectedNavigation = useDraftProtectedNavigation();
  const selectedSection = editorSectionFromPathname(pathname).id;

  const menu = useMemo<MobileShellMenuRegistration>(() => {
    const navigate = (href: Route) => runPromise(Effect.gen(function* () {
      if (!(yield* awaitPort(prepareProtectedNavigation()))) return;
      if (href === authoringDashboardPath && traverseToEarlierEntry(localizeHref(href))) return;
      router.prefetch(href);
      router.push(href);
    }));

    return {
      label: translateCopy("drafteditormobilechrome.draftEditorNavigationAndSettings"),
      items: [
        {
          kind: 'action',
          key: 'authoring-dashboard',
          label: translateCopy("drafteditormobilechrome.returnToCreationCenter"),
          icon: ArrowLeft,
          onSelect: () => void navigate(authoringDashboardPath),
        },
        { kind: 'separator', key: 'editor-navigation' },
        ...sectionGroups.flatMap((group) => [
          { kind: 'label' as const, key: `group-${group.key}`, label: group.label },
          ...group.sections.map(({ id, label }) => {
            const href = draftEditorPath(draftId, id);
            return {
              kind: 'action' as const,
              key: id,
              label,
              ariaLabel: selectedSection === id ? translateCopy("drafteditormobilechrome.currentSection", { value1: String(label) }) : undefined,
              trailing: selectedSection === id ? <Check aria-hidden="true" /> : undefined,
              onSelect: () => void navigate(href),
            };
          }),
        ]),
      ],
    };
  }, [localizeHref, draftId, sectionGroups, prepareProtectedNavigation, router, selectedSection, translateCopy]);

  return (
    <MobileShellChrome
      title={title}
      menu={menu}
    />
  );
}
