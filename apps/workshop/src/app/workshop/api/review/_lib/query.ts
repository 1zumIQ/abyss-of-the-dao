import 'server-only';

import {
  WorkshopReviewProtocolSchemaVersion,
  listReviewDecisionsQuerySchemaV1,
  listReviewQueueQuerySchemaV1,
  reviewDecisionsCursorSchemaV1,
  reviewQueueCursorSchemaV1,
  type ListReviewDecisionsQueryV1,
  type ListReviewQueueQueryV1,
} from '@daoyuan/review/domain';
import { parseWorkshopList } from '@/app/workshop/api/_lib/query';

export function parseWorkshopReviewDecisionsQuery(
  request: Request,
): ListReviewDecisionsQueryV1 | null {
  return parseWorkshopList(request, listReviewDecisionsQuerySchemaV1, ['packageType'],
    { version: WorkshopReviewProtocolSchemaVersion, cursor: reviewDecisionsCursorSchemaV1 });
}

export function parseWorkshopReviewQueueQuery(
  request: Request,
): ListReviewQueueQueryV1 | null {
  return parseWorkshopList(request, listReviewQueueQuerySchemaV1, ['packageType', 'lane'],
    { version: WorkshopReviewProtocolSchemaVersion, cursor: reviewQueueCursorSchemaV1 });
}
