'use client';

import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@daoyuan/ui/native-select';
import { usePathname, useRouter } from 'next/navigation';

import {
  EDITOR_SECTION_GROUPS,
  draftEditorPath,
  editorSectionFromPathname,
  type DraftEditorSection,
} from '../routes';

export interface EditorSectionSelectProps {
  draftId: string;
}

/** Compact section switcher rendered in the top bar below the 64rem breakpoint. */
export function EditorSectionSelect({ draftId }: EditorSectionSelectProps) {
  const pathname = usePathname();
  const router = useRouter();
  const selected = editorSectionFromPathname(pathname).id;

  return (
    <NativeSelect
      className="c-ed-topbar__select"
      value={selected}
      aria-label="切换编辑分区"
      onChange={(event) => {
        const href = draftEditorPath(
          draftId,
          event.target.value as DraftEditorSection,
        );
        router.prefetch(href);
        router.push(href);
      }}
    >
      {EDITOR_SECTION_GROUPS.map((group) => (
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
