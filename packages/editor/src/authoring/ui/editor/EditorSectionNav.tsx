'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { publicPathname } from '@daoyuan/i18n/routing';
import { messages } from './messages';


import { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, type ReactNode } from 'react';

import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';

import {
  EDITOR_SECTIONS,
  getEditorSectionGroups,
  draftEditorPath,
  editorSectionFromPathname,
  type DraftEditorSectionGroup,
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
  return EDITOR_SECTIONS
    .filter(({ id }) => sectionHasUnsavedChanges(snapshot.sections, id))
    .map(({ id }) => id)
    .join('\0');
}

export interface EditorSectionNavProps {
  draftId: string;
  groups?: readonly DraftEditorSectionGroup[];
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
    <NavigationLink
      className="c-ed-nav__link"
      href={href}
      aria-current={current ? 'page' : undefined}
    >
      {children}
      <EditorSectionNavigationHint />
    </NavigationLink>
  );
}

/** Grouped sidebar navigation: label, per-section issue count, unsaved dot. */
export function EditorSectionNav({ draftId, groups }: EditorSectionNavProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  groups ??= getEditorSectionGroups(locale);
  const pathname = publicPathname(usePathname() ?? '', '/workshop');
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
    <nav className="c-ed-nav" aria-label={translateCopy("editorsectionnav.draftEditorSection")}>
      {groups.map((group) => (
        <section className="c-ed-nav__group" key={group.key}>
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
                      <span className="c-ed-nav__dirty" title={translateCopy("editorsectionnav.unsavedChanges")} aria-label={translateCopy("editorsectionnav.unsavedChanges")} />
                    ) : null}
                    {count > 0 ? (
                      <span className="c-ed-nav__count" aria-label={(count === 1 ? translateCopy("authoringissuesdrawer.issuesOne") : translateCopy("authoringissuesdrawer.issues", { value1: String(count) }))}>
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
