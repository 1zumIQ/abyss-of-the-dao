import 'server-only';

import { createPublicationAdministrationReads } from '@daoyuan/publication/server/administration-read';
import { withWorkshopDb } from '@/platform/database';

const reads = createPublicationAdministrationReads(withWorkshopDb);

export const readPublicationStatus = reads.readPublicationStatus;
export const listPublicationOperations = reads.listPublicationOperations;
