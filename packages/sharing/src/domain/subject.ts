import { RELEASE_VERSION, whole } from '@daoyuan/content/workshop-identity/release-pathname-grammar';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';

/** A Workshop entry as the Wiki currently shows it, by its Wiki entry ID. */
export type WikiEntrySubject = Readonly<{ kind: 'wiki-entry'; entryKind: WikiEntryKind; entryId: string }>;

/** A Workshop package, which follows its latest available release. */
export type PackageSubject = Readonly<{ kind: 'package'; packageId: string }>;

/** One release of a Workshop package, by its exact version. */
export type ReleaseSubject = Readonly<{ kind: 'release'; packageId: string; version: string }>;

export type WorkshopPackageSubject = PackageSubject | ReleaseSubject;

/** The version a published release has. */
export const WORKSHOP_RELEASE_VERSION_PATTERN = whole(RELEASE_VERSION);
