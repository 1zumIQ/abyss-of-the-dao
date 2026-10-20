'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { publicPathname } from '@daoyuan/i18n/routing';
import { messages } from '@/modules/authoring/ui/editor/messages';


import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@daoyuan/ui/native-select';
import { usePathname, useRouter } from 'next/navigation';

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
  const router = useRouter();
  const prepareProtectedNavigation = useDraftProtectedNavigation();
  const selected = editorSectionFromPathname(pathname).id;

  async function navigate(section: DraftEditorSection) {
    if (!await prepareProtectedNavigation()) return;
    const href = draftEditorPath(draftId, section);
    router.prefetch(href);
    router.push(href);
  }

  return (
    <NativeSelect
      className="c-ed-topbar__select"
      value={selected}
      aria-label={translateCopy("editorsectionselect.switchEditorSection")}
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
