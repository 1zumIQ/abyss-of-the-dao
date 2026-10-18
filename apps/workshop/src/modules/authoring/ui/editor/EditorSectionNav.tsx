'use client';

import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';

import { EDITOR_SECTION_GROUPS, draftEditorPath, type DraftEditorSection } from '../routes';
import {
  useDraftCoordinatorSelector,
  type DraftCoordinatorSnapshot,
} from '../state';
import { useAuthoringValidation } from './AuthoringIssues';
import { countIssuesBySection, sectionHasUnsavedChanges } from './issue-presentation';

function currentSection(pathname: string): DraftEditorSection {
  return EDITOR_SECTION_GROUPS
    .flatMap((group) => group.sections)
    .find(({ id }) => pathname.includes(`/${id}`))?.id ?? 'basic';
}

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
  const [prefetch, setPrefetch] = useState(false);
  const signalIntent = () => setPrefetch(true);

  return (
    <Link
      className="c-ed-nav__link"
      href={href}
      prefetch={prefetch}
      aria-current={current ? 'page' : undefined}
      onFocus={signalIntent}
      onPointerEnter={signalIntent}
      onTouchStart={signalIntent}
    >
      {children}
      <EditorSectionNavigationHint />
    </Link>
  );
}

/** Grouped sidebar navigation: label, per-section issue count, unsaved dot. */
export function EditorSectionNav({ draftId }: EditorSectionNavProps) {
  const pathname = usePathname();
  const selected = currentSection(pathname);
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
      {EDITOR_SECTION_GROUPS.map((group) => (
        <section className="c-ed-nav__group" key={group.label}>
          <h2 className="c-section-label">{group.label}</h2>
          <ul className="c-ed-nav__list">
            {group.sections.map(({ id, label }) => {
              const count = issueCounts[id] ?? 0;
              const unsaved = unsavedSections.has(id);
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
