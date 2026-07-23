import 'server-only';

import {
  isPublishedCardCoreVersion,
  loadPublishedCardManifestSnapshot,
  publishedCardCoreVersions,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import { headers } from 'next/headers';

import {
  requireWorkshopCapability,
  WorkshopIdentityError,
  WorkshopPublisherAdministrationError,
  type ListWorkshopAdminHistoryQueryV1,
  type ListWorkshopPublisherReleasesQueryV1,
  type ListWorkshopPublishersQueryV1,
  type WorkshopPublisherDetailReadModelV1,
  type WorkshopPublisherListReadModelV1,
  type WorkshopPublisherPunishmentHistoryReadModelV1,
  type WorkshopPublisherReleaseHistoryReadModelV1,
  type WorkshopPublisherRoleHistoryReadModelV1,
} from '@/modules/identity/domain';
import {
  getWorkshopPublisherAdministrationRequestService,
  hasWorkshopPrimarySession,
  workshopRequestIdentity,
} from '@/modules/identity/server';
import {
  cardManifestAdministrationViewSchemaV1,
  type CardManifestAdministrationViewV1,
} from '@/modules/administration/domain';

import { privateWorkshopPageLoader } from '../../_lib/private-page-loader';

export type AdministrationPageAccess = 'authentication' | 'not_found';

export class AdministrationPageAccessError extends Error {
  constructor(readonly access: AdministrationPageAccess) {
    super(`Workshop administration page access failed: ${access}`);
    this.name = 'AdministrationPageAccessError';
  }
}

export async function captureAdministrationPageAccess<T>(
  read: () => Promise<T>,
): Promise<T | AdministrationPageAccessError> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof AdministrationPageAccessError) return error;
    throw error;
  }
}

export async function requirePrimaryAdministrationSession(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  if (!await hasWorkshopPrimarySession(request, environment)) {
    throw new AdministrationPageAccessError('authentication');
  }
}

function mapReadError(error: unknown): never {
  if (error instanceof WorkshopIdentityError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') {
      throw new AdministrationPageAccessError('authentication');
    }
    if (error.code === 'FORBIDDEN' || error.code === 'PROFILE_BANNED') {
      throw new AdministrationPageAccessError('not_found');
    }
  }
  if (
    error instanceof WorkshopPublisherAdministrationError
    && error.code === 'PUBLISHER_NOT_FOUND'
  ) {
    throw new AdministrationPageAccessError('not_found');
  }
  throw error;
}

async function createPageRequest(pathname: string): Promise<Request> {
  const incoming = await headers();
  const requestHeaders = new Headers();
  const cookie = incoming.get('cookie');
  if (cookie) requestHeaders.set('cookie', cookie);
  return new Request(`http://workshop.internal${pathname}`, {
    headers: requestHeaders,
    cache: 'no-store',
  });
}

export const readPublisherAdministrationListPage = privateWorkshopPageLoader(async (
  query: ListWorkshopPublishersQueryV1,
): Promise<WorkshopPublisherListReadModelV1> => {
  const request = await createPageRequest('/workshop/admin/publishers');
  try {
    await requirePrimaryAdministrationSession(request);
    return await getWorkshopPublisherAdministrationRequestService().listPublishers(
      request,
      query,
    );
  } catch (error) {
    return mapReadError(error);
  }
});

export type PublisherAdministrationDetailPageData = Readonly<{
  publisher: WorkshopPublisherDetailReadModelV1;
  punishments: WorkshopPublisherPunishmentHistoryReadModelV1;
  releases: WorkshopPublisherReleaseHistoryReadModelV1;
  roleHistory: WorkshopPublisherRoleHistoryReadModelV1;
}>;

export const readPublisherAdministrationDetailPage = privateWorkshopPageLoader(async (
  publisherId: string,
  queries: Readonly<{
    punishments: ListWorkshopAdminHistoryQueryV1;
    releases: ListWorkshopPublisherReleasesQueryV1;
    roles: ListWorkshopAdminHistoryQueryV1;
  }>,
): Promise<PublisherAdministrationDetailPageData> => {
  const service = getWorkshopPublisherAdministrationRequestService();
  const pathname = `/workshop/admin/publishers/${encodeURIComponent(publisherId)}`;
  const request = await createPageRequest(pathname);
  try {
    await requirePrimaryAdministrationSession(request);
    const [publisher, punishments, releases, roleHistory] = await Promise.all([
      service.getPublisher(request, publisherId),
      service.listPunishments(
        request,
        publisherId,
        queries.punishments,
      ),
      service.listReleases(
        request,
        publisherId,
        queries.releases,
      ),
      service.listRoleHistory(
        request,
        publisherId,
        queries.roles,
      ),
    ]);
    return { publisher, punishments, releases, roleHistory };
  } catch (error) {
    return mapReadError(error);
  }
});

function projectManifestSummary(snapshot: PublishedCardManifestSnapshot) {
  return {
    coreVersion: snapshot.manifest.coreVersion,
    cardManifestHash: snapshot.cardManifestHash,
    source: snapshot.manifest.source,
    componentCount: snapshot.manifest.components.length,
    entryCount: snapshot.manifest.entries.length,
  };
}

export const readCardManifestAdministrationPage = privateWorkshopPageLoader(async (
  requestedCoreVersion?: string,
): Promise<CardManifestAdministrationViewV1> => {
  const request = await createPageRequest('/workshop/admin/card-manifests');
  try {
    await requirePrimaryAdministrationSession(request);
    const actor = await workshopRequestIdentity.readActor(request);
    if (!actor) throw new AdministrationPageAccessError('authentication');
    requireWorkshopCapability(actor, 'manage_dlc');
  } catch (error) {
    if (error instanceof AdministrationPageAccessError) throw error;
    return mapReadError(error);
  }

  const selectedVersion = requestedCoreVersion ?? publishedCardCoreVersions.at(-1);
  if (!selectedVersion || !isPublishedCardCoreVersion(selectedVersion)) {
    throw new AdministrationPageAccessError('not_found');
  }
  const [selected, ...otherSnapshots] = await Promise.all([
    loadPublishedCardManifestSnapshot(selectedVersion),
    ...publishedCardCoreVersions
      .filter((version) => version !== selectedVersion)
      .map((version) => loadPublishedCardManifestSnapshot(version)),
  ]);
  const snapshotsByVersion = new Map(
    [selected, ...otherSnapshots].map((snapshot) => [snapshot.manifest.coreVersion, snapshot]),
  );
  const entriesById = new Map(
    selected.manifest.entries.map((entry) => [entry.entryId, entry]),
  );
  return cardManifestAdministrationViewSchemaV1.parse({
    schemaVersion: 1,
    items: publishedCardCoreVersions.map((version) => (
      projectManifestSummary(snapshotsByVersion.get(version)!)
    )),
    selected: {
      ...projectManifestSummary(selected),
      validation: 'loader-and-codec-valid',
      components: selected.manifest.components.map((component) => ({
        id: component.id,
        displayName: component.displayName,
        description: component.description,
        required: component.required,
        dependencies: Object.entries(component.dependencies)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([targetId, range]) => ({ targetId, range })),
        conflicts: Object.entries(component.conflicts)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([targetId, range]) => ({ targetId, range })),
        entries: component.memberEntryIds.map((entryId) => entriesById.get(entryId)!),
      })),
    },
  });
});
