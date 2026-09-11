'use client';

import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@daoyuan/ui/native-select';
import { usePathname, useRouter } from 'next/navigation';

import {
  EDITOR_SECTION_GROUPS,
  draftEditorPath,
  editorSectionFromPathname,
  type DraftEditorSection,
} from '../routes';
import { useDraftProtectedNavigation } from '../state';

export interface EditorSectionSelectProps {
  draftId: string;
  groups?: typeof EDITOR_SECTION_GROUPS;
}

/** Compact section switcher rendered in the top bar below the 64rem breakpoint. */
export function EditorSectionSelect({ draftId, groups = EDITOR_SECTION_GROUPS }: EditorSectionSelectProps) {
  const pathname = usePathname();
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
      aria-label="切换编辑分区"
      onChange={(event) => {
        void navigate(event.target.value as DraftEditorSection);
      }}
    >
      {groups.map((group) => (
        <NativeSelectOptGroup key={group.label} label={group.label}>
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
