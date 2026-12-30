'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { publicPathname } from '@daoyuan/i18n/routing';
import { messages } from './messages';


import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@daoyuan/ui/native-select';
import { usePathname } from 'next/navigation';
import { usePageRouter } from '@daoyuan/ui/page-link';
import { useTransition } from 'react';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  getEditorSectionGroups,
  draftEditorPath,
  editorSectionFromPathname,
  type DraftEditorSection,
  type DraftEditorSectionGroup,
} from '../routes';
import { useDraftProtectedNavigation } from '../state';

export interface EditorSectionSelectProps {
  draftId: string;
  groups?: readonly DraftEditorSectionGroup[];
}

/** Compact section switcher rendered in the top bar below the 64rem breakpoint. */
export function EditorSectionSelect({ draftId, groups }: EditorSectionSelectProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  groups ??= getEditorSectionGroups(locale);
  const pathname = publicPathname(usePathname() ?? '', '/workshop');
  const router = usePageRouter();
  const prepareProtectedNavigation = useDraftProtectedNavigation();
  const selected = editorSectionFromPathname(pathname).id;
  const [pending, startTransition] = useTransition();

  function navigate(section: DraftEditorSection) {
    return runPromise(Effect.gen(function* () {
      if (!(yield* awaitPort(prepareProtectedNavigation()))) return;
      const href = draftEditorPath(draftId, section);
      router.prefetch(href);
      startTransition(() => {
        router.push(href);
      });
    }));
  }

  return (
    <NativeSelect
      className="c-ed-topbar__select"
      value={selected}
      aria-label={translateCopy("editorsectionselect.switchEditorSection")}
      aria-busy={pending || undefined}
      onChange={(event) => {
        void navigate(event.target.value as DraftEditorSection);
      }}
    >
      {groups.map((group) => (
        <NativeSelectOptGroup key={group.key} label={group.label}>
          {group.sections.map(({ id, label }) => (
            <NativeSelectOption key={id} value={id}>
              {label}
            </NativeSelectOption>
          ))}
        </NativeSelectOptGroup>
      ))}
    </NativeSelect>
  );
}
