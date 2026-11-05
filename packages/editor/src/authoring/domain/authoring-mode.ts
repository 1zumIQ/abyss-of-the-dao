import type { WorkshopDraftEditorSection } from './editor-route';

export type WorkshopAuthoringMode = 'full' | 'single_character';

/** A single-character draft edits its content on `basic` and submits on `release`. */
const SINGLE_CHARACTER_SECTIONS: readonly WorkshopDraftEditorSection[] = ['basic', 'release'];

/** The section a request for `section` shows in `mode`: itself when allowed, otherwise `basic`. */
export function authoringModeSection(
  mode: WorkshopAuthoringMode,
  section: WorkshopDraftEditorSection,
  canManageRelations = false,
): WorkshopDraftEditorSection {
  if (mode === 'single_character' && section === 'relations' && canManageRelations) return section;
  return mode === 'single_character' && !SINGLE_CHARACTER_SECTIONS.includes(section)
    ? 'basic'
    : section;
}
