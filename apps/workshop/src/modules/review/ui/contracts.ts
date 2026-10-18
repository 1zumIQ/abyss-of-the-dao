/**
 * Compatibility names for existing review presentation components. These are
 * aliases of the publication-owned browser projection, not second schemas.
 */
export {
  workshopPublicationAttemptSummarySchemaV1 as reviewPublicationAttemptViewSchema,
  workshopPublicationStatusDataSchemaV1 as reviewPublicationViewSchema,
} from '@/modules/publication/domain/browser-transport';

export type {
  WorkshopPublicationStatusDataV1 as ReviewPublicationView,
} from '@/modules/publication/domain/browser-transport';
