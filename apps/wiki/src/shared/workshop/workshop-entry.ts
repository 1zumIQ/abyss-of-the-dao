import type { WikiEntryDocument, WikiEntryKind } from '@daoyuan/content/wiki-dataset';

/** A Workshop entry as the entry Modals and pages show it: its document and the package that publishes it. */
export type WorkshopEntryView<Kind extends WikiEntryKind = WikiEntryKind> = Readonly<{
  packageId: string;
  packageTitle: string;
  document: Extract<WikiEntryDocument, { kind: Kind }>;
}>;
