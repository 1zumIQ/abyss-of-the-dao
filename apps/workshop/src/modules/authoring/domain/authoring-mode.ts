import type { WorkshopDraftEditorSection } from './editor-route';

export type WorkshopAuthoringMode = 'full' | 'single_character';

/** A single-character draft edits its content on `basic` and submits on `release`. */
const SINGLE_CHARACTER_SECTIONS: readonly WorkshopDraftEditorSection[] = ['basic', 'release'];

/** The section a request for `section` shows in `mode`: itself when allowed, otherwise `basic`. */
export function authoringModeSection(
  mode: WorkshopAuthoringMode,
  section: WorkshopDraftEditorSection,
): WorkshopDraftEditorSection {
  return mode === 'single_character' && !SINGLE_CHARACTER_SECTIONS.includes(section)
    ? 'basic'
    : section;
}
