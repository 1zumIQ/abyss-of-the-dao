export type WorkshopDraftEditorSection =
  | 'basic'
  | 'entries'
  | 'opening-presets'
  | 'assets'
  | 'relations'
  | 'readme'
  | 'release';

/** Framework-neutral canonical URL for one authoring Draft section. */
export function workshopDraftEditorPath(
  draftId: string,
  section: WorkshopDraftEditorSection,
): `/workshop/drafts/${string}/${WorkshopDraftEditorSection}` {
  return `/workshop/drafts/${encodeURIComponent(draftId)}/${section}`;
}
