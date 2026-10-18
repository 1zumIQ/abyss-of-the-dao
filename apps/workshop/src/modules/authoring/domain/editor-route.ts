export type WorkshopDraftEditorSection =
  | 'basic'
  | 'entries'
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
