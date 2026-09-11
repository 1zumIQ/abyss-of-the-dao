'use client';

import { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, type ReactNode } from 'react';

import {
  WorkshopNavigationLink,
} from '@/modules/shell/ui/WorkshopNavigationLink';

import {
  EDITOR_SECTION_GROUPS,
  draftEditorPath,
  editorSectionFromPathname,
} from '../routes';
import {
  useDraftCoordinatorSelector,
  type DraftCoordinatorSnapshot,
} from '../state';
import { useAuthoringValidation } from './AuthoringIssues';
import { countIssuesBySection, sectionHasUnsavedChanges } from './issue-presentation';

function selectUnsavedEditorSections(
  snapshot: DraftCoordinatorSnapshot,
): string {
  return EDITOR_SECTION_GROUPS
    .flatMap(({ sections }) => sections)
    .filter(({ id }) => sectionHasUnsavedChanges(snapshot.sections, id))
    .map(({ id }) => id)
    .join('\0');
}

export interface EditorSectionNavProps {
  draftId: string;
  groups?: typeof EDITOR_SECTION_GROUPS;
}

function EditorSectionNavigationHint() {
  const { pending } = useLinkStatus();
  return (
    <span
      className={`c-ed-nav__pending${pending ? ' is-pending' : ''}`}
      aria-hidden="true"
    />
  );
}

function EditorSectionLink({
  children,
  current,
  href,
}: {
  children: ReactNode;
  current: boolean;
  href: ReturnType<typeof draftEditorPath>;
}) {
  return (
    <WorkshopNavigationLink
      className="c-ed-nav__link"
      href={href}
      aria-current={current ? 'page' : undefined}
    >
      {children}
      <EditorSectionNavigationHint />
    </WorkshopNavigationLink>
  );
}

/** Grouped sidebar navigation: label, per-section issue count, unsaved dot. */
export function EditorSectionNav({ draftId, groups = EDITOR_SECTION_GROUPS }: EditorSectionNavProps) {
  const pathname = usePathname();
  const selected = editorSectionFromPathname(pathname).id;
  const { issues } = useAuthoringValidation();
  const unsavedSectionIds = useDraftCoordinatorSelector(
    selectUnsavedEditorSections,
  );
  const unsavedSections = useMemo(
    () => new Set(unsavedSectionIds ? unsavedSectionIds.split('\0') : []),
    [unsavedSectionIds],
  );
  const issueCounts = useMemo(() => countIssuesBySection(issues), [issues]);

  return (
    <nav className="c-ed-nav" aria-label="草稿编辑分区">
      {groups.map((group) => (
        <section className="c-ed-nav__group" key={group.label}>
          <h2 className="c-section-label">{group.label}</h2>
          <ul className="c-ed-nav__list">
            {group.sections.map(({ id, label, statusSections = [id] }) => {
              const count = statusSections.reduce((total, section) => total + (issueCounts[section] ?? 0), 0);
              const unsaved = statusSections.some((section) => unsavedSections.has(section));
              return (
                <li key={id}>
                  <EditorSectionLink
                    href={draftEditorPath(draftId, id)}
                    current={selected === id}
                  >
                    <span className="c-ed-nav__label">{label}</span>
                    {unsaved ? (
                      <span className="c-ed-nav__dirty" title="有未保存更改" aria-label="有未保存更改" />
                    ) : null}
                    {count > 0 ? (
                      <span className="c-ed-nav__count" aria-label={`${count} 个问题`}>
                        {count}
                      </span>
                    ) : null}
                  </EditorSectionLink>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </nav>
  );
}
