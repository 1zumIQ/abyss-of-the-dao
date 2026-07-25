'use client';

import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@daoyuan/ui/native-select';
import { usePathname, useRouter } from 'next/navigation';

import { EDITOR_SECTION_GROUPS, draftEditorPath, type DraftEditorSection } from '../routes';

function currentSection(pathname: string): DraftEditorSection {
  return EDITOR_SECTION_GROUPS
    .flatMap((group) => group.sections)
    .find(({ id }) => pathname.includes(`/${id}`))?.id ?? 'basic';
}

export interface EditorSectionSelectProps {
  draftId: string;
}

/** Compact section switcher rendered in the top bar below the 64rem breakpoint. */
export function EditorSectionSelect({ draftId }: EditorSectionSelectProps) {
  const pathname = usePathname();
  const router = useRouter();
  const selected = currentSection(pathname);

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
