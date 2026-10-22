import type { WorkshopEntryIndexEnvelopeV1 } from '@daoyuan/catalog/embed/protocol/workshop-entry-index';
import type { ImageIndexV2 } from '@daoyuan/catalog/images';

export const DAOYUAN_WORKSHOP_API_ERROR_CODES = Object.freeze([
  'WORKSHOP_ENTRIES_INVALID',
  'WORKSHOP_ENTRIES_READ_FAILED',
  'WORKSHOP_IMAGES_EMPTY',
  'WORKSHOP_IMAGES_INVALID',
  'WORKSHOP_IMAGES_READ_FAILED',
  'WORKSHOP_API_STALE',
] as const);

export type DaoyuanWorkshopApiErrorCode =
  (typeof DAOYUAN_WORKSHOP_API_ERROR_CODES)[number];

const errorMessages = {
  WORKSHOP_ENTRIES_INVALID: 'Workshop entries are invalid',
  WORKSHOP_ENTRIES_READ_FAILED: 'Workshop entries could not be read',
  WORKSHOP_IMAGES_EMPTY: 'Workshop images are empty',
  WORKSHOP_IMAGES_INVALID: 'Workshop images are invalid',
  WORKSHOP_IMAGES_READ_FAILED: 'Workshop images could not be read',
  WORKSHOP_API_STALE: 'Workshop API reference is stale',
} satisfies Readonly<Record<DaoyuanWorkshopApiErrorCode, string>>;

export class DaoyuanWorkshopApiError extends Error {
  constructor(readonly code: DaoyuanWorkshopApiErrorCode, options?: ErrorOptions) {
    super(errorMessages[code], options);
    this.name = 'DaoyuanWorkshopApiError';
  }
}

export type DaoyuanWorkshopPublicApi = Readonly<{
  open(): void;
  getEntry(): Promise<WorkshopEntryIndexEnvelopeV1>;
  getImages(): Promise<ImageIndexV2>;
}>;

type DaoyuanWorkshopPublicApiCapabilities = Readonly<{
  open: () => void;
  getEntry: () => Promise<WorkshopEntryIndexEnvelopeV1>;
  getImages: () => Promise<ImageIndexV2>;
}>;

export function createDaoyuanWorkshopPublicApi(
  capabilities: DaoyuanWorkshopPublicApiCapabilities,
): DaoyuanWorkshopPublicApi {
  return Object.freeze({
    open: capabilities.open,
    getEntry: capabilities.getEntry,
    getImages: capabilities.getImages,
  });
}
