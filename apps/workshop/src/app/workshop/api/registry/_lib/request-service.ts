import 'server-only';

import {
  packageListResponseDataSchemaV1,
  publicExactReleaseDetailSchemaV1,
  publicPackageDetailSchemaV1,
  publicPublisherDetailSchemaV1,
  publicReleaseAssetsProjectionSchemaV1,
  publicReleaseEntriesProjectionSchemaV1,
  publicReleaseHistorySchemaV1,
  publicReleaseReadmeSchemaV1,
  publicReleaseReadmeSourceSchemaV1,
  publicReleaseRelationsProjectionSchemaV1,
  registryTargetsResponseDataSchemaV1,
  type PackageListQueryV1,
  type PublisherPackageListQueryV1,
  type RegistryTargetsQueryV1,
} from '@/modules/registry/domain';

import { workshopRegistryArtifactRedirectSchemaV1 } from './contracts';
import type {
  WorkshopRegistryPackageInput,
  WorkshopRegistryPublisherInput,
  WorkshopRegistryReleaseInput,
  WorkshopRegistryRouteService,
} from './handlers';

export type WorkshopRegistryReadPort = Readonly<{
  listPackages: (query: PackageListQueryV1) => Promise<unknown>;
  getLatestPackage: (input: WorkshopRegistryPackageInput) => Promise<unknown>;
  getReleaseHistory: (input: WorkshopRegistryPackageInput) => Promise<unknown>;
  getExactRelease: (input: WorkshopRegistryReleaseInput) => Promise<unknown>;
  getReleaseReadme: (input: WorkshopRegistryReleaseInput) => Promise<unknown>;
  getReleaseReadmeSource: (input: WorkshopRegistryReleaseInput) => Promise<unknown>;
  getReleaseEntries: (input: WorkshopRegistryReleaseInput) => Promise<unknown>;
  getReleaseAssets: (input: WorkshopRegistryReleaseInput) => Promise<unknown>;
  getReleaseRelations: (input: WorkshopRegistryReleaseInput) => Promise<unknown>;
  getPublisher: (input: WorkshopRegistryPublisherInput) => Promise<unknown>;
  listPublisherPackages: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<unknown>;
  listTargets: (query: RegistryTargetsQueryV1) => Promise<unknown>;
  getArtifactRedirect: (input: WorkshopRegistryReleaseInput) => Promise<unknown>;
}>;

export function createWorkshopRegistryRequestService(
  registry: WorkshopRegistryReadPort,
): WorkshopRegistryRouteService {
  return Object.freeze({
    async listPackages(_request, query) {
      return packageListResponseDataSchemaV1.parse(
        await registry.listPackages(query),
      );
    },
    async getLatestPackage(_request, input) {
      return publicPackageDetailSchemaV1.parse(
        await registry.getLatestPackage(input),
      );
    },
    async getReleaseHistory(_request, input) {
      return publicReleaseHistorySchemaV1.parse(
        await registry.getReleaseHistory(input),
      );
    },
    async getExactRelease(_request, input) {
      return publicExactReleaseDetailSchemaV1.parse(
        await registry.getExactRelease(input),
      );
    },
    async getReleaseReadme(_request, input) {
      return publicReleaseReadmeSchemaV1.parse(
        await registry.getReleaseReadme(input),
      );
    },
    async getReleaseReadmeSource(_request, input) {
      return publicReleaseReadmeSourceSchemaV1.parse(
        await registry.getReleaseReadmeSource(input),
      );
    },
    async getReleaseEntries(_request, input) {
      return publicReleaseEntriesProjectionSchemaV1.parse(
        await registry.getReleaseEntries(input),
      );
    },
    async getReleaseAssets(_request, input) {
      return publicReleaseAssetsProjectionSchemaV1.parse(
        await registry.getReleaseAssets(input),
      );
    },
    async getReleaseRelations(_request, input) {
      return publicReleaseRelationsProjectionSchemaV1.parse(
        await registry.getReleaseRelations(input),
      );
    },
    async getPublisher(_request, input) {
      return publicPublisherDetailSchemaV1.parse(
        await registry.getPublisher(input),
      );
    },
    async listPublisherPackages(_request, publisherId, query) {
      return packageListResponseDataSchemaV1.parse(
        await registry.listPublisherPackages(publisherId, query),
      );
    },
    async listTargets(_request, query) {
      return registryTargetsResponseDataSchemaV1.parse(
        await registry.listTargets(query),
      );
    },
    async getArtifactRedirect(_request, input) {
      return workshopRegistryArtifactRedirectSchemaV1.parse(
        await registry.getArtifactRedirect(input),
      );
    },
  });
}
