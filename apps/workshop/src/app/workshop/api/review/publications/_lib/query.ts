import 'server-only';

import {
  workshopPublicationOperationsCursorSchema,
  workshopPublicationOperationsQuerySchema,
  type WorkshopPublicationOperationsQuery,
} from '@daoyuan/publication/domain/browser-transport';
import { parseWorkshopList } from '@/app/workshop/api/_lib/query';

export function parseWorkshopPublicationOperationsQuery(
  request: Request,
): WorkshopPublicationOperationsQuery | null {
  return parseWorkshopList(request, workshopPublicationOperationsQuerySchema, ['packageType'],
    { cursor: workshopPublicationOperationsCursorSchema });
}
