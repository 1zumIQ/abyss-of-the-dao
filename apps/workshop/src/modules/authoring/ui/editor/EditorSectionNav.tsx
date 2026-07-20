'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo } from 'react';

import { EDITOR_SECTION_GROUPS, draftEditorPath, type DraftEditorSection } from '../routes';
import { useDraftCoordinatorSnapshot } from '../state';
import { useAuthoringValidation } from './AuthoringIssues';
import { countIssuesBySection, sectionHasUnsavedChanges } from './issue-presentation';

function currentSection(pathname: string): DraftEditorSection {
  return EDITOR_SECTION_GROUPS
    .flatMap((group) => group.sections)
    .find(({ id }) => pathname.includes(`/${id}`))?.id ?? 'basic';
}

export interface EditorSectionNavProps {
  draftId: string;
}

/** Grouped sidebar navigation: label, per-section issue count, unsaved dot. */
export function EditorSectionNav({ draftId }: EditorSectionNavProps) {
  const pathname = usePathname();
  const selected = currentSection(pathname);
  const { issues } = useAuthoringValidation();
  const coordinator = useDraftCoordinatorSnapshot();
  const issueCounts = useMemo(() => countIssuesBySection(issues), [issues]);

  return (
    <nav className="c-ed-nav" aria-label="草稿编辑分区">
      {EDITOR_SECTION_GROUPS.map((group) => (
        <section className="c-ed-nav__group" key={group.label}>
          <h2 className="c-section-label">{group.label}</h2>
          <ul className="c-ed-nav__list">
            {group.sections.map(({ id, label }) => {
              const count = issueCounts[id] ?? 0;
              const unsaved = sectionHasUnsavedChanges(coordinator.sections, id);
              return (
                <li key={id}>
                  <Link
                    className="c-ed-nav__link"
                    href={draftEditorPath(draftId, id)}
                    aria-current={selected === id ? 'page' : undefined}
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
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </nav>
  );
}
